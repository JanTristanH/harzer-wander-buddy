// Profile pictures are visible to other users only after an admin approved them.
//
// - A submitted picture is always an own, not yet submitted attachment. Submitting locks
//   the attachment (`submittedAt`) and stores a SHA-256 of its bytes; approval compares it.
// - Other users can read an attachment only while it is someone's approved picture
//   (`ExternalUsers.pictureAttachment`). Owners and admins can read their own/all images.
// - The bundled default avatars are shared server images and need no review (default-avatars.js).
// - Pictures from the login provider are copied into an own attachment and queued too.
const crypto = require('node:crypto');
const cds = require('@sap/cds');
const { buffer } = require('node:stream/consumers');
const { optimizeImage, PROFILE } = require('./image-processing');
const { isDefaultAvatar, ensureDefaultAvatar, matchDefaultAvatar } = require('./default-avatars');
const { describeFailure } = require('./background-tasks');

const USERS = 'hwb.db.ExternalUsers';
const FILES = 'hwb.db.Attachments_local';
const ATTACHMENT_PATH = /^(?:https?:\/\/[^/]+)?\/odata\/v[24]\/api\/Attachments(?:\/|\()'?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'?\)?\/content(?:\?.*)?$/i;
const PROVIDER_HOSTS = [/(^|\.)googleusercontent\.com$/i, /^avatars\.githubusercontent\.com$/i];
const MAX_PROVIDER_BYTES = 5 * 1024 * 1024;

const canonicalPath = id => `/odata/v2/api/Attachments/${id}/content`;
const attachmentIdOf = value => typeof value === 'string' ? ATTACHMENT_PATH.exec(value.trim())?.[1]?.toLowerCase() ?? null : null;
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function contentOf(tx, id) {
  const row = await tx.run(cds.ql.SELECT.one.from(FILES).columns('content').where({ ID: id }));
  if (row?.content == null) return null;
  return Buffer.isBuffer(row.content) ? row.content : buffer(row.content);
}

// Deletes an image unless a profile still references it as approved or pending picture.
async function deleteIfUnreferenced(tx, req, id, owner) {
  if (!id) return;
  const { SELECT, DELETE } = cds.ql;
  const used = await tx.run(SELECT.one.from(USERS).columns('ID')
    .where({ pictureAttachment: id }).or({ pendingPictureAttachment: id }));
  if (used) return;
  await tx.run(DELETE.from(FILES).where({ ID: id, createdBy: owner }));
  if (req) require('./image-cache').invalidateImageCachesAfterCommit(req);
}

// A replaced or withdrawn image stays private to its owner and can be submitted again
// (e.g. reselected in onboarding); only rejected images are deleted.
async function releaseIfUnreferenced(tx, req, id) {
  if (!id || isDefaultAvatar(id)) return;
  const { SELECT, UPDATE } = cds.ql;
  const used = await tx.run(SELECT.one.from(USERS).columns('ID')
    .where({ pictureAttachment: id }).or({ pendingPictureAttachment: id }));
  if (used) return;
  await tx.run(UPDATE(FILES).set({ submittedAt: null }).where({ ID: id }));
  if (req) require('./image-cache').invalidateImageCachesAfterCommit(req);
}

const PENDING_CLEARED = { pendingPicture: null, pendingPictureAttachment: null, pendingPictureHash: null, pendingPictureSince: null };

/**
 * Handles `picture` in a PATCH of the own profile. Removes it from req.data: the published
 * picture only changes on approval (admins publish their own picture directly, and default
 * avatars need none).
 */
async function submitPicture(req) {
  const { SELECT, UPDATE } = cds.ql;
  const tx = cds.tx(req);
  const me = req.user.id;
  const raw = typeof req.data.picture === 'string' ? req.data.picture.trim() : '';
  delete req.data.picture;
  const user = await tx.run(SELECT.one.from(USERS).where({ ID: me }).forUpdate());
  if (!user) return;
  if (!raw) {
    // "No picture" is a lasting choice; the login sync must not import one again.
    await tx.run(UPDATE(USERS).set({ picture: null, pictureAttachment: null, pictureOptOut: true, ...PENDING_CLEARED })
      .where({ ID: me }));
    await releaseIfUnreferenced(tx, req, user.pendingPictureAttachment);
    await releaseIfUnreferenced(tx, req, user.pictureAttachment);
    return;
  }
  const id = attachmentIdOf(raw);
  // Other URLs (e.g. the provider picture the app still knows from the login) are not
  // published; the login sync copies a provider picture into an own attachment instead.
  if (!id && raw !== user.picture && raw !== user.pendingPicture) return;
  if (raw === user.picture || (id && id === user.pictureAttachment)) {
    // Back to the approved picture: withdraw a pending one.
    if (user.pendingPicture) {
      await tx.run(UPDATE(USERS).set(PENDING_CLEARED).where({ ID: me }));
      await releaseIfUnreferenced(tx, req, user.pendingPictureAttachment);
    }
    return;
  }
  if (raw === user.pendingPicture || (id && id === user.pendingPictureAttachment)) return;
  const publish = async pictureId => {
    await tx.run(UPDATE(USERS).set({ picture: canonicalPath(pictureId), pictureAttachment: pictureId, pictureOptOut: false,
      ...PENDING_CLEARED }).where({ ID: me }));
    await releaseIfUnreferenced(tx, req, user.pictureAttachment);
    await releaseIfUnreferenced(tx, req, user.pendingPictureAttachment);
  };
  if (isDefaultAvatar(id)) {
    await ensureDefaultAvatar(tx, id);
    return publish(id);
  }
  const file = id && await tx.run(SELECT.one.from(FILES).columns('ID', 'createdBy', 'mimeType', 'filename', 'submittedAt')
    .where({ ID: id }).forUpdate());
  // An outdated app may resend a picture that was rejected and deleted; keep the current one.
  if (!file) return;
  if (file.createdBy !== me || file.submittedAt || !String(file.mimeType).startsWith('image/')) {
    return req.reject(400, 'Bitte lade das Profilbild über die App hoch.');
  }
  const bytes = await contentOf(tx, id);
  if (!bytes?.length) return req.reject(400, 'Bitte lade das Profilbild über die App hoch.');
  // Older apps upload a re-encoded default avatar; publish the shared original instead.
  const avatar = await matchDefaultAvatar(file.filename, bytes);
  if (avatar) {
    await ensureDefaultAvatar(tx, avatar);
    return publish(avatar);
  }
  const now = new Date().toISOString();
  await tx.run(UPDATE(FILES).set({ submittedAt: now }).where({ ID: id }));
  if (req.user.is('admin')) return publish(id);
  await tx.run(UPDATE(USERS).set({ pendingPicture: canonicalPath(id), pendingPictureAttachment: id,
    pendingPictureHash: sha256(bytes), pendingPictureSince: now, pictureOptOut: false }).where({ ID: me }));
  await releaseIfUnreferenced(tx, req, user.pendingPictureAttachment);
}

async function reviewProfilePicture(req) {
  if (!req.user.is('admin')) return req.reject(403, 'Administrator access required');
  const { SELECT, UPDATE } = cds.ql;
  const { userId, picture, hash, approve } = req.data;
  const decisions = require('./moderation-decisions');
  const reason = approve ? null : decisions.validReason(req, req.data.reason);
  const tx = cds.tx(req);
  const user = await tx.run(SELECT.one.from(USERS).where({ ID: userId }).forUpdate());
  if (!user) return req.reject(404, 'Profil nicht gefunden.');
  if (user.contentRestricted) return req.reject(409, 'Das Profil ist nach einer Moderation gesperrt.');
  const id = user.pendingPictureAttachment;
  const changed = () => req.reject(409, 'Das Profilbild hat sich geändert. Bitte die Liste aktualisieren.');
  // The owner may have chosen another picture since the admin looked at this one.
  if (!id || user.pendingPicture !== picture || user.pendingPictureHash !== hash) return changed();
  const bytes = await contentOf(tx, id);
  if (approve && (!bytes || sha256(bytes) !== hash)) return changed();
  let notice = '';
  if (approve) {
    await tx.run(UPDATE(USERS).set({ picture: user.pendingPicture, pictureAttachment: id, ...PENDING_CLEARED })
      .where({ ID: userId }));
    await releaseIfUnreferenced(tx, req, user.pictureAttachment);
  } else {
    await tx.run(UPDATE(USERS).set(PENDING_CLEARED).where({ ID: userId }));
    await deleteIfUnreferenced(tx, req, id, userId);
    notice = await decisions.recordDecision(req, { targetUser: userId, measure: 'picture_rejected', reason, affected: ['Eingereichtes Profilbild'] });
  }
  require('./image-cache').invalidateImageCachesAfterCommit(req);
  require('./auth-utils').clearExternalUserCaches(userId);
  return approve ? 'Profilbild freigegeben.' : `Profilbild abgelehnt und gelöscht. ${notice}`;
}

// The owner sees the own picture while it waits for review; nobody else does.
async function showOwnPendingPicture(result, req) {
  const rows = (Array.isArray(result) ? result : [result]).filter(row => row?.ID === req.user.id);
  if (!rows.length) return;
  const own = await cds.tx(req).run(cds.ql.SELECT.one.from(USERS).columns('pendingPicture').where({ ID: req.user.id }));
  for (const row of rows) {
    if ('pictureInReview' in row || 'picture' in row) row.pictureInReview = !!own?.pendingPicture;
    if (own?.pendingPicture && 'picture' in row) row.picture = own.pendingPicture;
  }
}

function registerProfilePictures(service) {
  const { SELECT } = cds.ql;
  // Applies to OData V4 and V2 (same service), list, key and media reads and the image cache,
  // which rechecks cached hits with this query.
  service.before('READ', 'Attachments', req => {
    if (req.user.is('admin')) return;
    const approved = SELECT.from(USERS).columns('pictureAttachment').where('pictureAttachment is not null');
    req.query.where([{ ref: ['createdBy'] }, '=', { val: req.user.id }, 'or', { ref: ['ID'] }, 'in', approved]);
  });
  service.before('UPDATE', 'Attachments', async req => {
    if ('submittedAt' in req.data) return req.reject(400, 'Dieses Feld wird vom Server verwaltet.');
    const id = req.data.ID || req.params?.[0]?.ID || req.params?.[0];
    const file = id && await cds.tx(req).run(SELECT.one.from(FILES).columns('submittedAt').where({ ID: id }));
    if (file?.submittedAt) return req.reject(409, 'Ein eingereichtes Profilbild kann nicht mehr geändert werden. Bitte lade ein neues Bild hoch.');
  });
  service.after('READ', 'Users', showOwnPendingPicture);
  service.on('reviewProfilePicture', reviewProfilePicture);
  cds.once('served', () => backfillApprovedPictures()
    .catch(error => console.error('Profile picture backfill failed:', describeFailure(error))));
}

function isEligibleForProviderPicture(user, url) {
  return !!user && !user.contentRestricted && !user.picture && !user.pendingPicture && !user.pictureOptOut
    && user.providerPictureSource !== url;
}

/**
 * Copies a login-provider picture into an own attachment and queues it for review.
 * Runs after the login sync; failures only mark the URL as tried.
 */
async function importProviderPicture(userId, url, { fetchImpl = globalThis.fetch } = {}) {
  const { SELECT, UPDATE, INSERT } = cds.ql;
  const db = await cds.connect.to('db');
  const current = await db.run(SELECT.one.from(USERS).where({ ID: userId }));
  if (!isEligibleForProviderPicture(current, url)) return false;
  let image = null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !PROVIDER_HOSTS.some(host => host.test(parsed.hostname))) throw new Error('host');
    const response = await fetchImpl(parsed.href, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const type = String(response.headers.get('content-type') || '').split(';')[0].toLowerCase();
    if (!response.ok || !type.startsWith('image/')) throw new Error('response');
    if (Number(response.headers.get('content-length')) > MAX_PROVIDER_BYTES) throw new Error('size');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_PROVIDER_BYTES) throw new Error('size');
    const optimized = await optimizeImage(bytes, 'provider-picture');
    image = optimized.changed
      ? { content: optimized.content, mimeType: optimized.mimeType, filename: optimized.filename }
      : { content: bytes, mimeType: type, filename: 'provider-picture' };
  } catch (error) {
    console.error('Provider picture could not be copied:', describeFailure(error));
    image = null;
  }
  return db.tx(async tx => {
    const user = await tx.run(SELECT.one.from(USERS).where({ ID: userId }).forUpdate());
    if (!isEligibleForProviderPicture(user, url)) return false;
    if (!image) {
      await tx.run(UPDATE(USERS).set({ providerPictureSource: url }).where({ ID: userId }));
      return false;
    }
    const id = cds.utils.uuid();
    const now = new Date().toISOString();
    await tx.run(INSERT.into(FILES).entries({ ID: id, createdBy: userId, modifiedBy: userId, createdAt: now, modifiedAt: now,
      ...image, compressionProfile: PROFILE, submittedAt: now }));
    await tx.run(UPDATE(USERS).set({ providerPictureSource: url, pendingPicture: canonicalPath(id),
      pendingPictureAttachment: id, pendingPictureHash: sha256(image.content), pendingPictureSince: now }).where({ ID: userId }));
    return true;
  });
}

// Profiles from before the review keep their uploaded picture readable for others.
async function backfillApprovedPictures() {
  const { SELECT, UPDATE } = cds.ql;
  const db = await cds.connect.to('db');
  const users = await db.run(SELECT.from(USERS).columns('ID', 'picture')
    .where('pictureAttachment is null and picture is not null'));
  let linked = 0;
  let missing = 0;
  let foreign = 0;
  for (const user of users) {
    const id = attachmentIdOf(user.picture);
    if (!id) continue;
    const file = await db.run(SELECT.one.from(FILES).columns('ID', 'createdBy').where({ ID: id }));
    if (file?.createdBy !== user.ID) {
      if (file) foreign++;
      else missing++;
      continue;
    }
    await db.run(UPDATE(USERS).set({ pictureAttachment: id }).where({ ID: user.ID, pictureAttachment: null }));
    await db.run(UPDATE(FILES).set({ submittedAt: new Date().toISOString() }).where({ ID: id, submittedAt: null }));
    linked++;
  }
  // Other users get 404 for these pictures; the app shows the initials instead.
  if (missing || foreign) {
    console.warn(`Profile pictures not readable for others: ${missing} without stored image, ${foreign} owned by another account.`);
  }
  return linked;
}

module.exports = {
  registerProfilePictures, submitPicture, importProviderPicture, backfillApprovedPictures,
  isEligibleForProviderPicture, attachmentIdOf, canonicalPath, sha256, PENDING_CLEARED,
};

// Self-service takeover of a pre-Supabase (Auth0/Google) profile by a new login
// whose provider has verified the same e-mail address. The legacy internal ID
// stays stable; the new login is mapped onto it through AuthIdentities.
const cds = require('@sap/cds');
const { subjectHash } = require('./account-privacy');

const PROOF_REFERENCE = 'self-service:verified-email-match';
// Legacy subjects are provider-qualified ("auth0|…", "google-oauth2|…").
const LEGACY_ID = /^[a-z0-9-]+\|/i;
const isLegacyId = id => typeof id === 'string' && LEGACY_ID.test(id) && !id.startsWith('supabase|');
const normalizeEmail = email => (typeof email === 'string' ? email.trim().toLowerCase() : '');

function loginOf(user) {
  const attr = user?.attr || {};
  if (!user?.id || !attr.providerSubject || attr.linked) return null;
  const email = normalizeEmail(attr.email);
  if (!email || attr.emailVerified !== true) return null;
  return { id: user.id, subject: attr.providerSubject, email };
}

async function findLegacyAccount(tx, login, { lock = false } = {}) {
  const { SELECT } = cds.ql;
  if (!login) return null;
  const ownLink = await tx.run(SELECT.one.from('hwb.db.AuthIdentities').where({ subject: login.subject }));
  if (ownLink) return null;
  let query = SELECT.from('hwb.db.ExternalUsers').columns('ID', 'name', 'picture', 'pendingPicture', 'providerPictureSource', 'onboardingCompleted', 'contentRestricted')
    .where('lower(email) =', login.email);
  if (lock) query = query.forUpdate();
  const matches = (await tx.run(query)).filter(row => row.ID !== login.id && isLegacyId(row.ID));
  const eligible = [];
  for (const row of matches) {
    const link = await tx.run(SELECT.one.from('hwb.db.AuthIdentities').where({ internalId: row.ID }));
    const deleted = await tx.run(SELECT.one.from('hwb.db.AccountDeletions').where({ subjectHash: subjectHash(row.ID) }));
    if (!link && !deleted) eligible.push(row);
  }
  // Several legacy profiles with one address need manual review.
  return eligible.length === 1 ? eligible[0] : null;
}

async function countOwned(tx, id) {
  const { SELECT } = cds.ql;
  const count = async (entity, where) => Number((await tx.run(SELECT.one.from(entity)
    .columns('count(1) as total').where(where)))?.total || 0);
  const stamps = await tx.run(SELECT.from('hwb.db.Stampings').columns('stamp_ID').where({ createdBy: id }));
  return {
    stampCount: new Set(stamps.map(row => row.stamp_ID).filter(Boolean)).size,
    tourCount: await count('hwb.db.Tours', { createdBy: id }),
    friendCount: await count('hwb.db.Friendships', { fromUser_ID: id, status: 'accepted' }),
  };
}

async function getLegacyAccountCandidate(tx, user) {
  const legacy = await findLegacyAccount(tx, loginOf(user));
  if (!legacy) return { found: false };
  const own = await countOwned(tx, user.id);
  return { found: true, name: legacy.name || null, picture: legacy.contentRestricted ? null : legacy.picture || null,
    ...await countOwned(tx, legacy.ID),
    currentStampCount: own.stampCount, currentTourCount: own.tourCount };
}

const keepAudit = { modifiedBy: { ref: ['modifiedBy'] }, modifiedAt: { ref: ['modifiedAt'] } };

async function mergeFriendships(tx, to) {
  const { SELECT, DELETE } = cds.ql;
  await tx.run(DELETE.from('hwb.db.Friendships').where({ fromUser_ID: to, toUser_ID: to }));
  const rows = await tx.run(SELECT.from('hwb.db.Friendships').where({ fromUser_ID: to }).or({ toUser_ID: to }));
  const rank = row => (row.status === 'accepted' ? 2 : 0) + (row.isAllowedToStampForFriend ? 1 : 0);
  const kept = new Map(), removed = [];
  for (const row of rows) {
    const key = `${row.fromUser_ID}\u0000${row.toUser_ID}`;
    const existing = kept.get(key);
    if (!existing) kept.set(key, row);
    else if (rank(row) > rank(existing)) { removed.push(existing.ID); kept.set(key, row); }
    else removed.push(row.ID);
  }
  if (removed.length) {
    await tx.run(DELETE.from('hwb.db.PendingFriendshipRequests').where({ outgoingFriendship_ID: { in: removed } }));
    await tx.run(DELETE.from('hwb.db.Friendships').where({ ID: { in: removed } }));
  }
  await tx.run(DELETE.from('hwb.db.PendingFriendshipRequests').where({ fromUser_ID: to, toUser_ID: to }));
  const pending = await tx.run(SELECT.from('hwb.db.PendingFriendshipRequests').where({ fromUser_ID: to }).or({ toUser_ID: to }));
  const seen = new Set(), duplicates = [];
  for (const row of pending) {
    const key = `${row.fromUser_ID}\u0000${row.toUser_ID}`;
    if (seen.has(key)) duplicates.push(row.ID); else seen.add(key);
  }
  if (duplicates.length) await tx.run(DELETE.from('hwb.db.PendingFriendshipRequests').where({ ID: { in: duplicates } }));
}

async function mergeAccountData(tx, from, to) {
  const { SELECT, UPDATE, DELETE, INSERT, UPSERT } = cds.ql;
  await require('./stamp-booklets').mergeBooklets(tx, from, to);
  for (const name of ['Stampings', 'StampBooklets', 'RouteCalculationRequest']) {
    await tx.run(UPDATE(`hwb.db.${name}`).set({ createdBy: to }).where({ createdBy: from }));
  }
  for (const name of ['StampNotes', 'StampNotices', 'Tours', 'Attachments_local', 'PlaceSearchCache', 'ThemeCollections', 'ContentReports']) {
    await tx.run(UPDATE(`hwb.db.${name}`).set({ createdBy: to, ...keepAudit }).where({ createdBy: from }));
    await tx.run(UPDATE(`hwb.db.${name}`).set({ modifiedBy: to, modifiedAt: { ref: ['modifiedAt'] } }).where({ modifiedBy: from }));
  }
  await tx.run(UPDATE('hwb.db.StampNotices').set({ reviewedBy: to, ...keepAudit }).where({ reviewedBy: from }));
  await tx.run(UPDATE('hwb.db.ContentReports').set({ targetUser: to, ...keepAudit }).where({ targetUser: from }));
  await tx.run(DELETE.from('hwb.db.ContentReports').where({ createdBy: to, targetUser: to }));
  for (const column of ['targetUser', 'decidedBy']) {
    await tx.run(UPDATE('hwb.db.ModerationDecisions').set({ [column]: to }).where({ [column]: from }));
  }

  for (const column of ['fromUser_ID', 'toUser_ID', 'createdBy']) {
    await tx.run(UPDATE('hwb.db.Friendships').set({ [column]: to }).where({ [column]: from }));
  }
  for (const column of ['fromUser_ID', 'toUser_ID']) {
    await tx.run(UPDATE('hwb.db.PendingFriendshipRequests').set({ [column]: to }).where({ [column]: from }));
  }
  await mergeFriendships(tx, to);

  const blocks = await tx.run(SELECT.from('hwb.db.UserBlocks').where({ fromUser: from }).or({ toUser: from }));
  await tx.run(DELETE.from('hwb.db.UserBlocks').where({ fromUser: from }).or({ toUser: from }));
  for (const block of blocks) {
    const entry = { ...block, fromUser: block.fromUser === from ? to : block.fromUser,
      toUser: block.toUser === from ? to : block.toUser };
    if (entry.fromUser === entry.toUser) continue;
    if (!await tx.run(SELECT.one.from('hwb.db.UserBlocks').where({ fromUser: entry.fromUser, toUser: entry.toUser }))) {
      await tx.run(INSERT.into('hwb.db.UserBlocks').entries(entry));
    }
  }

  // Same invariant as blockUser: no friendship or request survives between blocked profiles.
  const merged = await tx.run(SELECT.from('hwb.db.UserBlocks').where({ fromUser: to }).or({ toUser: to }));
  for (const block of merged) {
    for (const name of ['PendingFriendshipRequests', 'Friendships']) {
      await tx.run(DELETE.from(`hwb.db.${name}`).where({ fromUser_ID: block.fromUser, toUser_ID: block.toUser })
        .or({ fromUser_ID: block.toUser, toUser_ID: block.fromUser }));
    }
  }

  // The searches of both profiles count. Premium belongs to the login, not to the old profile.
  const [kept, used] = await Promise.all([to, from].map(createdBy => tx.run(SELECT.from('hwb.db.TourAutomationUsage').where({ createdBy }))));
  for (const { month, used: count } of used) {
    const total = count + (kept.find(row => row.month === month)?.used ?? 0);
    await tx.run(UPSERT.into('hwb.db.TourAutomationUsage').entries({ createdBy: to, month, used: total }));
  }
  await tx.run(DELETE.from('hwb.db.TourAutomationUsage').where({ createdBy: from }));
  await tx.run(DELETE.from('hwb.db.PremiumAccess').where({ createdBy: to }));
  await tx.run(UPDATE('hwb.db.PremiumAccess').set({ createdBy: to }).where({ createdBy: from }));

  await tx.run(UPDATE('hwb.db.NewsletterConsents').set({ userId: to }).where({ userId: from }));

  const badge = await tx.run(SELECT.one.from('hwb.db.BadgeProfiles').where({ userId: to }));
  if (badge) await tx.run(DELETE.from('hwb.db.BadgeProfiles').where({ userId: from }));
  else await tx.run(UPDATE('hwb.db.BadgeProfiles').set({ userId: to }).where({ userId: from }));
}

async function linkLegacyAccount(tx, user) {
  const { SELECT, INSERT, UPDATE, DELETE } = cds.ql;
  const login = loginOf(user);
  const legacy = await findLegacyAccount(tx, login, { lock: true });
  if (!legacy) return null;
  const current = await tx.run(SELECT.one.from('hwb.db.ExternalUsers').where({ ID: login.id }).forUpdate());
  await tx.run(INSERT.into('hwb.db.AuthIdentities').entries({ subject: login.subject, internalId: legacy.ID,
    proofReference: PROOF_REFERENCE, linkedAt: new Date().toISOString() }));
  await mergeAccountData(tx, login.id, legacy.ID);
  const profile = {};
  // A moderation restriction on either profile survives the takeover.
  const { PENDING_CLEARED } = require('./profile-pictures');
  if (current?.contentRestricted || legacy.contentRestricted) {
    // A restriction on either profile removes every picture, also pending ones.
    Object.assign(profile, { contentRestricted: true, picture: null, pictureAttachment: null, ...PENDING_CLEARED });
  } else {
    if (!legacy.picture && current?.picture) {
      Object.assign(profile, { picture: current.picture, pictureAttachment: current.pictureAttachment ?? null });
    }
    if (!legacy.pendingPicture && current?.pendingPicture) {
      for (const key of Object.keys(PENDING_CLEARED)) profile[key] = current[key] ?? null;
    }
    // A rejected or tried provider picture and the choice "no picture" survive the takeover.
    if (!legacy.providerPictureSource && current?.providerPictureSource) profile.providerPictureSource = current.providerPictureSource;
    if (current?.pictureOptOut && !legacy.picture && !legacy.pendingPicture) profile.pictureOptOut = true;
  }
  if (!legacy.onboardingCompleted && current?.onboardingCompleted) profile.onboardingCompleted = true;
  if (Object.keys(profile).length) await tx.run(UPDATE('hwb.db.ExternalUsers').set(profile).where({ ID: legacy.ID }));
  await tx.run(DELETE.from('hwb.db.ExternalUsers').where({ ID: login.id }));
  return { from: login.id, to: legacy.ID };
}

// True when a request was authenticated for a login that has since been taken over.
async function isRetiredIdentity(tx, user) {
  const attr = user?.attr;
  if (!attr?.providerSubject || attr.linked) return false;
  const link = await tx.run(cds.ql.SELECT.one.from('hwb.db.AuthIdentities').where({ subject: attr.providerSubject }));
  return !!link && link.internalId !== user.id;
}

function registerLegacyAccountLink(service) {
  service.on('getLegacyAccountCandidate', req => {
    // Contains another profile's name and picture; keep it out of HTTP and client caches.
    req.http?.res?.setHeader('Cache-Control', 'no-store');
    return getLegacyAccountCandidate(cds.tx(req), req.user);
  });
  service.on('linkLegacyAccount', async req => {
    // Idempotent: a retry after a lost response arrives already mapped to the legacy profile.
    if (req.user.attr?.linked) return 'Dein bisheriges Konto wurde übernommen.';
    const result = await linkLegacyAccount(cds.tx(req), req.user);
    if (!result) return req.reject(409, 'Für dieses Konto ist keine Übernahme möglich.');
    const { clearExternalUserCaches } = require('./auth-utils');
    clearExternalUserCaches(result.from);
    clearExternalUserCaches(result.to);
    require('./image-cache').invalidateImageCachesAfterCommit(req);
    return 'Dein bisheriges Konto wurde übernommen.';
  });
}

module.exports = { isLegacyId, isRetiredIdentity, findLegacyAccount, getLegacyAccountCandidate, linkLegacyAccount,
  mergeAccountData, registerLegacyAccountLink, PROOF_REFERENCE };

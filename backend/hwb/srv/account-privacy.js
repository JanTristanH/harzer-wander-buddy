const cds = require('@sap/cds');
const { createHash } = require('node:crypto');
const { default: fetch } = require('node-fetch');
const { buffer } = require('node:stream/consumers');
const { failureKind, withRetry, startWorker, runAfterCommit } = require('./background-tasks');
const subjectHash = id => createHash('sha256').update(id).digest('hex');

async function isAccountDeleted(id, tx) {
  if (!id) return false;
  const db = tx || await cds.connect.to('db');
  return Boolean(await db.run(cds.ql.SELECT.one.from('hwb.db.AccountDeletions')
    .where({ subjectHash: subjectHash(id) })));
}

async function collectMyData(tx, id) {
  const { SELECT } = cds.ql;
  const result = { exportedAt: new Date().toISOString(), profile: null };
  result.profile = await tx.run(SELECT.one.from('hwb.db.ExternalUsers').where({ ID: id }));
  result.badgeProfile = await tx.run(SELECT.one.from('hwb.db.BadgeProfiles').where({ userId: id })) ?? null;
  result.AuthIdentities = await tx.run(SELECT.from('hwb.db.AuthIdentities').where({ internalId: id }));
  for (const name of ['Stampings', 'StampBooklets', 'StampNotes', 'StampNotices', 'Tours', 'Attachments_local', 'RouteCalculationRequest', 'PlaceSearchCache']) {
    result[name] = await tx.run(SELECT.from(`hwb.db.${name}`).where({ createdBy: id }));
  }
  result.Friendships = await tx.run(SELECT.from('hwb.db.Friendships')
    .where({ fromUser_ID: id }).or({ toUser_ID: id }));
  result.PendingFriendshipRequests = await tx.run(SELECT.from('hwb.db.PendingFriendshipRequests')
    .where({ fromUser_ID: id }).or({ toUser_ID: id }));
  result.UserBlocks = await tx.run(SELECT.from('hwb.db.UserBlocks').where({ fromUser: id }));
  result.ContentReports = await tx.run(SELECT.from('hwb.db.ContentReports').where({ createdBy: id }));
  // The report behind a decision belongs to the reporter, `decidedBy` to the admin. Like the reports themselves, reports
  // closed without a measure are not disclosed to the reported person.
  result.ModerationDecisions = (await tx.run(SELECT.from('hwb.db.ModerationDecisions')
    .where({ targetUser: id, measure: { '!=': 'no_action' } })))
    .map(({ reportId: _reportId, decidedBy: _decidedBy, ...decision }) => decision);
  result.NewsletterConsents = await tx.run(SELECT.from('hwb.db.NewsletterConsents').where({ userId: id }));
  const tours = result.Tours.map(tour => tour.ID);
  result.Tour2TravelTime = tours.length ? await tx.run(SELECT.from('hwb.db.Tour2TravelTime')
    .where({ tour_ID: { in: tours } })) : [];
  // Preserve uploaded image bytes in a portable JSON encoding.
  for (const attachment of result.Attachments_local) {
    // CAP excludes media fields from SELECT *. Read each blob explicitly and
    // consume driver streams before JSON serialization / transaction completion.
    const image = await tx.run(SELECT.one.from('hwb.db.Attachments_local')
      .columns('content').where({ ID: attachment.ID, createdBy: id }));
    if (image?.content != null) {
      const bytes = Buffer.isBuffer(image.content) ? image.content : await buffer(image.content);
      attachment.content = bytes.toString('base64');
    } else attachment.content = null;
  }
  return result;
}

async function eraseMyData(tx, id, externalIdentity = true) {
  const { SELECT, DELETE, INSERT, UPDATE } = cds.ql;
  await tx.run(SELECT.one.from('hwb.db.ExternalUsers').where({ ID: id }).forUpdate());
  const existing = await tx.run(SELECT.one.from('hwb.db.AccountDeletions')
    .where({ subjectHash: subjectHash(id) }));
  const link = externalIdentity ? await tx.run(SELECT.one.from('hwb.db.AuthIdentities').where({ internalId: id })) : null;
  const provider = link || id.startsWith('supabase|') ? 'supabase' : 'auth0';
  const providerSubject = link?.subject || (provider === 'supabase' ? id.slice(9) : id);
  if (link) await tx.run(UPDATE('hwb.db.AuthIdentities').set({ revokedAt: new Date().toISOString() }).where({ subject: link.subject }));
  if (!existing) await tx.run(INSERT.into('hwb.db.AccountDeletions').entries({
    subjectHash: subjectHash(id), pendingSubject: externalIdentity ? providerSubject : null, provider,
    requestedAt: new Date().toISOString(), completedAt: externalIdentity ? null : new Date().toISOString()
  }));
  const tours = await tx.run(SELECT.from('hwb.db.Tours').columns('ID').where({ createdBy: id }));
  if (tours.length) await tx.run(DELETE.from('hwb.db.Tour2TravelTime')
    .where({ tour_ID: { in: tours.map(tour => tour.ID) } }));
  await tx.run(DELETE.from('hwb.db.PendingFriendshipRequests').where({ fromUser_ID: id }).or({ toUser_ID: id }));
  await tx.run(DELETE.from('hwb.db.Friendships').where({ fromUser_ID: id }).or({ toUser_ID: id }).or({ createdBy: id }));
  for (const name of ['Stampings', 'StampBooklets', 'StampNotes', 'StampNotices', 'Tours', 'Attachments_local', 'RouteCalculationRequest']) {
    await tx.run(DELETE.from(`hwb.db.${name}`).where({ createdBy: id }));
  }
  // Scrub audit fields in shared/admin records changed by the deleted user.
  for (const name of ['StampNotes', 'StampNotices', 'Tours', 'Attachments_local', 'PlaceSearchCache', 'ThemeCollections']) {
    await tx.run(UPDATE(`hwb.db.${name}`).set({ modifiedBy: null }).where({ modifiedBy: id }));
  }
  // Keep the managed fields when scrubbing a different audit column.
  await tx.run(UPDATE('hwb.db.StampNotices').set({ reviewedBy: null,
    modifiedBy: { ref: ['modifiedBy'] }, modifiedAt: { ref: ['modifiedAt'] } }).where({ reviewedBy: id }));
  await tx.run(UPDATE('hwb.db.ThemeCollections').set({ createdBy: null,
    modifiedBy: { ref: ['modifiedBy'] }, modifiedAt: { ref: ['modifiedAt'] } }).where({ createdBy: id }));
  await tx.run(DELETE.from('hwb.db.UserBlocks').where({ fromUser: id }).or({ toUser: id }));
  await tx.run(DELETE.from('hwb.db.ContentReports').where({ createdBy: id }).or({ targetUser: id }));
  await tx.run(DELETE.from('hwb.db.ModerationDecisions').where({ targetUser: id }));
  await tx.run(UPDATE('hwb.db.ModerationDecisions').set({ decidedBy: null }).where({ decidedBy: id }));
  await tx.run(DELETE.from('hwb.db.PlaceSearchCache').where({ createdBy: id }));
  await tx.run(DELETE.from('hwb.db.BadgeProfiles').where({ userId: id }));
  await tx.run(DELETE.from('hwb.db.NewsletterConsents').where({ userId: id }));
  await tx.run(DELETE.from('hwb.db.ExternalUsers').where({ ID: id }));
}

function legacyDeletionConfigured() {
  return Boolean(process.env.AUTH0_ACCOUNT_DELETION_MODE === 'dedicated-tenant' &&
    process.env.ISSUER_BASE_URL?.startsWith('https://') &&
    process.env.AUTH0_MANAGEMENT_CLIENT_ID && process.env.AUTH0_MANAGEMENT_CLIENT_SECRET);
}

const deletionError = (code, message) => Object.assign(new Error(message), { code });

async function deleteAuth0Identity(id) {
  if (!legacyDeletionConfigured()) throw deletionError('NOT_CONFIGURED', 'Auth0 account deletion is not configured');
  const issuer = new URL(process.env.ISSUER_BASE_URL).origin;
  const tokenResponse = await fetch(`${issuer}/oauth/token`, {
    method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials',
      client_id: process.env.AUTH0_MANAGEMENT_CLIENT_ID,
      client_secret: process.env.AUTH0_MANAGEMENT_CLIENT_SECRET,
      audience: `${issuer}/api/v2/`, scope: 'delete:users' })
  });
  if (!tokenResponse.ok) throw deletionError('PROVIDER_ERROR', `Auth0 management authentication failed (${tokenResponse.status})`);
  const { access_token } = await tokenResponse.json();
  if (!access_token) throw deletionError('PROVIDER_ERROR', 'Auth0 management token missing');
  const response = await fetch(`${issuer}/api/v2/users/${encodeURIComponent(id)}`, {
    method: 'DELETE', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${access_token}` }
  });
  if (!response.ok && response.status !== 404) throw deletionError('PROVIDER_ERROR', `Auth0 deletion failed (${response.status})`);
}

function deletionConfigured() {
  try {
    require('./supabase-auth').projectUrl();
    return process.env.SUPABASE_ACCOUNT_DELETION_MODE === 'dedicated-project' &&
      !!process.env.SUPABASE_SECRET_KEY;
  } catch { return false; }
}
async function deleteSupabaseIdentity(id) {
  if (!deletionConfigured() || !require('./supabase-auth').UUID.test(id)) throw deletionError('NOT_CONFIGURED', 'Supabase deletion not configured');
  // Hard delete removes refresh sessions. Strict backend auth.sessions checks also reject existing JWTs.
  const { error } = await require('./supabase-auth').adminClient().auth.admin.deleteUser(id, false);
  if (error && error.status !== 404) throw deletionError('PROVIDER_ERROR', 'Supabase deletion pending');
}
async function deleteProviderIdentity(id, provider) {
  if (provider === 'supabase') return deleteSupabaseIdentity(id);
  // Rows created before this migration have NULL provider and remain Auth0 jobs.
  if (!provider || provider === 'auth0') return deleteAuth0Identity(id);
  throw new Error('Unknown deletion provider');
}

const REPORT_RETENTION_MONTHS = 12;
const REPORT_BATCH_SIZE = 100;
// Reports expire 12 months after they were closed; open and published ones never do.
// Official notices are excluded: a "removed" row keeps suppressing the next import.
const CLOSED_REPORTS = {
  'hwb.db.ContentReports': { status: 'resolved' },
  'hwb.db.StampNotices': { source: 'community', status: { in: ['rejected', 'resolved'] } },
  'hwb.db.ModerationDecisions': {},
};
// No common closing time is stored. modifiedAt is set on closing and never precedes it, so
// a later change can only extend the period. Decisions are final and count from decidedAt,
// so attempts to deliver their mail do not extend it. Active blocks (UserBlocks) have no expiry.
async function deleteExpiredReports(db, now = new Date()) {
  const { SELECT, DELETE } = cds.ql;
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - REPORT_RETENTION_MONTHS);
  // 29 February minus 12 months overflows to 1 March, which would delete a day early.
  if (cutoff.getUTCDate() !== now.getUTCDate()) cutoff.setUTCDate(0);
  let deleted = 0;
  for (const [entity, closed] of Object.entries(CLOSED_REPORTS)) {
    const since = entity === 'hwb.db.ModerationDecisions' ? 'decidedAt' : 'modifiedAt';
    const expired = { ...closed, [since]: { '<': cutoff.toISOString() } };
    const rows = await db.run(SELECT.from(entity).columns('ID')
      .where(expired).orderBy(since, 'ID').limit(REPORT_BATCH_SIZE));
    // Repeat the condition: a report reopened since the SELECT must survive.
    if (rows.length) deleted += await db.run(DELETE.from(entity)
      .where({ ID: { in: rows.map(row => row.ID) }, ...expired }));
  }
  if (deleted) console.info('[report-retention] Deleted expired reports:', deleted);
  return deleted;
}

// An entry stays reserved for one attempt this long, also if that attempt fails or its instance dies.
const CLAIM_MS = 120000;
/**
 * Deletes the logins of erased accounts. Several instances may run this at the same time: every attempt is
 * claimed atomically. An entry leaves the queue only after the provider confirmed the deletion or no longer
 * knows the login, so a run may stop anywhere and be repeated.
 */
async function processAccountDeletions(deleteIdentity = deleteProviderIdentity, clock = Date.now) {
  const db = await cds.connect.to('db');
  const { SELECT, UPDATE, DELETE } = cds.ql;
  // Enforce physical cache expiry even without another search, an empty
  // deletion queue, or a failing identity provider. Undated entries are unusable.
  await db.run(DELETE.from('hwb.db.PlaceSearchCache')
    .where('expiresAt <=', new Date().toISOString()).or('expiresAt is null'));
  // Retry the least recently attempted entries first. Persistent failures must
  // not monopolize every batch. Existing rows need no timestamp backfill.
  const claimable = () => ['pendingSubject is not null and (lastAttemptAt is null or lastAttemptAt <=',
    new Date(clock() - CLAIM_MS).toISOString(), ')'];
  const pending = await db.run(SELECT.from('hwb.db.AccountDeletions')
    .where(...claimable())
    .orderBy`coalesce(lastAttemptAt, requestedAt) asc, subjectHash asc`.limit(20));
  let processed = 0, failed = 0;
  for (const entry of pending) {
    const claimed = await db.run(UPDATE('hwb.db.AccountDeletions')
      .set({ lastAttemptAt: new Date(clock()).toISOString() })
      .where({ subjectHash: entry.subjectHash }).and(...claimable()));
    if (!claimed) continue;
    try {
      await deleteIdentity(entry.pendingSubject, entry.provider);
      await withRetry(() => db.run(UPDATE('hwb.db.AccountDeletions').set({ pendingSubject: null,
        completedAt: new Date().toISOString() }).where({ subjectHash: entry.subjectHash })));
      processed += 1;
    } catch (error) {
      failed += 1;
      // No subject, profile, token or provider response is written to logs.
      console.error(`[account-deletion] Identity deletion pending (${failureKind(error)}); retry scheduled.`);
    }
  }
  await db.run(DELETE.from('hwb.db.RouteCalculationRequest').where('createdAt <',
    new Date(Date.now() - 86400000).toISOString()));
  // Supabase access token age is limited to one hour and sessions are checked online.
  // Keep replay protection 30 days AFTER completion; never expire pending jobs.
  await db.run(DELETE.from('hwb.db.AccountDeletions').where('completedAt <',
    new Date(Date.now() - 30 * 86400000).toISOString()));
  const revoked = await db.run(SELECT.from('hwb.db.AuthIdentities').where('revokedAt <',
    new Date(Date.now() - 30 * 86400000).toISOString()));
  for (const link of revoked) {
    if (!await isAccountDeleted(link.internalId)) await db.run(DELETE.from('hwb.db.AuthIdentities').where({ subject: link.subject }));
  }
  const remaining = await db.run(SELECT.one.from('hwb.db.AccountDeletions')
    .columns('count(*) as total').where('pendingSubject is not null'));
  return { processed, failed, remaining: Number(remaining?.total || 0) };
}

/** Supabase-Nutzer-ID des Kontos; `null` bei Alt-Konten ohne Supabase-Identität. */
async function supabaseSubjectOf(tx, id) {
  const link = await tx.run(cds.ql.SELECT.one.from('hwb.db.AuthIdentities').where({ internalId: id }));
  const subject = link?.subject || (id.startsWith('supabase|') ? id.slice(9) : null);
  return subject && require('./supabase-auth').UUID.test(subject) ? subject : null;
}

function registerAccountPrivacy(service) {
  service.before('*', async req => {
    if (!req.user?.id) return;
    const tx = cds.tx(req);
    // Serialize writes with deletion so a pre-authenticated in-flight write cannot recreate orphaned data.
    if (req.event !== 'READ') await tx.run(cds.ql.SELECT.one.from('hwb.db.ExternalUsers').where({ ID: req.user.id }).forUpdate());
    // A request authenticated before an account takeover committed must not write to the retired profile.
    if (req.event !== 'READ' && await require('./legacy-account-link').isRetiredIdentity(tx, req.user)) {
      return req.reject(409, 'Dein Konto wurde gerade übernommen. Bitte versuche es erneut.');
    }
    const deleted = await tx.run(cds.ql.SELECT.one.from('hwb.db.AccountDeletions').where({ subjectHash: subjectHash(req.user.id) }));
    if (deleted) req.reject(401, 'Dieses Konto wurde gelöscht.');
  });
  service.on('exportMyData', async req => JSON.stringify(await collectMyData(cds.tx(req), req.user.id)));
  service.on('deleteMyAccount', async req => {
    if (req.data.confirmation !== 'DELETE') return req.reject(400, 'Bitte bestätige die endgültige Kontolöschung.');
    const externalIdentity = !cds.env.profiles.includes('dev-basic') && cds.env.requires.auth?.kind !== 'mocked';
<<<<<<< HEAD
    if (externalIdentity && !deletionConfigured()) return req.reject(503,
      'Die Kontolöschung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.');
    // Sign in with Apple: Verknüpfung serverseitig aus Supabase bestimmen und das
    // Apple-Token vor der Datenlöschung widerrufen. Der Code gilt nur einmal.
    let apple = { status: 'none' };
    if (externalIdentity) {
      const supabaseUserId = await supabaseSubjectOf(cds.tx(req), req.user.id);
      try {
        apple = await require('./apple-token-revocation').revokeAppleBeforeDeletion({
          supabaseUserId, code: req.data.appleAuthorizationCode });
      } catch (error) {
        return req.reject(error.status || 502, error.message);
      }
=======
    if (externalIdentity && !deletionConfigured()) {
      console.error('[account-deletion] Rejected: check SUPABASE_URL, SUPABASE_SECRET_KEY and SUPABASE_ACCOUNT_DELETION_MODE.');
      return req.reject(503, 'Die Kontolöschung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.');
>>>>>>> origin/develop
    }
    await eraseMyData(cds.tx(req), req.user.id, externalIdentity);
    require('./image-cache').invalidateImageCachesAfterCommit(req);
    const { clearExternalUserCaches } = require('./auth-utils');
    clearExternalUserCaches(req.user.id);
    runAfterCommit(req, 'account-deletion', () => processAccountDeletions());
    const result = externalIdentity ? 'Deine App-Daten wurden gelöscht. Die Löschung des Anmeldekontos wird verarbeitet.' : 'Deine App-Daten wurden gelöscht.';
    return apple.status === 'manual' ? `${result} ${require('./apple-token-revocation').MANUAL_REVOCATION_HINT}` : result;
  });
}

function startAccountDeletionWorker() {
  startWorker('account-deletion', () => processAccountDeletions(), 60000);
  startWorker('report-retention', async () => deleteExpiredReports(await cds.connect.to('db')), 3600000);
}
module.exports = { subjectHash, isAccountDeleted, collectMyData, eraseMyData,
  deletionConfigured, legacyDeletionConfigured, deleteAuth0Identity, deleteSupabaseIdentity, deleteProviderIdentity, deleteExpiredReports, processAccountDeletions, registerAccountPrivacy, startAccountDeletionWorker };

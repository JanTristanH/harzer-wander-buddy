const cds = require('@sap/cds');
const { containsBlockedTerm, BLOCKED_NAME_MESSAGE, CONTENT_RESTRICTED_MESSAGE } = require('./content-filter');
async function blockedUserIds(req) {
  const rows = await cds.tx(req).run(cds.ql.SELECT.from('hwb.db.UserBlocks')
    .where({ fromUser: req.user.id }).or({ toUser: req.user.id }));
  return rows.map(row => row.fromUser === req.user.id ? row.toUser : row.fromUser);
}
async function visibleUserIds(req, ids) {
  const blocked = new Set(await blockedUserIds(req));
  return ids.filter(id => !blocked.has(id));
}
// Friends whose visits the current user may see: an accepted friendship in both directions.
// Removing a friend deletes only one row, which must revoke access for both sides.
async function mutualFriendIds(req, ids) {
  const me = req.user.id;
  if (Array.isArray(ids) && ids.length === 0) return [];
  const others = Array.isArray(ids) ? { in: ids } : { '!=': null };
  const tx = cds.tx(req);
  const [outgoing, incoming, blocked] = await Promise.all([
    tx.run(cds.ql.SELECT.from('hwb.db.Friendships').columns('toUser_ID')
      .where({ status: 'accepted', fromUser_ID: me, toUser_ID: others })),
    tx.run(cds.ql.SELECT.from('hwb.db.Friendships').columns('fromUser_ID')
      .where({ status: 'accepted', toUser_ID: me, fromUser_ID: others })),
    blockedUserIds(req),
  ]);
  const confirmed = new Set(incoming.map(row => row.fromUser_ID));
  const excluded = new Set([me, ...blocked]);
  return [...new Set(outgoing.map(row => row.toUser_ID))].filter(id => confirmed.has(id) && !excluded.has(id));
}
// Users whose stamp visits and progress the current user may read: themselves and
// mutual friends; admins keep operator access. Blocked users are always excluded.
async function visibleStampingOwnerIds(req, ids) {
  const unique = [...new Set(ids.map(id => String(id ?? '').trim()).filter(Boolean))];
  const visible = await visibleUserIds(req, unique);
  if (req.user.is('admin')) return visible;
  const friends = new Set(await mutualFriendIds(req, visible.filter(id => id !== req.user.id)));
  return visible.filter(id => id === req.user.id || friends.has(id));
}
// Read handlers narrow direct reads of these entities and their expansion on Stampboxes.
// Any other path through them (filters, sorting, nested expansions) would run unchecked.
const PRIVATE_PATHS = ['Stampings', 'StampNotes'];
function usesPrivatePath(node) {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node.ref) && node.ref.some(step => PRIVATE_PATHS.includes(String(step?.id ?? step).split('.').at(-1)))) return true;
  return Object.values(node).some(usesPrivatePath);
}
function hasUncheckedPrivatePath({ query, target }) {
  const { from, columns = [], ...rest } = query.SELECT;
  // Only the target itself, the last step, is checked by its own read handler.
  const source = from.ref ? [{ ref: from.ref.slice(0, -1) }, from.ref.map(step => step.where)] : from;
  // The Stampboxes handler removes foreign rows after the query. Options such as $filter or
  // $count would already have used them, so only a plain expansion with $select is allowed.
  const isPlainExpand = column => column.expand && Object.keys(column).every(key => key === 'ref' || key === 'expand');
  const remaining = columns.map(column => target?.name === 'api.Stampboxes' && isPlainExpand(column) &&
    column.ref?.length === 1 && PRIVATE_PATHS.includes(column.ref[0]) ? { ...column, ref: undefined } : column);
  return [source, remaining, rest].some(usesPrivatePath);
}
function registerCommunitySafety(service) {
  const { SELECT, INSERT, DELETE, UPDATE } = cds.ql;
  async function validateTarget(req) {
    const id = req.data.targetUser?.trim();
    if (!id || id === req.user.id || id.length > 255) return req.reject(400, 'Bitte wähle ein anderes Profil.');
    // Locking serializes with an account takeover that may retire or merge this profile.
    if (!await cds.tx(req).run(SELECT.one.from('hwb.db.ExternalUsers').where({ ID: id }).forUpdate())) {
      return req.reject(404, 'Profil nicht gefunden.');
    }
    return id;
  }
  service.on('moderateReportedUser', async req => {
    if (!req.user.is('admin')) return req.reject(403, 'Administrator access required');
    const decisions = require('./moderation-decisions');
    const reason = decisions.validReason(req, req.data.reason);
    const tx = cds.tx(req);
    let report = await tx.run(SELECT.one.from('hwb.db.ContentReports').where({ ID: req.data.reportId }));
    if (!report) return req.reject(404, 'Meldung nicht gefunden.');
    // A takeover may move the report to a legacy profile while we wait for the lock.
    if (!await tx.run(SELECT.one.from('hwb.db.ExternalUsers').columns('ID').where({ ID: report.targetUser }).forUpdate())) {
      report = await tx.run(SELECT.one.from('hwb.db.ContentReports').where({ ID: req.data.reportId }));
      if (!report || !await tx.run(SELECT.one.from('hwb.db.ExternalUsers').columns('ID')
        .where({ ID: report.targetUser }).forUpdate())) return req.reject(409, 'Das gemeldete Profil hat sich geändert. Bitte erneut versuchen.');
    }
    // Read again under the lock: a parallel or repeated request must not decide and notify twice.
    const { status } = await tx.run(SELECT.one.from('hwb.db.ContentReports').columns('status').where({ ID: report.ID })) ?? {};
    if (!status || status === 'resolved') return req.reject(409, 'Diese Meldung ist nicht mehr offen. Bitte aktualisieren.');
    await decisions.rejectReporterDetails(req, tx, report, reason);
    const effect = await decisions.moderationEffect(tx, report.targetUser);
    await tx.run(UPDATE('hwb.db.ExternalUsers').set({ name: decisions.MODERATED_PROFILE_NAME, picture: null, pictureAttachment: null,
      ...require('./profile-pictures').PENDING_CLEARED, contentRestricted: true }).where({ ID: report.targetUser }));
    await tx.run(UPDATE('hwb.db.Tours').set({ name: decisions.MODERATED_TOUR_NAME }).where({ createdBy: report.targetUser }));
    await tx.run(UPDATE('hwb.db.StampBooklets').set({ name: decisions.MODERATED_BOOKLET_NAME }).where({ createdBy: report.targetUser }));
    await tx.run(DELETE.from('hwb.db.Attachments_local').where({ createdBy: report.targetUser }));
    require('./image-cache').invalidateImageCachesAfterCommit(req);
    await tx.run(UPDATE('hwb.db.ContentReports').set({ status: 'resolved' }).where({ ID: report.ID }));
    const notice = await decisions.recordDecision(req, { targetUser: report.targetUser, reportId: report.ID, measure: 'account_moderated', reason, ...effect });
    require('./auth-utils').clearExternalUserCaches(report.targetUser);
    return `${effect.affected.length ? 'Inhalte entfernt oder ersetzt' : 'Es gab keine Inhalte mehr zu entfernen'}; ${
      effect.restrictionExisted ? 'die Sperre dieses Kontos bestand bereits' : 'weitere Veröffentlichungen dieses Kontos sind gesperrt'}. ${notice}`;
  });
  // Reverses the restriction only: removed pictures and replaced names stay as they are.
  service.on('liftContentRestriction', async req => {
    if (!req.user.is('admin')) return req.reject(403, 'Administrator access required');
    const decisions = require('./moderation-decisions');
    const reason = decisions.validReason(req, req.data.reason);
    const { targetUser } = req.data;
    const tx = cds.tx(req);
    // The lock serializes with moderateReportedUser, a second admin and an account takeover.
    const user = targetUser && await tx.run(SELECT.one.from('hwb.db.ExternalUsers').columns('ID', 'contentRestricted')
      .where({ ID: targetUser }).forUpdate());
    if (!user) return req.reject(404, 'Profil nicht gefunden.');
    if (!user.contentRestricted) return req.reject(409, 'Dieses Konto ist nicht mehr gesperrt. Bitte aktualisieren.');
    // The person can read the reason in the data export.
    for (const report of await tx.run(SELECT.from('hwb.db.ContentReports').where({ targetUser }))) {
      await decisions.rejectReporterDetails(req, tx, report, reason);
    }
    await tx.run(UPDATE('hwb.db.ExternalUsers').set({ contentRestricted: false }).where({ ID: targetUser }));
    await decisions.recordLift(req, { targetUser, reason });
    require('./auth-utils').clearExternalUserCaches(targetUser);
    return 'Sperre aufgehoben. Entfernte Inhalte werden nicht wiederhergestellt; die Person erhält keine automatische E-Mail.';
  });
  // Closes an unfounded report without touching the reported profile.
  service.on('closeReport', async req => {
    const tx = cds.tx(req);
    const closed = await tx.run(UPDATE('hwb.db.ContentReports').set({ status: 'resolved' })
      .where({ ID: req.data.reportId, status: 'open' }));
    if (!closed) return req.reject(409, 'Diese Meldung ist nicht mehr offen. Bitte aktualisieren.');
    const { targetUser } = await tx.run(SELECT.one.from('hwb.db.ContentReports').columns('targetUser').where({ ID: req.data.reportId }));
    await require('./moderation-decisions').recordDecision(req, { targetUser, reportId: req.data.reportId, measure: 'no_action' });
    return 'Meldung ohne Maßnahme abgeschlossen.';
  });
  async function rejectRestricted(req) {
    const user = await cds.tx(req).run(SELECT.one.from('hwb.db.ExternalUsers').columns('contentRestricted')
      .where({ ID: req.user.id }));
    if (user?.contentRestricted) {
      return req.reject(403, CONTENT_RESTRICTED_MESSAGE);
    }
  }
  // Changes the route of a published tour without an UPDATE event on Tours.
  service.before('updateTourByPOIList', async req => {
    if (!req.user.is('admin')) await rejectRestricted(req);
  });
  // One handler, because CAP runs before handlers in parallel and the steps depend on each other.
  service.before(['CREATE', 'UPDATE'], ['Users', 'Tours', 'Attachments'], async req => {
    const isUsers = req.target.name === 'api.Users';
    if (!req.user.is('admin')) {
      if (!isUsers || 'name' in req.data || 'picture' in req.data) await rejectRestricted(req);
      if (req.target.name !== 'api.Attachments' && containsBlockedTerm(req.data.name)) {
        return req.reject(400, BLOCKED_NAME_MESSAGE);
      }
    }
    if (isUsers && 'picture' in req.data) await require('./profile-pictures').submitPicture(req);
  });
  require('./profile-pictures').registerProfilePictures(service);
  require('./moderation-decisions').registerModerationDecisions(service);
  service.on('reportUser' , async req => {
    const targetUser = await validateTarget(req);
    const reason = req.data.reason?.trim();
    if (!reason || reason.length > 2000) return req.reject(400, 'Bitte beschreibe den Inhalt und den Grund (maximal 2000 Zeichen).');
    const cutoff = new Date(Date.now() - 86400000).toISOString();
    const reports = await cds.tx(req).run(SELECT.from('hwb.db.ContentReports').columns('ID')
      .where({ createdBy: req.user.id }).and('createdAt >', cutoff).limit(20));
    if (reports.length >= 20) return req.reject(429, 'Du hast heute bereits viele Meldungen gesendet. Bitte kontaktiere den Support.');
    await cds.tx(req).run(INSERT.into('hwb.db.ContentReports').entries({
      ID: cds.utils.uuid(), targetUser, reason, status: 'open', createdBy: req.user.id,
      createdAt: new Date().toISOString()
    }));
    return 'Deine Meldung wurde gespeichert und wird vom Betreiber geprüft.';
  });
  service.on('blockUser', async req => {
    const targetUser = await validateTarget(req);
    const tx = cds.tx(req);
    const existing = await tx.run(SELECT.one.from('hwb.db.UserBlocks')
      .where({ fromUser: req.user.id, toUser: targetUser }));
    if (!existing) await tx.run(INSERT.into('hwb.db.UserBlocks').entries({
      fromUser: req.user.id, toUser: targetUser, createdAt: new Date().toISOString()
    }));
    for (const name of ['PendingFriendshipRequests', 'Friendships']) {
      await tx.run(DELETE.from(`hwb.db.${name}`).where({ fromUser_ID: req.user.id, toUser_ID: targetUser })
        .or({ fromUser_ID: targetUser, toUser_ID: req.user.id }));
    }
    return 'Profil blockiert. Freundschaften und Stempelberechtigungen wurden entfernt.';
  });
  service.on('unblockUser', async req => {
    await cds.tx(req).run(DELETE.from('hwb.db.UserBlocks').where({ fromUser: req.user.id, toUser: req.data.targetUser }));
    return 'Blockierung aufgehoben.';
  });
  // Apply to the query, before custom/generic handlers, including direct key reads.
  const ownerField = { Users: 'ID', Tours: 'createdBy', Stampings: 'createdBy', Attachments: 'createdBy' };
  for (const [entity, field] of Object.entries(ownerField)) service.before('READ', entity, async req => {
    const ids = await blockedUserIds(req);
    if (ids.length) req.query.where({ [field]: { 'not in': ids } });
  });
  service.before('READ', '*', req => {
    if (!req.user.is('admin') && req.query?.SELECT && hasUncheckedPrivatePath(req)) {
      return req.reject(400, 'Besuche und Notizen können nur direkt abgefragt werden.');
    }
  });
  // Visits reveal where and when someone hiked: only the owner and mutual friends may read them.
  // Visits outside the primary booklet do not count for progress. They are returned only to
  // their owner, and only when asked for by key or booklet, so older apps keep their numbers.
  service.before('READ', 'Stampings', async req => {
    const { from, where } = req.query.SELECT;
    const explicit = from.ref?.at(-1).where || JSON.stringify(where ?? []).includes('"booklet_ID"');
    const admin = req.user.is('admin');
    const friends = admin ? [] : await mutualFriendIds(req);
    const primary = { 'booklet_ID': null, or: { 'booklet.primaryOf': { '!=': null } } };
    if (!admin) req.query.where({ createdBy: { in: [req.user.id, ...friends] } });
    if (explicit) {
      if (!admin) req.query.where({ createdBy: req.user.id, or: primary });
    } else if (admin) req.query.where({ createdBy: { '!=': req.user.id }, or: primary });
    else req.query.where(primary);
  });
  service.before('CREATE', ['Stampings', 'StampNotes', 'Tours', 'Attachments'], req => {
    req.data.createdBy = req.user.id;
  });
  service.before('UPDATE', ['Stampings', 'StampNotes', 'Tours', 'Attachments'], req => {
    if ('createdBy' in req.data && req.data.createdBy !== req.user.id) req.reject(400, 'Die Urheberschaft kann nicht geändert werden.');
  });
  service.before('UPDATE', 'Friendships', req => {
    const forbidden = ['fromUser_ID', 'toUser_ID', 'fromUser', 'toUser', 'status', 'createdBy'];
    if (forbidden.some(key => key in req.data)) req.reject(400, 'Verbindungsdaten können nur über die Freundschaftsfunktionen geändert werden.');
  });
  service.before('CREATE', 'Friendships' , async req => {
    const ids = await blockedUserIds(req);
    const target = req.data.toUser_ID || req.data.toUser?.ID;
    if (ids.includes(target)) req.reject(403, 'Diese Verbindung ist blockiert.');
  });
  service.before(['getUsersProgress', 'getStampFriendVisits', 'stampForGroup'], async req => {
    const csv = typeof req.data.sGroupUserIds === 'string' ? req.data.sGroupUserIds.split(',') : [];
    const ids = [...csv, ...(Array.isArray(req.data.userIds) ? req.data.userIds : [])].map(id => String(id).trim());
    if ((await visibleUserIds(req, ids)).length !== ids.length) req.reject(403, 'Diese Verbindung ist blockiert.');
  });
}
module.exports = { registerCommunitySafety, visibleUserIds, mutualFriendIds, visibleStampingOwnerIds };

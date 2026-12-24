const cds = require('@sap/cds');
const { v5: uuidv5 } = require('uuid');
const { containsBlockedTerm, BLOCKED_NAME_MESSAGE, CONTENT_RESTRICTED_MESSAGE } = require('./content-filter');
const { indexTourStampProgress } = require('./tour-stamp-counts');

const BOOKLETS = 'hwb.db.StampBooklets';
const STAMPINGS = 'hwb.db.Stampings';
const DEFAULT_NAME = 'Mein Stempelheft';
const NAME_MAX_LENGTH = 60;
const MAX_BOOKLETS = 10;
const DEFAULT_NAMESPACE = '5d0f8e0c-6d1b-4b52-9d43-2f0a7f6c1e88';

// Only the primary booklet counts for progress. Visits without a booklet belong to it.
const primaryVisits = where => ({
  ...where, and: { 'booklet_ID': null, or: { 'booklet.primaryOf': { '!=': null } } },
});

// The same ID on every call, so a friend's booklet can be shown before it is stored.
const defaultBookletId = userId => uuidv5(userId, DEFAULT_NAMESPACE);

async function primaryBookletIds(tx, userIds) {
  const rows = await tx.run(cds.ql.SELECT.from(BOOKLETS).columns('ID', 'primaryOf').where({ primaryOf: { in: userIds } }));
  return new Map(rows.map(row => [row.primaryOf, row.ID]));
}

async function otherBookletVisitIds(userId, stampIds) {
  const { SELECT } = cds.ql;
  const rows = await SELECT.from(STAMPINGS).columns('ID').where({ createdBy: userId, stamp_ID: { in: stampIds },
    booklet_ID: { '!=': null }, 'booklet.primaryOf': null });
  return new Set(rows.map(row => row.ID));
}

// Existing users get their first booklet the first time they open or change their booklets.
// Callers hold the row lock on the user (srv/account-privacy.js), so this cannot run twice.
async function ensurePrimaryBooklet(tx, userId) {
  const { INSERT, UPDATE } = cds.ql;
  let ID = (await primaryBookletIds(tx, [userId])).get(userId);
  if (!ID) {
    ID = defaultBookletId(userId);
    await tx.run(INSERT.into(BOOKLETS).entries({ ID, name: DEFAULT_NAME, primaryOf: userId, createdBy: userId }));
  }
  await tx.run(UPDATE(STAMPINGS).set({ booklet_ID: ID }).where({ createdBy: userId, booklet_ID: null }));
  return ID;
}

async function setPrimary(tx, userId, ID) {
  const { UPDATE } = cds.ql;
  // Release first: the owner is unique among primary booklets.
  await tx.run(UPDATE(BOOKLETS).set({ primaryOf: null }).where({ primaryOf: userId }));
  await tx.run(UPDATE(BOOKLETS).set({ primaryOf: userId }).where({ ID, createdBy: userId }));
}

// Account takeover: both primary booklets become one, as their visits did before booklets
// existed. Other booklets are kept; the caller transfers their owner.
async function mergeBooklets(tx, from, to) {
  const { UPDATE, DELETE } = cds.ql;
  const primaries = await primaryBookletIds(tx, [from, to]);
  const source = primaries.get(from), target = primaries.get(to);
  if (!source && !target) return;
  await tx.run(UPDATE(STAMPINGS).set({ booklet_ID: target ?? source }).where({ createdBy: { in: [from, to] }, booklet_ID: null }));
  if (!source) return;
  if (!target) {
    await tx.run(UPDATE(BOOKLETS).set({ primaryOf: to }).where({ ID: source }));
    return;
  }
  await tx.run(UPDATE(STAMPINGS).set({ booklet_ID: target }).where({ booklet_ID: source }));
  await tx.run(DELETE.from(BOOKLETS).where({ ID: source }));
}

async function summarize(tx, userId, booklets) {
  const { SELECT } = cds.ql;
  const stamps = await tx.run(SELECT.from('hwb.db.Stampboxes').columns('ID', 'number', 'stampType', 'catalogKey'));
  const visits = await tx.run(SELECT.from(STAMPINGS).columns('stamp_ID', 'visitedAt', 'booklet_ID').where({ createdBy: userId }));
  const primaryId = booklets.find(booklet => booklet.primaryOf).ID;
  const rows = visits.map(visit => ({ ...visit, createdBy: visit.booklet_ID ?? primaryId }));
  // Counted per booklet instead of per user.
  const { keys, visitedByUser } = indexTourStampProgress(stamps, rows);
  const totalCount = new Set(keys.values()).size;
  return booklets.map(booklet => {
    const times = rows.filter(row => row.createdBy === booklet.ID && row.visitedAt)
      .map(row => new Date(row.visitedAt).toISOString()).sort();
    return { ID: booklet.ID, name: booklet.name, isPrimary: !!booklet.primaryOf,
      visitedCount: visitedByUser.get(booklet.ID)?.size || 0, totalCount,
      firstVisitAt: times[0] ?? null, lastVisitAt: times.at(-1) ?? null };
  }).sort((a, b) => b.isPrimary - a.isPrimary);
}

// Friends see booklet names, so they follow the same rules as tour names.
async function validName(req) {
  const name = typeof req.data.name === 'string' ? req.data.name.trim() : '';
  if (!name || name.length > NAME_MAX_LENGTH) {
    return req.reject(400, `Bitte gib einen Namen mit höchstens ${NAME_MAX_LENGTH} Zeichen ein.`);
  }
  if (req.user.is('admin')) return name;
  if (containsBlockedTerm(name)) return req.reject(400, BLOCKED_NAME_MESSAGE);
  const user = await cds.tx(req).run(cds.ql.SELECT.one.from('hwb.db.ExternalUsers').columns('contentRestricted').where({ ID: req.user.id }));
  if (user?.contentRestricted) return req.reject(403, CONTENT_RESTRICTED_MESSAGE);
  return name;
}

async function ownBooklet(req, ID = req.data.ID) {
  const booklet = ID && await cds.tx(req).run(cds.ql.SELECT.one.from(BOOKLETS).where({ ID, createdBy: req.user.id }));
  return booklet || req.reject(404, 'Dieses Heft gibt es nicht mehr.');
}

function register(service) {
  const { SELECT, INSERT, UPDATE, DELETE } = cds.ql;

  service.on('getStampBooklets', async req => {
    const tx = cds.tx(req);
    const userId = req.data.userId || req.user.id;
    const own = userId === req.user.id;
    if (own) await ensurePrimaryBooklet(tx, userId);
    else {
      const [friend] = await require('./community-safety').mutualFriendIds(req, [userId]);
      if (!friend) return [];
    }
    const booklets = await tx.run(SELECT.from(BOOKLETS).where({ createdBy: userId }).orderBy('createdAt desc', 'ID'));
    if (!booklets.some(booklet => booklet.primaryOf)) {
      booklets.push({ ID: defaultBookletId(userId), name: DEFAULT_NAME, primaryOf: userId });
    }
    return summarize(tx, userId, booklets);
  });

  service.on('createStampBooklet', async req => {
    const tx = cds.tx(req);
    const userId = req.user.id;
    const name = await validName(req);
    const ID = req.data.ID || cds.utils.uuid();
    await ensurePrimaryBooklet(tx, userId);
    const booklets = await tx.run(SELECT.from(BOOKLETS).columns('ID').where({ createdBy: userId }));
    if (booklets.some(booklet => booklet.ID === ID)) return ID;
    if (booklets.length >= MAX_BOOKLETS) return req.reject(400, `Du kannst höchstens ${MAX_BOOKLETS} Hefte anlegen.`);
    await tx.run(INSERT.into(BOOKLETS).entries({ ID, name, createdBy: userId }));
    if (req.data.isPrimary) await setPrimary(tx, userId, ID);
    return ID;
  });

  service.on('renameStampBooklet', async req => {
    const name = await validName(req);
    const { ID } = await ownBooklet(req);
    await cds.tx(req).run(UPDATE(BOOKLETS).set({ name }).where({ ID }));
  });

  service.on('setPrimaryStampBooklet', async req => {
    const tx = cds.tx(req);
    const { ID } = await ownBooklet(req);
    // Visits without a booklet stay with the booklet that was primary until now.
    await ensurePrimaryBooklet(tx, req.user.id);
    await setPrimary(tx, req.user.id, ID);
  });

  service.on('deleteStampBooklet', async req => {
    const tx = cds.tx(req);
    const { ID, primaryOf } = await ownBooklet(req);
    if (primaryOf) return req.reject(400, 'Das Primärheft kann nicht gelöscht werden. Lege zuerst ein anderes Heft als Primärheft fest.');
    await tx.run(DELETE.from(STAMPINGS).where({ createdBy: req.user.id, booklet_ID: ID }));
    await tx.run(DELETE.from(BOOKLETS).where({ ID }));
  });

  // Not a before handler: those run in parallel with the row lock that keeps the booklet from
  // being deleted or replaced as primary in the meantime.
  service.on('CREATE', 'Stampings', async (req, next) => {
    const requested = req.data.booklet_ID ?? req.data.booklet?.ID;
    delete req.data.booklet;
    // Older apps name no booklet: their stamps land in the primary one.
    req.data.booklet_ID = requested
      ? (await ownBooklet(req, requested)).ID
      : (await primaryBookletIds(cds.tx(req), [req.user.id])).get(req.user.id) ?? null;
    return next();
  });
  service.before('UPDATE', 'Stampings', req => {
    if ('booklet_ID' in req.data || 'booklet' in req.data) return req.reject(400, 'Ein Stempel kann nicht in ein anderes Heft verschoben werden.');
  });
}

module.exports = { register, primaryVisits, primaryBookletIds, otherBookletVisitIds, mergeBooklets };

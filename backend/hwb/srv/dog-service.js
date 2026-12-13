const cds = require('@sap/cds');
const sharp = require('sharp');
const { visibleUserIds } = require('./community-safety');
const { regularStampKeys } = require('./tour-stamp-counts');

async function cleanProfile(profile, req) {
  const name = typeof profile?.name === 'string' && profile.name.trim();
  if (!name || name.length > 32 || (profile.frame != null &&
      !['bronze', 'silver', 'gold', 'king', 'emperor'].includes(profile.frame))) {
    return req.reject(400, 'Ungültiges Hundeprofil.');
  }
  let picture = null;
  if (profile.picture != null) {
    const raw = profile.picture;
    if (typeof raw !== 'string' || raw.length > 550000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(raw)) {
      return req.reject(400, 'Ungültiges Profilbild.');
    }
    try {
      const bytes = Buffer.from(raw.split(',')[1], 'base64');
      if (bytes[0] !== 255 || bytes[1] !== 216) throw new Error();
      const jpeg = await sharp(bytes, { limitInputPixels: 1024 * 1024 })
        .resize(512, 512, { fit: 'cover', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
      picture = 'data:image/jpeg;base64,' + jpeg.toString('base64');
    } catch { return req.reject(400, 'Ungültiges Profilbild.'); }
  }
  return { name, picture, frame: profile.frame || null };
}

module.exports = function registerDogService(service) {
  const { DogPasses, ExternalUsers, Friendships, Stampboxes } = cds.entities('hwb.db');
  const { SELECT, UPSERT } = cds.ql;

  service.on('syncDogPass', async req => {
    const userId = req.user.id;
    if (req.data.owner !== userId) return req.reject(403, 'Konto hat gewechselt.');
    let changes;
    try { changes = JSON.parse(req.data.changes); } catch { /* validated below */ }
    if (!Array.isArray(changes) || changes.length > 500) return req.reject(400, 'Ungültige Änderungen.');
    const tx = cds.tx(req);
    // Serialize writes, including the first sync and concurrent account deletion.
    if (changes.length && !await tx.run(SELECT.one.from(ExternalUsers).columns('ID').where({ ID: userId }).forUpdate())) {
      return req.reject(404, 'Konto nicht gefunden.');
    }
    const row = await tx.run(SELECT.one.from(DogPasses).where({ userId }));
    const profile = { name: row?.name || '', picture: row?.picture || null, frame: row?.frame || null };
    let shared = !!row?.shared;
    const history = new Map(JSON.parse(row?.history || '[]').map(entry => [entry.id, entry]));
    const added = new Set();
    for (const change of changes) {
      if (change?.type === 'profile') {
        if (!change.migrate || !profile.name) Object.assign(profile, await cleanProfile(change, req));
      } else if (change?.type === 'share' && typeof change.shared === 'boolean' && profile.name) {
        shared = change.shared;
      } else {
        const { type, id, stampId, visitedAt } = change || {};
        if (typeof id !== 'string' || !/^[\w.-]{1,100}$/.test(id)) return req.reject(400, 'Ungültiger Besuch.');
        if (type === 'delete') { history.delete(id); continue; }
        if (visitedAt != null && (typeof visitedAt !== 'string' || !Number.isFinite(Date.parse(visitedAt)) ||
            Date.parse(visitedAt) > Date.now() + 300000)) return req.reject(400, 'Ungültiges Datum.');
        if (type === 'add' && typeof stampId === 'string' && /^[a-f0-9-]{36}$/i.test(stampId)) {
          if (!history.has(id)) {
            added.add(stampId);
            history.set(id, { id, stampId, visitedAt: visitedAt ?? undefined });
          }
        } else if (type === 'edit' && visitedAt) {
          if (history.has(id)) history.get(id).visitedAt = visitedAt;
        } else return req.reject(400, 'Ungültige Änderung.');
      }
    }
    if (added.size) {
      const stamps = await tx.run(SELECT.from(Stampboxes).columns('ID').where({ ID: { in: [...added] } }));
      if (stamps.length !== added.size) return req.reject(400, 'Unbekannte Stempelstelle.');
    }
    const entries = [...history.values()];
    if (changes.length) await tx.run(UPSERT.into(DogPasses).entries({
      userId, ...profile, shared, history: JSON.stringify(entries),
    }));
    return JSON.stringify({ ...profile, shared, history: entries });
  });

  service.on('readSharedDog', async req => {
    const userId = req.data.userId;
    const tx = cds.tx(req);
    if (!userId || !(await visibleUserIds(req, [userId])).length ||
        !await tx.run(SELECT.one.from(Friendships).columns('ID').where({
          fromUser_ID: userId, toUser_ID: req.user.id, status: 'accepted',
        }))) return 'null';
    const row = await tx.run(SELECT.one.from(DogPasses).where({ userId, shared: true }));
    if (!row?.name) return 'null';
    const ids = [...new Set(JSON.parse(row.history).map(entry => entry.stampId))];
    const stamps = ids.length ? await tx.run(SELECT.from(Stampboxes)
      .columns('ID', 'number', 'stampType', 'catalogKey').where({ ID: { in: ids } })) : [];
    const count = new Set(regularStampKeys(stamps).values()).size;
    return JSON.stringify({ name: row.name, picture: row.picture, frame: row.frame, count });
  });
};

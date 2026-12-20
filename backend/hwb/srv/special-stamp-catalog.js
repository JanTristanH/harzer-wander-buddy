const cds = require('@sap/cds');
const catalogue = require('../catalogue/special-stamps.json');
const { resolveSpecialStamp } = require('./special-stamp-identity');

function catalogRows() {
  return catalogue.stamps.map((stamp) => ({
    ...Object.fromEntries(['ID', 'catalogKey', 'number', 'name', 'description',
      'sourceUrl', 'sourceCheckedAt', 'locationStatus', 'availability', 'identityStatus',
      'latitude', 'longitude', 'heroImageUrl', 'imageCaption'].map((key) => [key, stamp[key]])),
    stampType: 'special',
    themeKeys: JSON.stringify(stamp.themeKeys),
    orderBy: `S-${(stamp.number === 'S' ? stamp.name : stamp.number).slice(0, 38)}`,
    validFrom: '1970-01-01T00:00:00.000Z',
    validTo: '9999-12-31T23:59:59.000Z',
  }));
}

function planInitialization(existing) {
  const missing = [], conflicts = [], resolvedIds = new Map();
  let present = 0;
  for (const row of catalogRows()) {
    try {
      const match = resolveSpecialStamp(row, existing);
      if (match) { present++; resolvedIds.set(row.catalogKey, match.ID); }
      else missing.push(row);
    } catch (error) {
      conflicts.push({ catalogKey: row.catalogKey, name: row.name, reason: error.message });
    }
  }
  return { missing, conflicts, existing: present, resolvedIds };
}

// Catalogue entries without a verified map position, with the app ID when the entry is in the DB.
// Describes the versioned catalogue, not current DB coordinates: admin-maintained positions are not reflected.
function unlocatedStamps(plan, written) {
  const missingKeys = new Set(plan.missing.map(row => row.catalogKey));
  return catalogue.stamps.filter(stamp => stamp.locationStatus !== 'verified').map(stamp => ({
    catalogKey: stamp.catalogKey,
    number: stamp.number,
    name: stamp.name,
    locationStatus: stamp.locationStatus,
    availability: stamp.availability,
    sourceUrl: stamp.sourceUrl,
    stampId: plan.resolvedIds.get(stamp.catalogKey) ??
      (written && missingKeys.has(stamp.catalogKey) ? stamp.ID : null),
  }));
}

function register(service) {
  service.on('initializeSpecialStamps', async (req) => {
    const { Stampboxes, NoticeSyncState } = cds.entities('hwb.db');
    const preview = req.data.preview !== false;
    if (!preview) {
      const lock = await SELECT.one.from(NoticeSyncState)
        .where({ ID: 'special-catalog' }).forUpdate();
      if (!lock) return req.reject(503, 'Bitte zuerst die Datenbankmigration ausführen.');
    }
    const existing = await SELECT.from(Stampboxes).columns('ID', 'number', 'name', 'catalogKey', 'stampType');
    const plan = planInitialization(existing);
    if (!preview && plan.missing.length) await INSERT.into(Stampboxes).entries(plan.missing);
    return JSON.stringify({
      preview,
      checkedAt: catalogue.checkedAt,
      total: catalogue.stamps.length,
      existing: plan.existing,
      created: preview ? 0 : plan.missing.length,
      pending: preview ? plan.missing.length : 0,
      conflicts: plan.conflicts,
      withoutCoordinates: catalogue.stamps.filter((stamp) => stamp.locationStatus !== 'verified').length,
      unlocated: unlocatedStamps(plan, !preview),
    });
  });
}

module.exports = { catalogue, catalogRows, planInitialization, unlocatedStamps, register };

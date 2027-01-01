const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { prepareLocalDatabase } = require('../util/prepareLocalDatabase');

test('local setup normalizes walking times once and preserves incomplete tours and existing visits', async t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hwb-local-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'seed.db');
  const target = path.join(dir, 'local.db');
  const seed = new DatabaseSync(source);
  seed.exec(`
    CREATE TABLE hwb_db_Stampings (ID TEXT PRIMARY KEY);
    CREATE TABLE hwb_db_TravelTimes (ID TEXT PRIMARY KEY, travelMode TEXT, distanceMeters INTEGER, durationSeconds INTEGER);
    CREATE TABLE hwb_db_Tours (ID TEXT PRIMARY KEY, idListTravelTimes TEXT, duration INTEGER, modifiedAt TEXT);
    CREATE TABLE hwb_db_Tour2TravelTime (tour_ID TEXT, travelTime_ID TEXT);
    INSERT INTO hwb_db_TravelTimes VALUES
      ('a', 'walk', 5, 3), ('b', 'walk', 75, 4), ('c', 'walk', 163845, 0), ('d', 'drive', 100, 19);
    INSERT INTO hwb_db_Tours VALUES
      ('complete', 'a;b;;c;d;', 5, 'original'),
      ('broken', 'a;b', 17, 'original'),
      ('dangling', 'a;missing', 18, 'original');
    INSERT INTO hwb_db_Tour2TravelTime VALUES
      ('complete', 'a'), ('complete', 'b'), ('complete', 'c'), ('complete', 'd'),
      ('broken', 'a'), ('dangling', 'a'), ('dangling', 'missing');
  `);
  seed.close();
  await prepareLocalDatabase(source, target);
  const local = new DatabaseSync(target);
  t.after(() => local.close());
  assert.equal(local.prepare("SELECT source FROM hwb_db_TravelTimes WHERE ID = 'a'").get().source, null);
  const durations = local.prepare('SELECT durationSeconds FROM hwb_db_TravelTimes ORDER BY ID');
  const expected = [5, 75, 163845].map(meters => Math.max(60, Math.round(meters * 0.9))).concat(19);
  assert.deepEqual(durations.all().map(row => row.durationSeconds), expected);
  assert.deepEqual(local.prepare('SELECT duration, modifiedAt FROM hwb_db_Tours ORDER BY ID').all()
    .map(row => [row.duration, row.modifiedAt]), [[17, 'original'], [expected.reduce((a, b) => a + b), 'original'], [18, 'original']]);

  local.exec(`
    INSERT INTO hwb_db_Stampings VALUES ('visit');
    CREATE TRIGGER unchanged_times BEFORE UPDATE ON hwb_db_TravelTimes BEGIN SELECT RAISE(FAIL, 'unexpected rewrite'); END;
    CREATE TRIGGER unchanged_tours BEFORE UPDATE ON hwb_db_Tours BEGIN SELECT RAISE(FAIL, 'unexpected rewrite'); END;
  `);
  await prepareLocalDatabase(source, target);
  assert.equal(local.prepare('SELECT ID FROM hwb_db_Stampings').get().ID, 'visit');
  assert.deepEqual(local.prepare('SELECT ID, decidedAt FROM hwb_db_ModerationDecisions').all(), []);
  assert.deepEqual(local.prepare('SELECT createdBy, used FROM hwb_db_TourAutomationUsage').all(), []);
  assert.deepEqual(local.prepare('SELECT createdBy, validUntil FROM hwb_db_PremiumAccess').all(), []);
});

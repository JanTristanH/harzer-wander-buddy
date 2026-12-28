const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { prepareLocalDatabase } = require('../util/prepareLocalDatabase');

test('local database setup adds moderation decisions without replacing existing visits', async t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hwb-local-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'seed.db');
  const target = path.join(dir, 'local.db');
  const seed = new DatabaseSync(source);
  seed.exec('CREATE TABLE hwb_db_Stampings (ID TEXT PRIMARY KEY)');
  seed.close();
  await prepareLocalDatabase(source, target);
  const local = new DatabaseSync(target);
  t.after(() => local.close());
  local.exec("INSERT INTO hwb_db_Stampings VALUES ('visit')");
  await prepareLocalDatabase(source, target);
  assert.equal(local.prepare('SELECT ID FROM hwb_db_Stampings').get().ID, 'visit');
  assert.deepEqual(local.prepare('SELECT ID, decidedAt FROM hwb_db_ModerationDecisions').all(), []);
});

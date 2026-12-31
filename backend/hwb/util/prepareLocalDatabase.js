const fs = require('node:fs');
const path = require('node:path');
const cds = require('@sap/cds');
const { DatabaseSync } = require('node:sqlite');
const { walkingTimesSql, tourTimesSql } = require('./normalizeWalkingTimes');

async function prepareLocalDatabase(source, target) {
  // Seed once, then keep local visits and profile edits.
  try {
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    console.log('Created local development database: db.local.db');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }

  // The bundled seed predates moderation decisions. Both exports and retention read this table.
  const model = await cds.load(path.join(__dirname, '..', 'db'));
  const create = cds.compile.to.sql(model, { dialect: 'sqlite' })
    .find(sql => sql.startsWith('CREATE TABLE hwb_db_ModerationDecisions ('));
  if (!create) throw new Error('ModerationDecisions missing from local schema');
  const db = new DatabaseSync(target);
  try {
    db.exec(`BEGIN;
      ${create.replace(/^CREATE TABLE /, 'CREATE TABLE IF NOT EXISTS ').replace(/;$/, '')};
      ${walkingTimesSql};
      ${tourTimesSql};
      COMMIT;`);
  } finally {
    db.close();
  }
}

if (require.main === module) {
  prepareLocalDatabase(path.join(__dirname, '..', 'db.sqlite'), path.join(__dirname, '..', 'db.local.db'))
    .catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = { prepareLocalDatabase };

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

  // The bundled seed predates these tables. Exports, account deletion and retention read them.
  const model = await cds.load(['db', 'srv'].map(folder => path.join(__dirname, '..', folder)));
  const statements = cds.compile.to.sql(model, { dialect: 'sqlite' });
  const createTables = ['ModerationDecisions', 'TourAutomationUsage', 'PremiumAccess'].map(name => {
    const create = statements.find(sql => sql.startsWith(`CREATE TABLE hwb_db_${name} (`));
    if (!create) throw new Error(`${name} missing from local schema`);
    return `${create.replace(/^CREATE TABLE /, 'CREATE TABLE IF NOT EXISTS ').replace(/;$/, '')};`;
  }).join('\n');
  const db = new DatabaseSync(target);
  try {
    // The seed also predates TravelTimes.source, which the views on that table have to pass on.
    const views = statements.filter(sql => /^CREATE VIEW \S*TravelTimes /.test(sql));
    const hasSource = db.prepare("SELECT 1 FROM pragma_table_info('hwb_db_TravelTimes') WHERE name = 'source'").get();
    const addSource = hasSource ? '' : [
      'ALTER TABLE hwb_db_TravelTimes ADD COLUMN source NVARCHAR(10);',
      ...views.map(sql => `DROP VIEW IF EXISTS ${sql.split(' ')[2]}; ${sql.replace(/;$/, '')};`),
    ].join('\n');
    db.exec(`BEGIN;
      ${addSource}
      ${createTables}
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

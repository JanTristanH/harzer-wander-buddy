const assert = require('node:assert/strict');
const { test } = require('node:test');
const ProductionDatabaseService = require('../srv/production-db');

// Never load the production profile here: a developer's .cdsrc-private.json may name a
// real database. init() only prepares the service and does not open a connection.
const init = async credentials => new ProductionDatabaseService('db', null, { kind: 'postgres', credentials }).init();

test('production uses the database service that checks its credentials', () => {
  assert.equal(require('../package.json').cds.requires.db['[production]'].impl, 'srv/production-db.js');
});

test('missing, empty or numeric credentials stop before a default database is used', async () => {
  await assert.rejects(init({ port: 5432, database: 'postgres', user: 'demo', password: NaN }), error => {
    assert.equal(error.code, 'DB_CONFIG_MISSING');
    assert.match(error.message, /_HOST, CDS_REQUIRES_DB_CREDENTIALS_PASSWORD\./);
    assert.doesNotMatch(error.message, /_USER|demo/);
    return true;
  });
  await assert.rejects(init(undefined), { code: 'DB_CONFIG_MISSING' });
  await init({ host: '127.0.0.1', port: 1, user: 'demo', password: 'example', database: 'postgres' });
});

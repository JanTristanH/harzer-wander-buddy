const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const cds = require('@sap/cds/lib');
cds.env.requires.auth = { kind: 'mocked', users: { admin: { password: 'pass', roles: ['admin'] } } };
const server = cds.test('serve', 'all', '--in-memory');

function observeQueries(t, observe) {
  const run = cds.db.run;
  t.mock.method(cds.db, 'run', function (query, ...args) {
    observe(query);
    return run.call(this, query, ...args);
  });
}

test('concurrent profile syncs share one read and skip unchanged writes', async t => {
  await server;
  const { syncExternalUserIfNeeded, clearExternalUserCaches, upsertExternalUser } = require('../srv/auth-utils');
  const claims = { sub: randomUUID(), email: 'sync@example.org' };
  assert.equal(await upsertExternalUser(claims), true);
  let reads = 0;
  let writes = 0;
  observeQueries(t, query => {
    if (query?.SELECT?.from.ref?.[0] === 'hwb.db.ExternalUsers') reads++;
    if (query?.UPDATE?.entity.ref?.[0] === 'hwb.db.ExternalUsers') writes++;
  });
  await Promise.all([syncExternalUserIfNeeded(claims), syncExternalUserIfNeeded(claims)]);
  assert.equal(reads, 1);
  assert.equal(writes, 0);
  clearExternalUserCaches(claims.sub);
  await syncExternalUserIfNeeded({ ...claims, email: 'changed@example.org' });
  assert.equal(writes, 1);
});

test('missing routes use one narrow read per run and respect direction', async t => {
  await server;
  const stamp = randomUUID();
  const parking = randomUUID();
  await INSERT.into('hwb.db.Stampboxes').entries({ ID: stamp, number: '1', latitude: 51, longitude: 10 });
  await INSERT.into('hwb.db.ParkingSpots').entries({ ID: parking, latitude: 51.01, longitude: 10 });
  const projections = [];
  observeQueries(t, query => {
    if (query?.SELECT?.from.ref?.[0] !== 'hwb.db.TravelTimes') return;
    projections.push(query.SELECT.columns.map(c => c.ref[0]));
  });
  async function missing() {
    const response = await fetch(server.url + '/odata/v4/api/getMissingTravelTimesCount(n=1)', {
      headers: { Authorization: 'Basic ' + Buffer.from('admin:pass').toString('base64') },
    });
    assert.equal(response.status, 200);
    return (await response.json()).value;
  }
  assert.equal(await missing(), 2);
  await INSERT.into('hwb.db.TravelTimes').entries({ ID: randomUUID(), fromPoi: stamp, toPoi: parking });
  assert.equal(await missing(), 1);
  assert.deepEqual(projections, [['fromPoi', 'toPoi'], ['fromPoi', 'toPoi']]);
});

const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const cds = require('@sap/cds/lib');

// Google is always mocked: only the number of paid requests matters here.
let googleRequests = 0;
process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key';
require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = { default: async url => {
  googleRequests += 1;
  return { ok: true, json: async () => url.startsWith('https://routes.googleapis.com/')
    ? { routes: [{ duration: '600s', distanceMeters: 800, polyline: { geoJsonLinestring: { coordinates: [[10.5, 51.8], [10.51, 51.81]] } } }] }
    : { status: 'OK', results: [{ elevation: 500 }, { elevation: 520 }] } };
} };

const roles = ['authenticated-user'];
cds.env.requires.auth = { kind: 'mocked', users: {
  alice: { password: 'pass', roles }, bob: { password: 'pass', roles }, admin: { password: 'pass', roles: [...roles, 'admin'] },
} };
const server = cds.test('serve', 'all', '--in-memory');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tour = uuid(900);

async function call(path, { user = 'alice', data } = {}) {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, {
    method: data ? 'POST' : 'GET',
    headers: { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`, 'content-type': 'application/json' },
    body: data && JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}
const saveTour = pois => call('updateTourByPOIList', { data: { TourID: tour, POIList: pois.map(uuid).join(';') } });

before(async () => {
  await server;
  await INSERT.into('hwb.db.Stampboxes').entries(Array.from({ length: 70 }, (_, i) => ({
    ID: uuid(i + 1), number: String(i + 1), name: `Stempel ${i + 1}`, latitude: 51.8, longitude: 10.5 + i / 100 })));
  await INSERT.into('hwb.db.Tours').entries({ ID: tour, name: 'Tour', createdBy: 'alice' });
});
beforeEach(() => { googleRequests = 0; });

test('tours that cannot be saved are rejected before any paid request', async () => {
  for (const pois of [
    Array.from({ length: 65 }, (_, i) => i + 1), // 64 segments
    [1, 2, 999], // unknown place
    [1, 2, 1, 2], // the same segment twice
  ]) {
    assert.equal((await saveTour(pois)).status, 400, String(pois));
    assert.equal(googleRequests, 0, String(pois));
  }
  const inherited = await call('updateTourByPOIList', { data: { TourID: tour, POIList: 'toString;valueOf' } });
  assert.equal(inherited.status, 400);
  assert.equal(googleRequests, 0);
  // A way there and back uses two different segments.
  assert.equal((await saveTour([1, 2, 1])).status, 200);
  assert.equal(googleRequests, 4);
});

test('one account cannot use up the shared budget; others and admins keep working', async t => {
  process.env.GOOGLE_MAPS_DAILY_LIMIT_PER_USER = '1';
  t.after(() => { delete process.env.GOOGLE_MAPS_DAILY_LIMIT_PER_USER; });
  const route = user => call('getRouteToStampFromPosition', { user, data: { stampId: uuid(3), latitude: 51.7, longitude: 10.4 } });
  assert.equal((await route('bob')).body.isStraightLine, false);
  googleRequests = 0;
  const limited = await route('bob');
  assert.equal(limited.status, 200);
  assert.equal(limited.body.isStraightLine, true);
  assert.equal(googleRequests, 0);
  for (let i = 0; i < 2; i += 1) assert.equal((await route('admin')).body.isStraightLine, false);
});

test('maintenance and internal views are closed to normal accounts', async () => {
  for (const path of ['backfillMissingVisitedAt()', 'tree?$top=1', 'treeFilter?$top=1', 'NeighborsCalculationRequestParking?$top=1']) {
    assert.equal((await call(path)).status, 403, path);
  }
  assert.equal((await call('backfillMissingVisitedAt()', { user: 'admin' })).status, 200);
});

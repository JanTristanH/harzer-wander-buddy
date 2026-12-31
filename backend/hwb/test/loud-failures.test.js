const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const { fakeBRouter } = require('./fixtures/brouter-server');
const cds = require('@sap/cds/lib');

// Google is always mocked: these tests must never cause real requests.
let respond, googleRequests;
require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = { default: async () => {
  googleRequests += 1;
  const { status = 200, body } = respond();
  return { ok: status < 400, status, json: async () => body };
} };
const roles = ['authenticated-user'];
cds.env.requires.auth = { kind: 'mocked', users: {
  alice: { password: 'pass', roles }, admin: { password: 'pass', roles: [...roles, 'admin'] },
} };
const server = cds.test('serve', 'all', '--in-memory');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function call(path, { user = 'alice', data } = {}) {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, {
    method: data ? 'POST' : 'GET',
    headers: { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`, 'content-type': 'application/json' },
    body: data && JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}
const search = query => call('searchPlacesByName', { data: { query } });
const saveTour = () => call('updateTourByPOIList', { data: { TourID: uuid(900), POIList: [1, 2, 3].map(uuid).join(';') } });
const invalidKey = () => ({ status: 400, body: { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } } });
const outage = () => ({ status: 500, body: {} });

before(async () => {
  await server;
  await INSERT.into('hwb.db.Stampboxes').entries(Array.from({ length: 6 }, (_, i) => ({
    ID: uuid(i + 1), number: String(i + 1), name: `Stempel ${i + 1}`, latitude: 51.8, longitude: 10.5 + i / 100 })));
  await INSERT.into('hwb.db.ParkingSpots').entries([20, 21].map(n => ({ ID: uuid(n), name: `P${n}`, latitude: '51.8', longitude: '10.6' })));
  await INSERT.into('hwb.db.TravelTimes').entries([[100, 20, 1], [101, 1, 20], [102, 21, 1]].map(([id, from, to]) => ({
    ID: uuid(id), fromPoi: uuid(from), toPoi: uuid(to), travelMode: 'walk', durationSeconds: 60, distanceMeters: 50, positionString: '10.5;51.8;0;10.6;51.9;0' })));
  await INSERT.into('hwb.db.Tours').entries({ ID: uuid(900), name: 'Tour', createdBy: 'alice' });
  await INSERT.into('hwb.db.Tour2TravelTime').entries([
    { tour_ID: uuid(900), travelTime_ID: uuid(100), rank: 512 },
    { tour_ID: uuid(999), travelTime_ID: uuid(102), rank: 512 }, // left over from a deleted tour
  ]);
});
beforeEach(() => { googleRequests = 0; process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key'; });

test('a failed place search is an error and is not remembered as "no result"', async () => {
  delete process.env.GOOLGE_MAPS_API_KEY;
  const missing = await search('Brocken');
  assert.equal(missing.status, 503);
  assert.match(missing.body.error.message, /nicht richtig eingerichtet/);
  assert.equal(googleRequests, 0);
  process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key';
  respond = invalidKey;
  assert.equal((await search('Brocken')).status, 503);
  respond = outage;
  assert.equal((await search('Brocken')).status, 502);
  respond = () => ({ body: { places: [
    { id: 'in', displayName: { text: 'Brocken' }, location: { latitude: 51.8, longitude: 10.6 } },
    { id: 'out', displayName: { text: 'Brocken' }, location: { latitude: 48, longitude: 11 } },
  ] } });
  for (let i = 0; i < 2; i += 1) { // the second answer comes from the cache
    const found = await search('Brocken');
    assert.deepEqual(found.body.value.map(place => place.placeId), ['in']);
  }
  assert.equal(googleRequests, 3);
});

test('saving a tour tells a Google failure from a route that does not exist', async () => {
  respond = invalidKey;
  assert.equal((await saveTour()).status, 503);
  assert.equal(googleRequests, 1);
  respond = outage;
  assert.equal((await saveTour()).status, 502);
  respond = () => ({ body: {} });
  googleRequests = 0;
  assert.equal((await saveTour()).status, 422);
  assert.equal(googleRequests, 1);
});

test('the admin calculation stops early instead of using up the monthly budget', async t => {
  const run = () => call('calculateTravelTimesNNearestNeighbors(n=3)', { user: 'admin' });
  delete process.env.GOOLGE_MAPS_API_KEY;
  const log = t.mock.method(console, 'error', () => {});
  assert.equal((await run()).status, 503);
  assert.equal(log.mock.calls.filter(({ arguments: [text] }) => String(text).startsWith('[google-maps]')).length, 1);
  log.mock.restore();
  process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key';
  respond = invalidKey;
  assert.equal((await run()).status, 503);
  assert.equal(googleRequests, 1);
  googleRequests = 0;
  respond = outage;
  assert.equal((await run()).status, 502);
  assert.equal(googleRequests, 3);
  // A failing BRouter is not asked for every remaining route either.
  await t.test('with BRouter', async brouter => {
    const requests = await fakeBRouter(brouter, (_, response) => response.destroy());
    assert.equal((await run()).status, 502);
    assert.equal(requests.length, 3);
  });
  // Every paid route is stored under its real destination, so a second run has nothing left to pay for.
  const route = { duration: '60s', distanceMeters: 50, polyline: { geoJsonLinestring: { coordinates: [[10.5, 51.8], [10.6, 51.8]] } } };
  respond = () => ({ body: { status: 'OK', results: [{ elevation: 500 }], routes: [route] } });
  assert.ok((await run()).body.value > 0);
  googleRequests = 0;
  assert.equal((await run()).body.value, 0);
  assert.equal(googleRequests, 0);
});

test('a tour with missing segments is reported, and used routes cannot be deleted', async t => {
  await INSERT.into('hwb.db.Tours').entries({ ID: uuid(901), name: 'Lücke', createdBy: 'alice' });
  await INSERT.into('hwb.db.Tour2TravelTime').entries([
    { tour_ID: uuid(901), travelTime_ID: uuid(555), rank: 512 }, { tour_ID: uuid(901), travelTime_ID: uuid(101), rank: 1024 }]);
  const log = t.mock.method(console, 'error', () => {});
  const { body } = await call('Tours?$select=ID,name,stampCount');
  // The stamp between the missing leg and the next one still counts.
  assert.equal(body.value.find(tour => tour.ID === uuid(901)).stampCount, 1);
  assert.ok(log.mock.calls.some(({ arguments: [text] }) => text === `Tours with missing route segments: ${uuid(901)}`));
  log.mock.restore();
  const load = ids => call(`getTourByIdListTravelTimes(idListTravelTimes='${ids.map(uuid).join(';')}')`);
  assert.equal((await load([100, 101])).status, 200);
  assert.equal((await load([100, 555])).status, 404);
  assert.equal((await load([555])).status, 404);
  const remove = id => call('DeleteSpotWithRoutes', { user: 'admin', data: { SpotId: uuid(id) } });
  assert.equal((await remove(20)).status, 409);
  assert.equal((await SELECT.from('hwb.db.TravelTimes').where({ ID: uuid(100) })).length, 1);
  assert.equal((await remove(21)).status, 200);
});

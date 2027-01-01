const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const { randomUUID } = require('node:crypto');
const cds = require('@sap/cds/lib');
const { fakeBRouter, sendRoute } = require('./fixtures/brouter-server');

// Google is always mocked: these tests must never cause real requests.
const googleUrls = [];
require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = { default: async url => {
  googleUrls.push(String(url));
  return { ok: true, status: 200, json: async () => ({ status: 'OK', results: [{ elevation: 500 }], routes: [{ duration: '60s',
    distanceMeters: 900, polyline: { geoJsonLinestring: { coordinates: [[10.60321, 51.80123], [10.6, 51.81]] } } }] }) };
} };

const user = { password: 'pass', roles: ['authenticated-user'] };
cds.env.requires.auth = { kind: 'mocked', users: {
  alice: user, bob: user, admin: { password: 'pass', roles: ['admin', 'authenticated-user'] } } };
const server = cds.test('serve', 'all', '--in-memory');
const stamp = { ID: randomUUID(), number: '1', name: 'First', latitude: '51.81', longitude: '10.6' };
const parking = { ID: randomUUID(), name: 'Last', latitude: '51.82', longitude: '10.6' };
const start = { latitudeStart: 51.80123, longitudeStart: 10.60321 };
const between = { ID: randomUUID(), fromPoi: stamp.ID, toPoi: parking.ID, travelMode: 'walk',
  positionString: '10.6;51.81;0;10.6;51.82;0', distanceMeters: 1000, durationSeconds: 900, elevationGain: 30, elevationLoss: 10 };
let tourId;

async function api(path, { as = 'alice', method = 'GET', body } = {}) {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, { method, body: body && JSON.stringify(body),
    headers: { authorization: `Basic ${Buffer.from(`${as}:pass`).toString('base64')}`, 'content-type': 'application/json' } });
  const text = await response.text();
  return { status: response.status, text, body: text ? JSON.parse(text) : null };
}
const save = (stops, data, options) => api('updateTourByPOIList', { method: 'POST',
  body: { TourID: tourId, POIList: stops.map(stop => stop.ID).join(';'), ...data }, ...options });
const readTour = async as => (await api(`Tours(${tourId})`, { as })).body;
const readStarts = async as => (await api(`TourStarts?$filter=tour_ID eq ${tourId}`, { as })).body.value;
const storedStarts = () => cds.ql.SELECT.from('hwb.db.TourStarts').where({ tour_ID: tourId });

/** Ways exactly between the requested places, with 20 m of climb. */
async function directWays(t) {
  const requests = await fakeBRouter(t, (count, response) => {
    const [from, to] = requests[count - 1].params.lonlats.split('|').map(point => point.split(',').map(Number));
    sendRoute(response, [[...from, 500], [...to, 520]], 1000);
  });
  return requests;
}

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries(['alice', 'bob', 'admin'].map(ID => ({ ID, name: ID })));
  await INSERT.into('hwb.db.Stampboxes').entries(stamp);
  await INSERT.into('hwb.db.ParkingSpots').entries(parking);
  await INSERT.into('hwb.db.TravelTimes').entries(between);
});
beforeEach(async () => {
  tourId = randomUUID();
  await INSERT.into('hwb.db.Tours').entries({ ID: tourId, name: 'Start', createdBy: 'alice' });
});

test('the start counts for its owner, while everybody else sees the tour from its first stop on', async t => {
  const requests = await directWays(t);
  const saved = await save([stamp, parking], { ...start, returnToStart: true });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.distance, 3000);
  assert.equal(saved.body.duration, 2700);
  assert.equal(Number(saved.body.totalElevationGain), 70);
  assert.deepEqual(saved.body.path.map(({ travelTime }) => [travelTime.fromPoi, travelTime.toPoi]),
    [[tourId, stamp.ID], [stamp.ID, parking.ID], [parking.ID, tourId]]);
  assert.deepEqual(saved.body.path.map(({ rank }) => rank), [0, 512, 32767]);
  assert.match(saved.body.path[0].travelTime.positionString, /^10\.60321;51\.80123;0;/);

  const own = await readTour('alice');
  assert.deepEqual([own.distance, own.duration, Number(own.totalElevationGain)], [3000, 2700, 70]);
  const [stored] = await readStarts('alice');
  assert.deepEqual([stored.latitude, stored.longitude], [start.latitudeStart, start.longitudeStart]);
  assert.equal(JSON.parse(stored.legs).length, 2);

  for (const other of ['bob', 'admin']) {
    const shared = await readTour(other);
    assert.deepEqual([shared.distance, shared.duration, Number(shared.totalElevationGain)], [1000, 900, 30], other);
    assert.deepEqual(await readStarts(other), [], other);
    assert.equal((await api(`TourStarts(${tourId})`, { as: other })).status, 404);
  }
  const shared = await Promise.all([`Tours(${tourId})?$expand=path($expand=travelTime)`, 'TravelTimes?$top=1000',
    `Tour2TravelTime?$filter=tour_ID eq ${tourId}`].map(path => api(path, { as: 'bob' })));
  const everything = shared.map(({ status, text }) => { assert.equal(status, 200, text); return text; }).join()
    + JSON.stringify(await cds.ql.SELECT.from('hwb.db.Tours')) + JSON.stringify(await cds.ql.SELECT.from('hwb.db.TravelTimes'));
  assert.doesNotMatch(everything, /51\.801|10\.603/);

  // Unchanged walks are not calculated again.
  assert.equal(requests.length, 2);
  assert.equal((await save([stamp, parking], { ...start, returnToStart: false })).body.distance, 2000);
  assert.equal(requests.length, 2);
});

test('one stop is enough for a round trip from the start; without the start it is not', async t => {
  await directWays(t);
  const saved = await save([stamp], { ...start, returnToStart: true });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.path.length, 2);
  assert.equal(saved.body.stampCount, 1);
  const own = await readTour('alice');
  assert.deepEqual([own.distance, own.stampCount, own.newStampCountForUser], [2000, 1, 1]);
  const shared = await readTour('bob');
  assert.deepEqual([Number(shared.distance), shared.stampCount], [0, 1]);
  const single = await api(`TourSingleStops?$filter=tour_ID eq ${tourId}`, { as: 'bob' });
  assert.deepEqual(single.body.value, [{ tour_ID: tourId, onlyStop: stamp.ID }]);
  assert.equal((await save([stamp])).status, 400);
  assert.equal((await storedStarts()).length, 1, 'a refused change keeps the start');
});

test('a parking spot that is the only stop cannot be deleted', async t => {
  await directWays(t);
  const spot = { ID: randomUUID(), name: 'Only', latitude: '51.815', longitude: '10.6' };
  await INSERT.into('hwb.db.ParkingSpots').entries(spot);
  assert.equal((await save([spot], start)).status, 200);
  const remove = () => api('DeleteSpotWithRoutes', { method: 'POST', as: 'admin', body: { SpotId: spot.ID } });
  assert.equal((await remove()).status, 409);
  assert.equal((await save([stamp, parking])).status, 200);
  assert.equal((await remove()).status, 200);
});

test('without an own route server the start reaches no web address', async t => {
  const previous = { BROUTER_URL: process.env.BROUTER_URL, GOOLGE_MAPS_API_KEY: process.env.GOOLGE_MAPS_API_KEY };
  t.after(() => { for (const [name, value] of Object.entries(previous)) value === undefined ? delete process.env[name] : process.env[name] = value; });
  delete process.env.BROUTER_URL;
  process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key';
  const saved = await save([stamp, parking], start);
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.path[0].travelTime.elevationGain, null);
  assert.deepEqual(googleUrls, ['https://routes.googleapis.com/directions/v2:computeRoutes']);
});

test('saving without a start and deleting the tour remove the stored start', async t => {
  await directWays(t);
  await save([stamp, parking], start);
  assert.equal((await storedStarts()).length, 1);
  assert.equal((await save([stamp, parking])).status, 200);
  assert.deepEqual(await storedStarts(), []);
  assert.equal((await readTour('alice')).distance, 1000);
  await save([stamp, parking], start);
  assert.equal((await api(`Tours(${tourId})`, { method: 'DELETE', as: 'bob' })).status >= 400, true);
  assert.equal((await storedStarts()).length, 1);
  assert.equal((await api(`Tours(${tourId})`, { method: 'DELETE' })).status, 204);
  assert.deepEqual(await storedStarts(), []);
});

test('an unreachable start is refused with a clear message, keeps the tour and stays out of the logs', async t => {
  const logged = [];
  for (const level of ['log', 'info', 'warn', 'error']) {
    t.mock.method(console, level, (...args) => logged.push(require('node:util').inspect(args, { depth: 9 })));
  }
  let respond = (_, response) => { response.statusCode = 400; response.end('from-position not mapped in existing datafile'); };
  const requests = await fakeBRouter(t, (...args) => respond(...args));
  const refused = await save([stamp, parking], start);
  assert.equal(refused.status, 422, refused.text);
  assert.match(refused.body.error.message, /Stecknadel führt kein Wanderweg/);
  // The nearest way is too far from the start.
  respond = (_, response) => sendRoute(response, [[10.61, 51.801, 500], [10.6, 51.81, 520]]);
  const apart = await save([stamp, parking], start);
  assert.equal(apart.status, 422);
  // Far away, no route is requested at all.
  const far = await save([stamp, parking], { latitudeStart: 48.13712, longitudeStart: 11.57543 });
  assert.equal(far.status, 422);
  assert.equal(requests.length, 2);
  // No answer is not the same as no way.
  respond = (_, response) => { response.statusCode = 500; response.end(); };
  const down = await save([stamp, parking], start);
  assert.equal(down.status, 503, down.text);
  const invalid = await save([stamp, parking], { latitudeStart: 91.80123, longitudeStart: 10.60321 });
  assert.equal(invalid.status, 400);
  const half = await save([stamp, parking], { latitudeStart: 51.80123 });
  assert.equal(half.status, 400);
  const text = await save([stamp, parking], { latitudeStart: 'x51.80123', longitudeStart: 10.60321 });
  assert.equal(text.status, 400);
  assert.deepEqual(await storedStarts(), []);
  for (const response of [refused, apart, far, down, invalid, half]) assert.doesNotMatch(response.text, /\d\.\d{3}/);
  assert.doesNotMatch(logged.join('\n'), /1\.801|0\.603|48\.13|11\.57/);
});

test('a start beside the way is connected to it', async t => {
  await fakeBRouter(t, (_, response) => sendRoute(response, [[10.60321, 51.80213, 500], [10.6, 51.81, 520]], 1000));
  const saved = await save([stamp, parking], start);
  assert.equal(saved.status, 200, saved.text);
  const { distanceMeters, positionString } = saved.body.path[0].travelTime;
  assert.ok(distanceMeters > 1090 && distanceMeters < 1110, String(distanceMeters));
  assert.match(positionString, /^10\.60321;51\.80123;0;10\.60321;51\.80213;0;/);
});

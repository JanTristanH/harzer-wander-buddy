const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const cds = require('@sap/cds/lib');
const { fakeBRouter, sendRoute } = require('./fixtures/brouter-server');

// Google is always mocked: these tests must never cause real requests.
const google = { requests: [], respond: null };
process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key';
require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = { default: async (url, options) => {
  assert.equal(url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
  const body = JSON.parse(options.body);
  google.requests.push({ body, options });
  const answer = google.respond(body);
  return { ok: !answer.error, status: answer.error?.code ?? 200, json: async () => answer };
} };

cds.env.requires.auth = {
  kind: 'mocked',
  users: { alice: { password: 'pass', roles: ['authenticated-user'] } },
};
const server = cds.test('serve', 'all', '--in-memory');
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [p, q, r, a, c] = [1, 2, 3, 4, 5].map(uuid);
const headers = {
  authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
  accept: 'application/json',
  'content-type': 'application/json',
};
const directRoute = {
  duration: '420s',
  distanceMeters: 5000,
  polyline: { geoJsonLinestring: { coordinates: [[10.6, 51.8], [10.65, 51.83], [10.7, 51.85]] } },
};

async function plan(overrides = {}) {
  const values = {
    maxDepth: 8, maxDuration: 3600, maxDistance: 10000, minStampCount: 1, allowDriveInRoute: true,
    latitudeStart: '51.8', longitudeStart: '10.6', groupMode: 'missing_any', groupFilterStampings: '',
    ...overrides,
  };
  const response = await fetch(`${server.url}/odata/v4/api/searchHikingRoutes`, {
    method: 'POST', headers, body: JSON.stringify(values),
  });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body.results;
}
const modes = (route) => route.path.map(({ travelTime }) => travelTime.travelMode);
const hasChain = (route) => modes(route).some((mode, i, all) => mode === 'drive' && all[i - 1] === 'drive');
const segments = () => SELECT.from('hwb.db.TravelTimes').orderBy('ID');
// Without p > r: walk from r, which is shorter than driving there from q, or from p.
const withoutChain = [[12, 13], [14, 15]].map((ids) => ids.map(uuid).join(';'));
let seeded;

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: 'alice', name: 'Alice' });
  await INSERT.into('hwb.db.ParkingSpots').entries([
    { ID: p, name: 'P', latitude: '51.8', longitude: '10.6' },
    { ID: q, name: 'Q', latitude: '51.9', longitude: '10.65' },
    { ID: r, name: 'R', latitude: '51.85', longitude: '10.7' },
  ]);
  await INSERT.into('hwb.db.Stampboxes').entries([
    { ID: a, number: '1', name: 'A' },
    { ID: c, number: '2', name: 'C' },
  ]);
  await INSERT.into('hwb.db.TravelTimes').entries([
    [p, q, 'drive', 600], [q, r, 'drive', 600],
    [r, c, 'walk', 500], [c, r, 'walk', 500],
    [p, a, 'walk', 300], [a, p, 'walk', 300],
  ].map(([fromPoi, toPoi, travelMode, durationSeconds], n) => ({
    ID: uuid(10 + n), fromPoi, toPoi, travelMode, durationSeconds,
    distanceMeters: travelMode === 'drive' ? 9000 : 700,
    positionString: '10.6;51.8;0;10.61;51.81;0;',
  })));
  seeded = await segments();
});

beforeEach(async () => {
  google.requests = [];
  google.respond = () => ({ routes: [directRoute] });
  await DELETE.from('hwb.db.TravelTimes').where({ ID: { 'not in': seeded.map((row) => row.ID) } });
  await DELETE.from('hwb.db.GoogleMapsUsage');
});

test('a chain is delivered as one direct drive that can be saved and drawn', async (t) => {
  const timeouts = t.mock.method(AbortSignal, 'timeout');
  const results = await plan();
  const route = results.find((item) => item.stampCount === 2);
  assert.ok(route);
  assert.ok(!results.some(hasChain));
  assert.equal(google.requests.length, 1);
  const { body, options } = google.requests[0];
  assert.deepEqual(body.origin.location.latLng, { latitude: 51.8, longitude: 10.6 });
  assert.deepEqual(body.destination.location.latLng, { latitude: 51.85, longitude: 10.7 });
  assert.equal(body.intermediates, undefined);
  assert.equal(body.travelMode, 'drive');
  const { arguments: [timeout], result: signal } = timeouts.mock.calls[0];
  assert.equal(options.signal, signal);
  assert.ok(timeout > 0 && timeout <= 8000);

  // Two hikes of 600 s and 1000 s plus the new 420 s drive instead of 1200 s.
  assert.equal(Number(route.duration), 2020);
  assert.equal(Number(route.distance), 2800);
  const drive = route.path.find(({ travelTime }) => travelTime.travelMode === 'drive');
  assert.deepEqual([drive.travelTime.fromPoi, drive.travelTime.toPoi], [p, r]);
  assert.equal(drive.travelTime.positionString, '10.6;51.8;0;10.65;51.83;0;10.7;51.85;0');
  assert.ok(route.previewSvg.startsWith('<svg'));

  const response = await fetch(`${server.url}/odata/v4/api/Tours`, {
    method: 'POST', headers, body: JSON.stringify({ name: 'Direkt', idListTravelTimes: route.idListTravelTimes }),
  });
  const tour = await response.json();
  assert.equal(response.status, 201, JSON.stringify(tour));
  assert.equal(Number(tour.duration), Number(route.duration));
  assert.equal(Number(tour.distance), Number(route.distance));
  assert.equal(tour.previewSvg, route.previewSvg);
  const links = await SELECT.from('hwb.db.Tour2TravelTime').where({ tour_ID: tour.ID }).orderBy('rank');
  assert.deepEqual(links.map((link) => link.travelTime_ID), route.path.map((link) => link.travelTime_ID));
});

test('a missed direct drive retries with restricted and then off-road routing and then stays with Google', async t => {
  const detour = [[10.4, 51.8, 500], [10.7, 51.85, 600]];
  const requests = await fakeBRouter(t, (_, response) => {
    const { params } = requests.at(-1);
    if (params['profile:use_restricted'] && detour[0][0] === 10.6) response.writeHead(503).end();
    else if (!params['profile:use_offroad']) response.writeHead(400).end('target island detected for section 0');
    else sendRoute(response, detour, 4000, 360);
  });
  google.respond = () => ({ routes: [directRoute] });
  const driveOf = async () => (await plan()).find(item => item.stampCount === 2)
    .path.find(({ travelTime }) => travelTime.travelMode === 'drive').travelTime;

  let drive = await driveOf();
  // The search also asks for the drive from the start, which is at the same place.
  const attempts = requests.filter(({ params }) => params.lonlats === '10.6,51.8|10.7,51.85')
    .map(({ params }) => Object.keys(params).find(name => name.startsWith('profile:')) ?? params.profile);
  assert.deepEqual([...new Set(attempts)], ['car-fast', 'profile:use_restricted', 'profile:use_offroad']);
  assert.equal(google.requests.length, 1);
  assert.equal(Number(drive.durationSeconds), 420);
  assert.equal(drive.source, null);

  await DELETE.from('hwb.db.TravelTimes').where({ ID: drive.ID });
  detour[0] = [10.6, 51.8, 500];
  drive = await driveOf();
  assert.equal(google.requests.length, 1);
  assert.equal(Number(drive.durationSeconds), 360);
  assert.equal(drive.source, 'osm');
});

test('a hanging BRouter leaves time to ask Google', { timeout: 20_000 }, async t => {
  await fakeBRouter(t, () => {});
  google.respond = () => ({ routes: [directRoute] });
  assert.ok((await plan()).some(({ stampCount }) => stampCount === 2));
  assert.equal(google.requests.length, 1);
});

test('the drives from the start and back are part of the answer only', async t => {
  assert.ok((await plan({ latitudeStart: '51.79' })).every(({ driveThere, driveBack }) => !driveThere && !driveBack));
  assert.equal(google.requests.length, 1);
  google.requests = [];
  const requests = await fakeBRouter(t, (_, response) => {
    const { lonlats, profile, 'profile:use_restricted': restricted } = requests.at(-1).params;
    // The parking spots lie at a road that only this option opens.
    if (profile !== 'car-fast' || !restricted || !lonlats.includes('10.6,51.79')) response.writeHead(400).end('no track found at pass=0');
    else sendRoute(response, lonlats.split('|').map(point => [...point.split(',').map(Number), 500]), 1500, slow && lonlats.endsWith(slow) ? 900 : 240);
  });
  let slow;
  const [round] = await plan({ latitudeStart: '51.79', allowDriveInRoute: false });
  assert.deepEqual([round.driveThere, round.driveBack], Array(2).fill({ durationSeconds: 240, distanceMeters: 1500 }));
  // Another order of the parking spots: the search without it needs the drive p > r as well.
  slow = '10.6,51.8';
  await DELETE.from('hwb.db.TravelTimes').where({ ID: { 'not in': seeded.map((row) => row.ID) } });
  assert.ok((await plan({ latitudeStart: '51.79', minStampCount: 2 })).length);
  assert.ok(requests.some(({ params }) => params.lonlats === '10.6,51.8|10.7,51.85'));
  assert.equal(google.requests.length, 1);
  assert.ok((await segments()).every(({ source }) => source !== 'osm'));
});

test('a stored walk without a duration does not stop the search with BRouter', async t => {
  await fakeBRouter(t, (_, response) => response.writeHead(400).end('no track found at pass=0'));
  await INSERT.into('hwb.db.TravelTimes').entries({ ...seeded[0], ID: uuid(30), fromPoi: a, toPoi: c, travelMode: 'walk', durationSeconds: 0 });
  await UPDATE('hwb.db.Stampboxes').set({ latitude: '51.81', longitude: '10.61' }).where({ ID: a });
  await UPDATE('hwb.db.Stampboxes').set({ latitude: '51.84', longitude: '10.69' }).where({ ID: c });
  t.after(() => UPDATE('hwb.db.Stampboxes').set({ latitude: null, longitude: null }).where({ ID: { in: [a, c] } }));
  assert.ok((await plan()).length);
});

test('without an answer from BRouter the search finds and asks the same as before', async t => {
  const outcome = async (duration) => {
    google.requests = [];
    google.respond = () => ({ routes: [{ ...directRoute, duration }] });
    await DELETE.from('hwb.db.TravelTimes').where({ ID: { 'not in': seeded.map((row) => row.ID) } });
    const results = await plan({ maxDuration: 2900 });
    return [results.map(({ path }) => path.map(({ travelTime }) => travelTime)), google.requests.map(({ body }) => [body.origin, body.destination])];
  };
  // The second drive is too long, so its round is dropped.
  for (const duration of ['420s', '1400s']) {
    delete process.env.BROUTER_URL;
    const before = await outcome(duration);
    assert.equal(before[1].length, 1);
    await t.test(duration, async inner => {
      await fakeBRouter(inner, (_, response) => response.writeHead(400).end('no track found at pass=0'));
      assert.deepEqual(await outcome(duration), before);
    });
  }
});

test('a drive that only a round with new walks needs is not asked from Google', async t => {
  const requests = await fakeBRouter(t, (_, response) => response.writeHead(400).end('no track found at pass=0'));
  const search = () => plan({ maxDuration: 2700, minStampCount: 2 });
  assert.equal((await search()).length, 0);
  const drive = ({ params }) => params.lonlats === '10.6,51.8|10.7,51.85' && params['profile:use_offroad'];
  assert.ok(!requests.some(drive));
  // As if an earlier search had stored them.
  await INSERT.into('hwb.db.TravelTimes').entries([12, 13].map((n, i) => ({
    ...seeded.find(({ ID }) => ID === uuid(n)), ID: uuid(21 + i), durationSeconds: 360, distanceMeters: 400, source: 'osm' })));
  assert.equal((await search()).length, 0);
  assert.ok(requests.some(drive));
  assert.equal(google.requests.length, 0);
});

test('a slower but shorter walk is found and stays in the saved tour', async () => {
  const shorter = { ...seeded.find(({ ID }) => ID === uuid(14)), ID: uuid(20), durationSeconds: 330, distanceMeters: 400 };
  await INSERT.into('hwb.db.TravelTimes').entries(shorter);
  const [route] = await plan({ maxDistance: 1150, allowDriveInRoute: false });
  const ids = [20, 15].map(uuid).join(';');
  assert.equal(route.idListTravelTimes, ids);
  const response = await fetch(`${server.url}/odata/v4/api/Tours`, {
    method: 'POST', headers, body: JSON.stringify({ name: 'Kurz', idListTravelTimes: ids }),
  });
  const { ID } = await response.json();
  const edit = await fetch(`${server.url}/odata/v4/api/updateTourByPOIList`, {
    method: 'POST', headers, body: JSON.stringify({ TourID: ID, POIList: [p, a, p].join(';') }),
  });
  assert.equal((await edit.json()).idListTravelTimes, ids);
});

test('existing segments stay as they are and a repeated search needs no request', async () => {
  const first = await plan();
  const stored = await segments();
  assert.equal(stored.length, seeded.length + 1);
  assert.deepEqual(stored.filter((row) => seeded.some((old) => old.ID === row.ID)), seeded);
  const second = await plan();
  // Knowing the real drive may change how the shorter rounds get to their stamps.
  assert.equal(second[0].id, first[0].id);
  assert.deepEqual(second.map((item) => item.stampCount), first.map((item) => item.stampCount));
  assert.equal(google.requests.length, 1);
  assert.deepEqual(await segments(), stored);
});

test('errors and invalid answers keep only rounds without a chain and store nothing', async () => {
  const geometry = (coordinates) => ({ routes: [{ ...directRoute, polyline: { geoJsonLinestring: { coordinates } } }] });
  const answers = {
    network: () => { throw new Error('offline'); },
    denied: () => ({ error: { code: 403 } }),
    noRoute: () => ({ routes: [] }),
    noDuration: () => ({ routes: [{ ...directRoute, duration: undefined }] }),
    noDistance: () => ({ routes: [{ ...directRoute, distanceMeters: undefined }] }),
    noGeometry: () => ({ routes: [{ ...directRoute, polyline: undefined }] }),
    brokenGeometry: () => geometry([[10.6, 51.8], [null, 51.9]]),
  };
  for (const [name, respond] of Object.entries(answers)) {
    google.requests = [];
    google.respond = respond;
    const results = await plan();
    assert.deepEqual(results.map((item) => item.id), withoutChain, name);
    assert.equal(google.requests.length, 1, name);
    assert.deepEqual(await segments(), seeded, name);
  }
});

test('a direct drive beyond the time budget drops the round and is not paid for twice', async () => {
  google.respond = () => ({ routes: [{ ...directRoute, duration: '3000s' }] });
  assert.deepEqual((await plan()).map((item) => item.id), withoutChain);
  assert.deepEqual((await plan()).map((item) => item.id), withoutChain);
  assert.equal(google.requests.length, 1);
  assert.equal((await segments()).length, seeded.length + 1);
});

test('an exhausted monthly budget causes no request and no chained suggestion', async (t) => {
  const previous = process.env.GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT;
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT;
    else process.env.GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT = previous;
  });
  process.env.GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT = '0';
  assert.deepEqual((await plan()).map((item) => item.id), withoutChain);
  assert.equal(google.requests.length, 0);
  process.env.GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT = '1';
  assert.ok((await plan()).some((item) => item.stampCount === 2));
  const [usage] = await SELECT.from('hwb.db.GoogleMapsUsage');
  assert.deepEqual([usage.sku, usage.requests], ['computeRoutesEssentials', 1]);
});

test('planning without drives and guest planning never ask Google', async () => {
  await plan({ allowDriveInRoute: false });
  const guest = await fetch(`${server.url}/odata/v4/public/searchGuestHikingRoutes`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ maxDuration: 3600, maxDistance: 10000, minStampCount: 1, latitudeStart: '51.8', longitudeStart: '10.6' }),
  });
  assert.equal(guest.status, 200);
  assert.equal(google.requests.length, 0);
});

test('a manual tour keeps its consecutive drives', async () => {
  const response = await fetch(`${server.url}/odata/v4/api/Tours`, {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Manuell', idListTravelTimes: [10, 11, 12, 13].map(uuid).join(';') }),
  });
  const tour = await response.json();
  assert.equal(response.status, 201, JSON.stringify(tour));
  assert.equal(Number(tour.duration), 2200);
  await plan();
  const saved = await SELECT.one.from('hwb.db.Tours').where({ ID: tour.ID });
  assert.equal(saved.idListTravelTimes, [10, 11, 12, 13].map(uuid).join(';'));
  const edit = await fetch(`${server.url}/odata/v4/api/updateTourByPOIList`, {
    method: 'POST', headers, body: JSON.stringify({ TourID: tour.ID, POIList: [p, q, r, c, r].join(';') }),
  });
  assert.equal(edit.status, 200);
  assert.equal((await edit.json()).idListTravelTimes, saved.idListTravelTimes);
});

test('one search respects request, time and failure limits', async (t) => {
  // Twelve more parking spots with one stamp each, all reachable only through q.
  const extra = Array.from({ length: 12 }, (_, n) => ({ spot: uuid(100 + n), stamp: uuid(200 + n), n }));
  const leg = (ID, fromPoi, toPoi, travelMode, durationSeconds) =>
    ({ ID, fromPoi, toPoi, travelMode, durationSeconds, distanceMeters: 700 });
  await INSERT.into('hwb.db.ParkingSpots').entries(extra.map(({ spot, n }) =>
    ({ ID: spot, name: `X${n}`, latitude: String(52 + n / 100), longitude: '10.6' })));
  await INSERT.into('hwb.db.Stampboxes').entries(extra.map(({ stamp, n }) =>
    ({ ID: stamp, number: String(20 + n), name: `S${n}` })));
  await INSERT.into('hwb.db.TravelTimes').entries(extra.flatMap(({ spot, stamp, n }) => [
    leg(uuid(300 + n), q, spot, 'drive', 600),
    leg(uuid(400 + n), spot, stamp, 'walk', 500),
    leg(uuid(500 + n), stamp, spot, 'walk', 500),
  ]));

  // With p these are the nearest starts, and none has a stored drive to the new stamps.
  const more = [600, 601, 602, 603].map(uuid);
  await INSERT.into('hwb.db.ParkingSpots').entries(more.map((ID) =>
    ({ ID, name: 'Start', latitude: '51.801', longitude: '10.6' })));
  await INSERT.into('hwb.db.TravelTimes').entries(more.map((ID, n) => leg(uuid(610 + n), ID, q, 'drive', 600)));

  // Valid drives that are too long are no failures, so only the limit stops them.
  google.respond = () => ({ routes: [{ ...directRoute, duration: '9000s' }] });
  const tooLong = await plan();
  assert.ok(tooLong.length > 0 && !tooLong.some(hasChain));
  assert.equal(google.requests.length, 10);

  google.requests = [];
  await DELETE.from('hwb.db.TravelTimes').where({ durationSeconds: 9000 });
  // Exhaust the wait budget in the first batch without sleeping or failing a request.
  let now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  let firstBatch;
  google.respond = () => {
    firstBatch ??= google.requests.length;
    now += 8001;
    return { routes: [{ ...directRoute, duration: '9000s' }] };
  };
  const timedOut = await plan();
  clock.mock.restore();
  assert.ok(timedOut.length > 0 && !timedOut.some(hasChain));
  assert.ok(firstBatch > 0 && firstBatch < 10);
  assert.equal(google.requests.length, firstBatch);

  google.requests = [];
  await DELETE.from('hwb.db.TravelTimes').where({ durationSeconds: 9000 });
  google.respond = () => { throw new Error('offline'); };
  const outage = await plan();
  assert.ok(outage.length > 0 && !outage.some(hasChain));
  // Requests of the same selection already run when the third one fails.
  assert.ok(google.requests.length >= 3 && google.requests.length <= 7, String(google.requests.length));
});

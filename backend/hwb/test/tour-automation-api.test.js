const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    alice: { password: 'pass', roles: ['authenticated-user'] },
    bob: { password: 'pass', roles: ['authenticated-user'] },
  },
};
const server = cds.test('serve', 'all', '--in-memory');
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const p = uuid(1),
  a = uuid(2),
  b = uuid(3),
  c = uuid(4);
let db;

async function request(
  overrides = {},
  { user = 'alice', version = 'v4', post = false } = {}
) {
  const values = {
    maxDepth: 8,
    maxDuration: 3600,
    maxDistance: 10000,
    minStampCount: 1,
    allowDriveInRoute: false,
    latitudeStart: '51.8',
    longitudeStart: '10.6',
    groupMode: 'missing_any',
    groupFilterStampings: ' bob, bob, alice ',
    ...overrides,
  };
  if (post) {
    return fetch(`${server.url}/odata/${version}/api/searchHikingRoutes`, {
      method: 'POST',
      headers: {
        ...(user && { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}` }),
        'content-type': 'application/json',
      },
      body: JSON.stringify(values),
    });
  }
  const parameters = Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(
      ([key, value]) =>
        `${key}=${typeof value === 'string' ? `'${value.replaceAll("'", "''")}'` : value}`
    )
    .join(',');
  return fetch(
    `${server.url}/odata/${version}/api/calculateHikingRoute(${encodeURI(parameters)})`,
    {
      headers: {
        authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`,
        accept: 'application/json',
      },
    }
  );
}

before(async () => {
  await server;
  db = await cds.connect.to('db');
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'alice', name: 'Alice' },
    { ID: 'bob', name: 'Bob' },
    { ID: 'stranger', name: 'Stranger' },
  ]);
  // An accepted friendship is stored in both directions.
  await INSERT.into('hwb.db.Friendships').entries([
    { ID: uuid(99), fromUser_ID: 'alice', toUser_ID: 'bob', createdBy: 'alice', status: 'accepted' },
    { ID: uuid(98), fromUser_ID: 'bob', toUser_ID: 'alice', createdBy: 'bob', status: 'accepted' },
  ]);
  await INSERT.into('hwb.db.ParkingSpots').entries({
    ID: p,
    name: 'Start',
    latitude: '51.8',
    longitude: '10.6',
  });
  await INSERT.into('hwb.db.Stampboxes').entries([
    { ID: a, number: '1', name: 'A' },
    { ID: b, number: '2', name: 'B' },
    { ID: c, number: '3', name: 'C' },
  ]);
  await INSERT.into('hwb.db.TravelTimes').entries(
    [
      [p, a],
      [a, b],
      [b, p],
      [p, c],
      [c, p],
    ].map(([fromPoi, toPoi], n) => ({
      ID: uuid(10 + n),
      fromPoi,
      toPoi,
      durationSeconds: 600,
      distanceMeters: 500,
      travelMode: 'walk',
      positionString: '10.6;51.8;0;10.61;51.81;0;',
      elevationGain: 20,
      elevationLoss: 10,
    }))
  );
  await INSERT.into('hwb.db.Stampings').entries([
    { ID: uuid(20), stamp_ID: a, createdBy: 'alice' },
    { ID: uuid(21), stamp_ID: a, createdBy: 'alice' },
    { ID: uuid(22), stamp_ID: b, createdBy: 'bob' },
  ]);
});

test('HTTP response preserves nested Tour links, geometry, group counts and global ranking', async () => {
  const response = await request();
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  const route = body.results[0];
  assert.equal(route.stampCount, 2);
  assert.equal(route.matchingStampCount, 2);
  assert.equal(route.newStampCountForUser, 1);
  assert.equal(route.groupSize, 2);
  assert.equal(route.AverageGroupStampings, 1);
  assert.equal(route.totalElevationGain, 60);
  assert.equal(route.id, route.idListTravelTimes);
  assert.ok(route.previewSvg.startsWith('<svg'));
  assert.equal(route.path[0].travelTime_ID, uuid(10));
  assert.equal(route.path[0].rank, 512);
  assert.equal(route.path[0].travelTime.fromPoi, p);
  assert.equal(Number(route.path[0].travelTime.durationSeconds), 600);
  assert.equal(
    route.path[0].travelTime.positionString,
    '10.6;51.8;0;10.61;51.81;0;'
  );
  assert.equal(body.searchLimited, false);
  assert.equal(body.startParkingDistance, 0);
  assert.equal((await SELECT.from('hwb.db.RouteCalculationRequest')).length, 0);
});

test('a far start reports the distance to the nearest parking spot', async () => {
  // Berlin: the rounds still start in the Harz, the app explains the trip.
  const response = await request({ latitudeStart: '52.52', longitudeStart: '13.405' });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.ok(body.results.length > 0);
  assert.ok(body.startParkingDistance > 200000 && body.startParkingDistance < 215000,
    String(body.startParkingDistance));
});

test('missing_all selects a different tour and counts no duplicate visits', async () => {
  const response = await request({ groupMode: 'missing_all' });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.results.length, 1);
  assert.equal(body.results[0].matchingStampCount, 1);
  assert.equal(body.results[0].path[0].travelTime.toPoi, c);
});

test('budget and minimum count include return leg; no matches return an empty collection', async () => {
  const response = await request({ maxDuration: 1199 });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).results, []);
  const exact = await request({ maxDuration: 1200 });
  assert.equal((await exact.json()).results.length, 1);
  const minimum = await request({ minStampCount: 3 });
  assert.deepEqual((await minimum.json()).results, []);
});

test('rejects invalid coordinates and budgets before loading or writing request data', async () => {
  for (const invalid of [
    { latitudeStart: '91' },
    { maxDuration: 0 },
    { groupMode: 'unknown' },
    { maxDepth: 100 },
  ]) {
    const response = await request(invalid);
    assert.equal(response.status, 400, JSON.stringify(await response.json()));
  }
  assert.equal((await SELECT.from('hwb.db.RouteCalculationRequest')).length, 0);
});

test('includes current user automatically and rejects non-friends', async () => {
  const response = await request({ groupFilterStampings: 'bob' });
  assert.equal((await response.json()).results[0].groupSize, 2);
  const forbidden = await request({ groupFilterStampings: 'stranger' });
  assert.equal(forbidden.status, 403);
});

test('excludes blocked group members in either direction even with an accepted friendship', async () => {
  for (const [fromUser, toUser] of [['bob', 'alice'], ['alice', 'bob']]) {
    await INSERT.into('hwb.db.UserBlocks').entries({ fromUser, toUser });
    try {
      const response = await request({ groupFilterStampings: 'bob' });
      const body = await response.json();
      assert.equal(response.status, 200, JSON.stringify(body));
      assert.equal(body.results[0].groupSize, 1);
      assert.equal(body.results[0].matchingStampCount, body.results[0].newStampCountForUser);
    } finally {
      await DELETE.from('hwb.db.UserBlocks').where({ fromUser, toUser });
    }
  }
});

test('requests without group parameters retain solo planning defaults', async () => {
  const response = await request({
    groupMode: undefined,
    groupFilterStampings: undefined,
  });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.results[0].groupSize, 1);
  assert.equal(
    body.results[0].matchingStampCount,
    body.results[0].newStampCountForUser
  );
});

test('a proposal can be saved through the existing Tours API with its ranked path intact', async () => {
  const response = await request();
  const {
    results: [proposal],
  } = await response.json();
  const headers = {
    authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
    'content-type': 'application/json',
    accept: 'application/json',
  };
  const saved = await fetch(`${server.url}/odata/v4/api/Tours`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Automatic test tour',
      idListTravelTimes: proposal.idListTravelTimes,
      stampCount: proposal.stampCount,
      duration: Number(proposal.duration),
      distance: Number(proposal.distance),
      totalElevationGain: proposal.totalElevationGain,
      totalElevationLoss: proposal.totalElevationLoss,
    }),
  });
  const tour = await saved.json();
  assert.equal(saved.status, 201, JSON.stringify(tour));
  assert.ok(tour.previewSvg.startsWith('<svg'));
  assert.equal(Number(tour.duration), Number(proposal.duration));
  assert.equal(Number(tour.distance), Number(proposal.distance));
  const links = await SELECT.from('hwb.db.Tour2TravelTime')
    .where({ tour_ID: tour.ID })
    .orderBy('rank');
  assert.deepEqual(
    links.map((link) => link.travelTime_ID),
    proposal.path.map((link) => link.travelTime_ID)
  );
  assert.deepEqual(
    links.map((link) => link.rank),
    proposal.path.map((link) => link.rank)
  );
  assert.equal(
    (await SELECT.from('hwb.db.Tours').where({ ID: tour.ID }))[0].createdBy,
    'alice'
  );
});

test('old tours receive a cached route preview, and editing the POI list regenerates it', async () => {
  const ID = uuid(80);
  await INSERT.into('hwb.db.Tours').entries({
    ID,
    name: 'Old tour',
    idListTravelTimes: [uuid(10), uuid(11), uuid(12)].join(';'),
    createdBy: 'alice',
  });
  const headers = {
    authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
    'content-type': 'application/json',
  };
  const response = await fetch(`${server.url}/odata/v4/api/Tours(${ID})`, {
    headers,
  });
  const tour = await response.json();
  assert.equal(response.status, 200, JSON.stringify(tour));
  assert.ok(tour.previewSvg.startsWith('<svg'));
  assert.equal(
    (await SELECT.one.from('hwb.db.Tours').where({ ID })).previewSvg,
    tour.previewSvg
  );
  const edit = await fetch(`${server.url}/odata/v4/api/updateTourByPOIList`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ TourID: ID, POIList: [p, c, p].join(';') }),
  });
  const editBody = await edit.json();
  assert.equal(edit.status, 200, JSON.stringify(editBody));
  const updated = await SELECT.one.from('hwb.db.Tours').where({ ID });
  assert.ok(updated.previewSvg.startsWith('<svg'));
  assert.equal(updated.idListTravelTimes, [uuid(13), uuid(14)].join(';'));
});

test('a subsequent graph change is visible without restarting the server', async () => {
  await UPDATE('hwb.db.TravelTimes')
    .set({ durationSeconds: 5000 })
    .where({ ID: uuid(13) });
  const response = await request({ groupMode: 'missing_all' });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).results, []);
});

async function guestRequest(overrides = {}, { post = false } = {}) {
  const values = {
    maxDuration: 3600,
    maxDistance: 10000,
    minStampCount: 1,
    latitudeStart: '51.8',
    longitudeStart: '10.6',
    ...overrides,
  };
  if (post) {
    return fetch(`${server.url}/odata/v4/public/searchGuestHikingRoutes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(values),
    });
  }
  const parameters = Object.entries(values)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? `'${value}'` : value}`)
    .join(',');
  return fetch(`${server.url}/odata/v4/public/calculateGuestHikingRoute(${encodeURI(parameters)})`, {
    headers: { accept: 'application/json' },
  });
}

test('guests plan a solo round without an account and without anyone’s stampings', async () => {
  const response = await guestRequest();
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const route = body.results[0];
  assert.equal(route.stampCount, 2);
  // Alice already stamped A; a guest still counts it as new.
  assert.equal(route.newStampCountForUser, 2);
  assert.equal(route.groupSize, 1);
  assert.equal((await SELECT.from('hwb.db.RouteCalculationRequest')).length, 0);
});

test('guest planning rejects parameters beyond the guest limits', async () => {
  assert.equal((await guestRequest({ maxDuration: 12 * 60 * 60 + 1 })).status, 400);
  assert.equal((await guestRequest({ minStampCount: 21 })).status, 400);
  assert.equal((await guestRequest({ maxDistance: 200001 })).status, 400);
  assert.equal((await guestRequest({ latitudeStart: 'x' })).status, 400);
});

test('guest route limiter caps parallel and per-minute searches', async () => {
  const { createGuestRouteLimiter } = require('../srv/guest-route-planning');
  let time = 0;
  const run = createGuestRouteLimiter({ maxParallel: 1, maxPerMinute: 2, now: () => time });
  let release;
  const pending = run(() => new Promise((resolve) => { release = resolve; }));
  assert.deepEqual(await run(async () => 'second'), { limited: true });
  release('first');
  assert.deepEqual(await pending, { limited: false, value: 'first' });
  assert.deepEqual(await run(async () => 'third'), { limited: false, value: 'third' });
  assert.deepEqual(await run(async () => 'fourth'), { limited: true });
  time = 60000;
  assert.deepEqual(await run(async () => 'later'), { limited: false, value: 'later' });
});

test('the search with the start in the body answers like the former call and keeps its rules', async () => {
  const search = async (overrides, options) => {
    const response = await request(overrides, options);
    return { status: response.status, body: response.status === 401 ? null : await response.json() };
  };
  for (const overrides of [{}, { groupMode: 'missing_all' }, { ensureResult: true, maxDuration: 600 }]) {
    const former = await search(overrides);
    const current = await search(overrides, { post: true });
    assert.equal(current.status, 200, JSON.stringify(current.body));
    assert.deepEqual(current.body, former.body);
  }
  assert.equal((await search({ latitudeStart: '91' }, { post: true })).status, 400);
  assert.equal((await search({ groupFilterStampings: 'stranger' }, { post: true })).status, 403);
  assert.equal((await search({}, { post: true, user: null })).status, 401);
});

test('guests search with the start in the body under the same limits', async () => {
  const former = await guestRequest();
  const current = await guestRequest({}, { post: true });
  assert.equal(current.status, 200);
  assert.equal(current.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await current.json(), await former.json());
  assert.equal((await guestRequest({ minStampCount: 21 }, { post: true })).status, 400);
  // Both ways draw on one budget per minute.
  let limited;
  for (let n = 0; n < 31 && !limited; n += 1) {
    const response = await guestRequest({}, { post: n % 2 === 0 });
    if (response.status === 429) limited = response;
  }
  assert.equal(limited?.headers.get('retry-after'), '60');
  for (const post of [true, false]) assert.equal((await guestRequest({}, { post })).status, 429);
});

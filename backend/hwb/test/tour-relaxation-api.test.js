const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    alice: { password: 'pass', roles: ['authenticated-user'] },
  },
};
const server = cds.test('serve', 'all', '--in-memory');
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Twelve parking spots on one longitude, ordered by distance from the start
// (51.8, 10.6): q1..q5 nearby, q6..q10 a few to ten km away, q11 and q12 far.
// Only the relaxation stages that reach farther spots can find their rounds.
const q = {};
const spotLatitudes = {};
[
  ['q1', 51.801], ['q2', 51.802], ['q3', 51.803], ['q4', 51.804], ['q5', 51.805],
  ['q6', 51.85], ['q7', 51.86], ['q8', 51.87], ['q9', 51.88], ['q10', 51.89],
  ['q11', 51.95], ['q12', 51.96],
].forEach(([name, latitude], n) => {
  q[name] = uid(110 + n);
  spotLatitudes[name] = String(latitude);
});

let edgeSeq = 400;
// A round from `spotId` over the stamp chain and back, `seconds` per leg.
async function seedLoop(spotId, stampIds, seconds = 600) {
  await INSERT.into('hwb.db.Stampboxes').entries(
    stampIds.map((stampId, n) => ({ ID: stampId, number: String(n + 1), name: `Loop ${n + 1}` }))
  );
  const chain = [spotId, ...stampIds, spotId];
  await INSERT.into('hwb.db.TravelTimes').entries(
    chain.slice(0, -1).map((fromPoi, n) => ({
      ID: uid(edgeSeq++),
      fromPoi,
      toPoi: chain[n + 1],
      durationSeconds: seconds,
      distanceMeters: 500,
      travelMode: 'walk',
    }))
  );
}
async function removeLoop(stampIds) {
  await DELETE.from('hwb.db.TravelTimes').where({ toPoi: { in: stampIds } });
  await DELETE.from('hwb.db.TravelTimes').where({ fromPoi: { in: stampIds } });
  await DELETE.from('hwb.db.Stampboxes').where({ ID: { in: stampIds } });
}

async function request(overrides = {}) {
  const values = {
    maxDepth: 8,
    maxDuration: 3600,
    maxDistance: 10000,
    minStampCount: 1,
    allowDriveInRoute: false,
    latitudeStart: '51.8',
    longitudeStart: '10.6',
    groupMode: 'missing_any',
    groupFilterStampings: '',
    ...overrides,
  };
  const parameters = Object.entries(values)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? `'${value}'` : value}`)
    .join(',');
  const response = await fetch(
    `${server.url}/odata/v4/api/calculateHikingRoute(${encodeURI(parameters)})`,
    {
      headers: {
        authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
        accept: 'application/json',
      },
    }
  );
  return response.json().then((body) => ({ status: response.status, body }));
}

async function guestRequest(overrides = {}) {
  const values = {
    maxDuration: 3600,
    maxDistance: 10000,
    minStampCount: 1,
    latitudeStart: '51.8',
    longitudeStart: '10.6',
    ...overrides,
  };
  const parameters = Object.entries(values)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? `'${value}'` : value}`)
    .join(',');
  const response = await fetch(
    `${server.url}/odata/v4/public/calculateGuestHikingRoute(${encodeURI(parameters)})`,
    { headers: { accept: 'application/json' } }
  );
  return response.json().then((body) => ({ status: response.status, body }));
}

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: 'alice', name: 'Alice' });
  await INSERT.into('hwb.db.ParkingSpots').entries(
    Object.keys(q).map((name) => ({
      ID: q[name],
      name,
      latitude: spotLatitudes[name],
      longitude: '10.6',
    }))
  );
});

test('a start without a nearby round relaxes to a farther start and keeps the duration', async () => {
  const stamp = uid(212);
  await seedLoop(q.q11, [stamp]);
  try {
    const { status, body } = await request({ ensureResult: true });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.results.length, 1);
    assert.equal(Number(body.results[0].duration), 1200);
    assert.ok(body.relaxation, JSON.stringify(body));
    assert.equal(body.relaxation.stage, 3);
    assert.ok(body.relaxation.reasons.includes('fartherStart'));
    // Decided 21.12.2026: farther comes before longer, so the duration stays.
    assert.ok(!body.relaxation.reasons.includes('longerDuration'));
    assert.equal(body.relaxation.maxDuration, 3600);
    assert.equal(body.relaxation.minStampCount, 1);
    // q11 lies 0.15 degrees north of the start.
    assert.ok(body.relaxation.startDistanceMeters > 16000 && body.relaxation.startDistanceMeters < 17500,
      String(body.relaxation.startDistanceMeters));
    assert.equal((await SELECT.from('hwb.db.RouteCalculationRequest')).length, 0);
  } finally {
    await removeLoop([stamp]);
  }
});

test('without ensureResult the empty result stays empty', async () => {
  const stamp = uid(212);
  await seedLoop(q.q11, [stamp]);
  try {
    const { status, body } = await request();
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual(body.results, []);
    assert.ok(!body.relaxation);
  } finally {
    await removeLoop([stamp]);
  }
});

test('a stamp hunt relaxes the stamp floor before searching farther', async () => {
  const stamp = uid(213);
  await seedLoop(q.q1, [stamp]);
  try {
    const { status, body } = await request({ minStampCount: 2, ensureResult: true });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.results.length, 1);
    assert.equal(body.results[0].matchingStampCount, 1);
    assert.equal(body.relaxation.stage, 2);
    assert.deepEqual(body.relaxation.reasons.slice().sort(), ['fewerStamps', 'moreParking']);
    assert.equal(body.relaxation.minStampCount, 1);
    assert.equal(body.relaxation.maxDuration, 3600);
  } finally {
    await removeLoop([stamp]);
  }
});

test('sixty minutes nowhere usable relaxes the duration only in the last stages, capped at 6 h', async () => {
  const stamps = [uid(210), uid(211)];
  await seedLoop(q.q12, stamps, 2400);
  try {
    const { status, body } = await request({ ensureResult: true });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.results.length, 1);
    assert.equal(Number(body.results[0].duration), 7200);
    assert.equal(body.relaxation.stage, 4);
    assert.ok(body.relaxation.reasons.includes('longerDuration'));
    assert.ok(!body.relaxation.reasons.includes('fewerStamps'));
    assert.equal(body.relaxation.maxDuration, 7200);
    assert.ok(body.relaxation.maxDuration <= 6 * 60 * 60);
  } finally {
    await removeLoop(stamps);
  }
});

test('a start far outside the Harz still gets a round without a distance cap', async () => {
  const stamp = uid(212);
  await seedLoop(q.q11, [stamp]);
  try {
    const { status, body } = await request({
      latitudeStart: '48.13',
      longitudeStart: '11.57',
      ensureResult: true,
    });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.results.length, 1);
    assert.equal(body.relaxation.stage, 3);
    assert.ok(body.relaxation.reasons.includes('fartherStart'));
    // Munich to the Harz is no obstacle; the app learns the real distance.
    assert.ok(body.relaxation.startDistanceMeters > 400000,
      String(body.relaxation.startDistanceMeters));
  } finally {
    await removeLoop([stamp]);
  }
});

test('when everything nearby is already collected the safety net keeps a known round', async () => {
  const stamp = uid(214);
  await seedLoop(q.q1, [stamp]);
  await INSERT.into('hwb.db.Stampings').entries({ ID: uid(300), stamp_ID: stamp, createdBy: 'alice' });
  try {
    const { status, body } = await request({ ensureResult: true });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.results.length, 1);
    // Collected stamps are allowed, but never reported as new ones.
    assert.equal(body.results[0].matchingStampCount, 0);
    assert.equal(body.results[0].newStampCountForUser, 0);
    assert.equal(body.relaxation.stage, 5);
    assert.ok(body.relaxation.reasons.includes('alreadyStamped'));
  } finally {
    await DELETE.from('hwb.db.Stampings').where({ ID: uid(300) });
    await removeLoop([stamp]);
  }
});

test('guests relax within one request and never reach the already-stamped stage', async () => {
  const stamp = uid(212);
  await seedLoop(q.q11, [stamp]);
  try {
    const { status, body } = await guestRequest({ ensureResult: true });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.results.length, 1);
    assert.equal(body.relaxation.stage, 3);
    assert.ok(body.relaxation.reasons.includes('fartherStart'));
    assert.equal((await SELECT.from('hwb.db.RouteCalculationRequest')).length, 0);
  } finally {
    await removeLoop([stamp]);
  }
});

test('strict matches stay untouched when a relaxed search would be allowed', async () => {
  const stamps = [uid(215), uid(216)];
  await seedLoop(q.q1, [stamps[0]]);
  await seedLoop(q.q11, [stamps[1]]);
  try {
    const strict = await request();
    const ensured = await request({ ensureResult: true });
    assert.equal(ensured.status, 200, JSON.stringify(ensured.body));
    assert.equal(ensured.body.results.length, 1);
    assert.ok(!ensured.body.relaxation);
    assert.deepEqual(ensured.body.results.map((r) => r.id), strict.body.results.map((r) => r.id));
  } finally {
    await removeLoop(stamps);
  }
});

test('without any usable round even the relaxed search answers empty and without a relaxation', async () => {
  for (const ask of [request, guestRequest]) {
    const { status, body } = await ask({ ensureResult: true });
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual(body.results, []);
    assert.ok(!body.relaxation);
  }
});

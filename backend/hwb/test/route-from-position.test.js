const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const cds = require('@sap/cds/lib');
const { fakeBRouter, sendRoute } = require('./fixtures/brouter-server');

// Google is always mocked: these tests must never cause real requests.
const measured = { status: 'OK', results: [{ elevation: 500 }, { elevation: 620 }, { elevation: 580 }] };
const google = { routes: null, elevation: measured, elevationRequests: 0, routeRequests: 0 };
process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key';
require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = { default: async url => ({
  ok: true,
  json: async () => {
    if (url.startsWith('https://routes.googleapis.com/')) {
      google.routeRequests += 1;
      return { routes: google.routes };
    }
    google.elevationRequests += 1;
    return google.elevation;
  },
}) };

cds.env.requires.auth = {
  kind: 'mocked',
  users: { alice: { password: 'pass', roles: ['authenticated-user'] } },
};
const server = cds.test('serve', 'all', '--in-memory');
const parkingId = '00000000-0000-4000-8000-000000000001';

async function routeFromPosition() {
  const response = await fetch(`${server.url}/odata/v4/api/getRouteToStampFromPosition`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ stampId: parkingId, latitude: 51.8, longitude: 10.5 }),
  });
  const { '@odata.context': _context, ...body } = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}

before(async () => {
  await server;
  await INSERT.into('hwb.db.ParkingSpots').entries({ ID: parkingId, name: 'Torfhaus', latitude: '51.835', longitude: '10.5' });
});

const walkingRoute = [{
  duration: '3000s',
  distanceMeters: 5400,
  polyline: { geoJsonLinestring: { coordinates: [[10.5, 51.8], [10.52, 51.82], [10.5, 51.835]] } },
}];
const walkingResult = {
  distanceMeters: 5400, durationSeconds: 4860, elevationGainMeters: 120, elevationLossMeters: 40, source: null, isStraightLine: false,
};
const withoutElevation = { ...walkingResult, elevationGainMeters: null, elevationLossMeters: null };

beforeEach(() => Object.assign(google, { routes: walkingRoute, elevation: measured, elevationRequests: 0, routeRequests: 0 }));

test('a calculated walking route is not marked as straight line', async () => {
  assert.deepEqual(await routeFromPosition(), walkingResult);
  assert.equal(google.elevationRequests, 1);
});

test('a flat walking route reports a measured elevation of 0 m', async () => {
  google.elevation = { status: 'OK', results: [{ elevation: 500 }, { elevation: 500 }] };
  assert.deepEqual(await routeFromPosition(), { ...walkingResult, elevationGainMeters: 0, elevationLossMeters: 0 });
});

test('a walking route arrives without elevation when Google fails or has no data', async () => {
  google.elevation = { status: 'UNKNOWN_ERROR' };
  assert.deepEqual(await routeFromPosition(), withoutElevation);
  google.elevation = { status: 'OK', results: [] };
  assert.deepEqual(await routeFromPosition(), withoutElevation);
  assert.equal(google.elevationRequests, 2);
});

test('a walking route arrives without elevation when the monthly limit is reached', async t => {
  const previous = process.env.GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT;
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT;
    else process.env.GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT = previous;
  });
  process.env.GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT = '0';
  assert.deepEqual(await routeFromPosition(), withoutElevation);
  assert.equal(google.elevationRequests, 0);
});

test('a straight line keeps its distance and never requests elevation', async () => {
  google.routes = [];
  google.elevation = { status: 'UNKNOWN_ERROR' };
  const { distanceMeters, durationSeconds, ...rest } = await routeFromPosition();
  assert.ok(distanceMeters > 3880 && distanceMeters < 3900, String(distanceMeters));
  assert.equal(typeof durationSeconds, 'number');
  assert.deepEqual(rest, { elevationGainMeters: null, elevationLossMeters: null, source: null, isStraightLine: true });
  assert.equal(google.elevationRequests, 0);
});

test('a BRouter walking route uses its elevations and needs no Google key or budget', async t => {
  const requests = await fakeBRouter(t, (_, response) => {
    sendRoute(response, [[10.5, 51.8, 500], [10.52, 51.82, 620], [10.5, 51.835, 580]]);
  });
  const key = process.env.GOOLGE_MAPS_API_KEY;
  delete process.env.GOOLGE_MAPS_API_KEY;
  t.after(() => { process.env.GOOLGE_MAPS_API_KEY = key; });

  const usageBefore = await SELECT.from('hwb.db.GoogleMapsUsage');
  assert.deepEqual(await routeFromPosition(), { ...walkingResult, source: 'osm' });
  assert.equal(google.routeRequests, 0);
  assert.equal(google.elevationRequests, 0);
  // Servers log URLs, so the position is only in the body.
  assert.deepEqual(requests, [{ method: 'POST', url: '/brouter', params: {
    lonlats: '10.5,51.8|10.5,51.835', profile: 'hiking-mountain', nogos: '10.8937735,51.7406935,15',
    alternativeidx: '0', format: 'geojson',
  } }]);
  assert.deepEqual(await SELECT.from('hwb.db.GoogleMapsUsage'), usageBefore);
});

test('a BRouter connection failure falls back to Google routes and elevation', async t => {
  const requests = await fakeBRouter(t, (_, response) => response.destroy());
  assert.deepEqual(await routeFromPosition(), walkingResult);
  assert.equal(requests.length, 1);
  assert.equal(google.routeRequests, 1);
  assert.equal(google.elevationRequests, 1);
});

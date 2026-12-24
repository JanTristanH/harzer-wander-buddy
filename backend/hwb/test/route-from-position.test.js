const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

// Google is always mocked: these tests must never cause real requests.
const google = { routes: null };
require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = { default: async url => ({
  json: async () => url.startsWith('https://routes.googleapis.com/')
    ? { routes: google.routes }
    : { status: 'OK', results: [{ elevation: 500 }, { elevation: 620 }, { elevation: 580 }] },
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

test('a calculated walking route is not marked as straight line', async () => {
  google.routes = [{
    duration: '4860s',
    distanceMeters: 5400,
    polyline: { geoJsonLinestring: { coordinates: [[10.5, 51.8], [10.52, 51.82], [10.5, 51.835]] } },
  }];
  assert.deepEqual(await routeFromPosition(), {
    distanceMeters: 5400, durationSeconds: 4860, elevationGainMeters: 120, elevationLossMeters: 40, isStraightLine: false,
  });
});

test('without a walking route the straight line is marked and released clients keep every known field', async () => {
  google.routes = [];
  const { distanceMeters, durationSeconds, ...rest } = await routeFromPosition();
  assert.ok(distanceMeters > 3880 && distanceMeters < 3900, String(distanceMeters));
  assert.equal(typeof durationSeconds, 'number');
  assert.deepEqual(rest, { elevationGainMeters: 120, elevationLossMeters: 40, isStraightLine: true });
});

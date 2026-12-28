const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

// Enable map previews with an unreachable provider: versions are exposed, but on-demand
// rendering fails fast so the endpoint must fall back to 404 (the app then shows the SVG).
process.env.TOUR_PREVIEW_TILEJSON_URL = 'https://tiles.invalid/planet';
cds.env.requires.auth = {
  kind: 'mocked',
  users: { alice: { password: 'pass', roles: ['authenticated-user'] } },
};
const server = cds.test('serve', 'all', '--in-memory');
const { loadEdgesFromDb } = require('../srv/tour-preview-route');
const { routePreviewVersion } = require('../srv/tour-preview-map');

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const p = uuid(1), a = uuid(2), b = uuid(3);
const headers = {
  authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
  'content-type': 'application/json',
  accept: 'application/json',
};

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: 'alice', name: 'Alice' });
  await INSERT.into('hwb.db.ParkingSpots').entries({ ID: p, name: 'Start', latitude: '51.8', longitude: '10.6' });
  await INSERT.into('hwb.db.Stampboxes').entries([{ ID: a, number: '1', name: 'A' }, { ID: b, number: '2', name: 'B' }]);
  await INSERT.into('hwb.db.TravelTimes').entries([[p, a], [a, p], [a, b], [b, p]].map(([fromPoi, toPoi], n) => ({
    ID: uuid(10 + n),
    fromPoi,
    toPoi,
    durationSeconds: 600,
    distanceMeters: 500 + n,
    travelMode: 'walk',
    positionString: `10.6;51.8;0;10.6${n + 1};51.8${n + 1};0;`,
  })));
});

async function listTour(ID) {
  const response = await fetch(`${server.url}/odata/v4/api/Tours?$select=ID,idListTravelTimes,previewSvg,previewImageVersion&$filter=ID eq ${ID}`, { headers });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body.value[0];
}

test('route-derived preview versions follow create and PATCH, and the endpoint never serves a stale image', async () => {
  const created = await fetch(`${server.url}/odata/v4/api/Tours`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'Preview tour', idListTravelTimes: [uuid(10), uuid(11)].join(';') }),
  });
  const tour = await created.json();
  assert.equal(created.status, 201, JSON.stringify(tour));

  const first = await listTour(tour.ID);
  assert.equal(first.previewImageVersion, routePreviewVersion(first.idListTravelTimes));
  assert.ok(first.previewSvg.startsWith('<svg'));
  assert.ok(!('previewImage' in first), 'raw image is not part of the OData API');

  // A stored image for the current route is served immutably without rendering.
  const webp = Buffer.from('RIFF0000WEBPstub');
  await UPDATE('hwb.db.Tours').set({ previewImage: webp.toString('base64'), previewImageVersion: first.previewImageVersion }).where({ ID: tour.ID });
  const served = await fetch(`${server.url}/tour-preview/${tour.ID}.webp?v=${first.previewImageVersion}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), webp);

  // Changing the route via PATCH yields a new version, new links and a new SVG.
  const patched = await fetch(`${server.url}/odata/v4/api/Tours(${tour.ID})`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ idListTravelTimes: [uuid(10), uuid(12), uuid(13)].join(';') }),
  });
  assert.equal(patched.status, 200, await patched.text());
  const second = await listTour(tour.ID);
  assert.notEqual(second.previewImageVersion, first.previewImageVersion);
  assert.equal(second.previewImageVersion, routePreviewVersion([uuid(10), uuid(12), uuid(13)].join(';')));
  assert.notEqual(second.previewSvg, first.previewSvg);
  const links = await SELECT.from('hwb.db.Tour2TravelTime').where({ tour_ID: tour.ID }).orderBy('rank');
  assert.deepEqual(links.map((link) => link.travelTime_ID), [uuid(10), uuid(12), uuid(13)]);

  // The old stored image belongs to the old route and must not be served for the new one;
  // rendering fails (unreachable provider), so the client gets a non-cacheable 404.
  const stale = await fetch(`${server.url}/tour-preview/${tour.ID}.webp?v=${second.previewImageVersion}`);
  assert.equal(stale.status, 404);
  assert.equal(stale.headers.get('cache-control'), 'no-store');

  // Invalid routes are rejected on PATCH like on create.
  const broken = await fetch(`${server.url}/odata/v4/api/Tours(${tour.ID})`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ idListTravelTimes: [uuid(10), uuid(13)].join(';') }),
  });
  assert.equal(broken.status, 400);

  // Clearing the route is rejected and leaves route, stats, SVG and links untouched.
  const cleared = await fetch(`${server.url}/odata/v4/api/Tours(${tour.ID})`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ idListTravelTimes: '' }),
  });
  assert.equal(cleared.status, 400);
  const afterRejected = await listTour(tour.ID);
  assert.equal(afterRejected.idListTravelTimes, [uuid(10), uuid(12), uuid(13)].join(';'));
  assert.equal(afterRejected.previewSvg, second.previewSvg);
  const linksAfter = await SELECT.from('hwb.db.Tour2TravelTime').where({ tour_ID: tour.ID });
  assert.equal(linksAfter.length, 3);

  // A name-only PATCH keeps the route and its links.
  const renamed = await fetch(`${server.url}/odata/v4/api/Tours(${tour.ID})`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ name: 'Renamed' }),
  });
  assert.equal(renamed.status, 200);
  assert.equal((await SELECT.from('hwb.db.Tour2TravelTime').where({ tour_ID: tour.ID })).length, 3);
});

test('tours without any geometry offer no image URL and are reported once', async (t) => {
  const ids = [uuid(20), uuid(21)];
  await INSERT.into('hwb.db.TravelTimes').entries([
    { ID: ids[0], fromPoi: p, toPoi: a, travelMode: 'walk', positionString: '' },
    { ID: ids[1], fromPoi: a, toPoi: p, travelMode: 'walk' },
  ]);
  const ID = uuid(30);
  await INSERT.into('hwb.db.Tours').entries({ ID, name: 'Without geometry', idListTravelTimes: ids.join(';') });
  const errors = t.mock.method(console, 'error', () => {});
  for (let i = 0; i < 2; i += 1) {
    const tour = await listTour(ID);
    assert.equal(tour.previewImageVersion, null);
    assert.equal(tour.previewSvg, null);
  }
  const reported = errors.mock.calls.map((call) => String(call.arguments[0])).filter((message) => message.includes(ID));
  assert.deepEqual(reported, [`Tour ${ID} has no preview: its 2 route segments have no coordinates.`]);
});

test('segments that are missing or empty keep their place in the route', async () => {
  const empty = uuid(22), missing = uuid(23);
  await INSERT.into('hwb.db.TravelTimes').entries({ ID: empty, fromPoi: p, toPoi: a, travelMode: 'walk', positionString: '' });
  const edges = await loadEdgesFromDb([empty, uuid(12), missing]);
  assert.deepEqual(edges.map(({ ID, from, to }) => ({ ID, from, to })), [
    { ID: empty, from: [10.6, 51.8], to: undefined },
    { ID: uuid(12), from: undefined, to: undefined },
    { ID: missing, from: undefined, to: undefined },
  ]);
  assert.ok(edges[1].positionString);
  // The list still offers the map image: a part of the route can be shown.
  const ID = uuid(31);
  await INSERT.into('hwb.db.Tours').entries({ ID, name: 'Partly known', idListTravelTimes: [uuid(12), missing].join(';') });
  assert.match((await listTour(ID)).previewImageVersion, /^[0-9a-f]{16}$/);
});

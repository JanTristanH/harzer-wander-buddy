const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: { alice: { password: 'pass', roles: ['authenticated-user'] } },
};
const server = cds.test('serve', 'all', '--in-memory');
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const headers = {
  authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
  'content-type': 'application/json',
  accept: 'application/json',
};
const parking = uuid(1);
// One stamp per case; each round is parking -> stamp -> parking.
const cases = {
  complete: { stamp: uuid(2), there: [120.6, 30.2], back: [30.2, 120.4], total: [120.6 + 30.2, 30.2 + 120.4], incomplete: false },
  partial: { stamp: uuid(3), there: [320.4, 10], back: [null, null], total: [320.4, 10], incomplete: true },
  unknown: { stamp: uuid(4), there: [null, null], back: [null, null], total: [null, null], incomplete: true },
  flat: { stamp: uuid(5), there: [0, 0], back: [0, 0], total: [0, 0], incomplete: false },
};
const names = Object.keys(cases);
const edgeIds = (name) => [uuid(10 + 2 * names.indexOf(name)), uuid(11 + 2 * names.indexOf(name))];
const totals = (tour) => [tour.totalElevationGain, tour.totalElevationLoss];
const truncated = (values) => values.map(value => value && Math.trunc(value));

async function api(path, options) {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, { headers, ...options });
  const body = await response.json();
  assert.ok(response.ok, JSON.stringify(body));
  return body;
}
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });
const createTour = (name) => post('Tours', { name, idListTravelTimes: edgeIds(name).join(';') });
const readTour = async (ID) => (await api(
  `Tours?$select=ID,totalElevationGain,totalElevationLoss,elevationIncomplete&$filter=ID eq ${ID}`)).value[0];

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: 'alice', name: 'Alice' });
  await INSERT.into('hwb.db.ParkingSpots').entries({ ID: parking, name: 'Start', latitude: '51.8', longitude: '10.6' });
  await INSERT.into('hwb.db.Stampboxes').entries(names.map((name, n) => ({ ID: cases[name].stamp, number: String(n + 1), name })));
  await INSERT.into('hwb.db.TravelTimes').entries(names.flatMap(name => {
    const { stamp, there, back } = cases[name];
    return [[parking, stamp, there], [stamp, parking, back]].map(([fromPoi, toPoi, [elevationGain, elevationLoss]], n) => ({
      ID: edgeIds(name)[n], fromPoi, toPoi, elevationGain, elevationLoss,
      durationSeconds: 600, distanceMeters: 500, travelMode: 'walk', positionString: '10.6;51.8;0;10.61;51.81;0;',
    }));
  }));
});

for (const name of names) {
  const { stamp, total, incomplete } = cases[name];
  test(`${name}: created and recalculated tours tell missing elevation from 0 m`, async () => {
    const created = await createTour(name);
    assert.deepEqual(totals(created), total);
    const read = await readTour(created.ID);
    assert.deepEqual([...totals(read), read.elevationIncomplete], [...total, incomplete]);

    const updated = await post('updateTourByPOIList', { TourID: created.ID, POIList: [parking, stamp, parking].join(';') });
    assert.deepEqual(totals(updated), truncated(total));
    const reread = await readTour(created.ID);
    assert.deepEqual([...totals(reread), reread.elevationIncomplete], [...truncated(total), incomplete]);
  });
}

test('suggestions tell missing elevation from 0 m', async () => {
  const search = { maxDepth: 2, maxDuration: 1200, maxDistance: 10000, minStampCount: 1, allowDriveInRoute: false, latitudeStart: '51.8', longitudeStart: '10.6' };
  const { results } = await post('searchHikingRoutes', search);
  assert.equal(results.length, names.length);
  for (const name of names) {
    const route = results.find(result => result.path[0].travelTime.toPoi === cases[name].stamp);
    assert.deepEqual(totals(route), cases[name].total, name);
    assert.deepEqual(route.path.map(leg => leg.travelTime.elevationGain), [cases[name].there[0], cases[name].back[0]]);
  }
});

test('a saved total stays a lower bound when a segment gets its elevation later', async () => {
  const { ID } = await createTour('partial');
  await UPDATE('hwb.db.TravelTimes').set({ elevationGain: 50, elevationLoss: 300 }).where({ ID: edgeIds('partial')[1] });
  const tour = await readTour(ID);
  assert.deepEqual([...totals(tour), tour.elevationIncomplete], [320.4, 10, true]);
});

test('drives have no elevation and do not make a tour incomplete', () => {
  const { sumTourElevation, isTourElevationIncomplete } = require('../srv/tour-elevation');
  const edges = [{ travelMode: 'drive', elevationGain: null, elevationLoss: null },
    { travelMode: 'walk', elevationGain: 12, elevationLoss: 8 }];
  assert.equal(sumTourElevation(edges, 'elevationGain'), 12);
  assert.equal(isTourElevationIncomplete({ totalElevationGain: 12, totalElevationLoss: 8 }, edges), false);
});

test('the flag is computed and changes nothing in the database', async () => {
  const model = await cds.load('*');
  const sql = cds.compile.to.sql(model).join('\n');
  assert.match(sql, /VIEW api_Tours/);
  assert.doesNotMatch(sql, /elevationIncomplete/);
});

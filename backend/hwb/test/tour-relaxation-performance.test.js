const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    alice: { password: 'pass', roles: ['authenticated-user'] },
  },
};
const server = cds.test('serve', 'all', '--in-memory');

function csvRows(entity, columns) {
  const [header, ...rows] = cds.parse.csv(
    readFileSync(path.join(__dirname, '../db/doNotDeploy-data', `hwb.db.${entity}.csv`), 'utf8')
  );
  return rows.map((row) =>
    Object.fromEntries(columns.map((key) => [key, row[header.indexOf(key)]]))
  );
}

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: 'alice', name: 'Alice' });
  await INSERT.into('hwb.db.ParkingSpots').entries(
    csvRows('ParkingSpots', ['ID', 'name', 'latitude', 'longitude'])
  );
  await INSERT.into('hwb.db.Stampboxes').entries(
    csvRows('Stampboxes', ['ID', 'number', 'name', 'stampType', 'catalogKey'])
  );
  const edges = csvRows('TravelTimes', [
    'ID', 'fromPoi', 'toPoi', 'durationSeconds', 'distanceMeters', 'travelMode', 'positionString',
  ]);
  for (const edge of edges) {
    edge.durationSeconds = Number(edge.durationSeconds);
    edge.distanceMeters = Number(edge.distanceMeters);
  }
  await INSERT.into('hwb.db.TravelTimes').entries(edges);
});

test('a relaxed search from Hannover over the full seed graph stays within the 15 s cap', async () => {
  // maxDistance 1 metre makes every stage up to 4 traverse nothing (the seed
  // graph has no usable edge that short), so the request really walks the
  // ladder until stage 4 lifts the distance and duration.
  const values = {
    maxDepth: 16,
    maxDuration: 60,
    maxDistance: 1,
    minStampCount: 1,
    allowDriveInRoute: false,
    latitudeStart: '52.37',
    longitudeStart: '9.73',
    groupMode: 'missing_any',
    groupFilterStampings: '',
    ensureResult: true,
  };
  const parameters = Object.entries(values)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? `'${value}'` : value}`)
    .join(',');
  const started = Date.now();
  const response = await fetch(
    `${server.url}/odata/v4/api/calculateHikingRoute(${encodeURI(parameters)})`,
    {
      headers: {
        authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
        accept: 'application/json',
      },
    }
  );
  const body = await response.json();
  const elapsed = Date.now() - started;
  assert.equal(response.status, 200, JSON.stringify(body).slice(0, 400));
  assert.ok(body.results.length > 0, 'expected a relaxed round');
  assert.ok(body.relaxation, 'expected the search to relax');
  assert.ok(elapsed < 15000, `relaxed search took ${elapsed} ms`);
});
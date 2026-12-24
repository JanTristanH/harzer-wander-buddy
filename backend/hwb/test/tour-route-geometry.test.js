const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked', users: { alice: { password: 'pass', roles: ['authenticated-user'] } },
};
const server = cds.test('serve', 'all', '--in-memory');

test('saving a tour returns ordered, expanded geometry for existing legs and repeated stops', async () => {
  await server;
  const db = await cds.connect.to('db');
  const { Tours, Stampboxes, TravelTimes, ExternalUsers } = cds.entities('hwb.db');
  const tourId = randomUUID();
  const a = randomUUID();
  const b = randomUUID();
  const positionString = '10.6;51.8;0;10.61;51.81;0;';
  await db.run(INSERT.into(ExternalUsers).entries({ ID: 'alice', name: 'Alice' }));
  await db.run(INSERT.into(Stampboxes).entries([{ ID: a, name: 'A' }, { ID: b, name: 'B' }]));
  await db.run(INSERT.into(Tours).entries({ ID: tourId, name: 'Geometry test', createdBy: 'alice' }));
  const legs = [[a, b], [b, a]].map(([fromPoi, toPoi]) => ({
    ID: randomUUID(), fromPoi, toPoi, positionString, travelMode: 'walk',
    distanceMeters: 100, durationSeconds: 60, elevationGain: 12, elevationLoss: 8,
  }));
  await db.run(INSERT.into(TravelTimes).entries(legs));
  const authorization = `Basic ${Buffer.from('alice:pass').toString('base64')}`;
  const response = await fetch(`${server.url}/odata/v4/api/updateTourByPOIList`, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ TourID: tourId, POIList: `${a};${b};${a}` }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.path.length, 2);
  body.path.forEach((entry, index) => {
    assert.equal(entry.travelTime_ID, legs[index].ID);
    assert.equal(entry.travelTime.positionString, positionString);
    assert.equal(entry.travelTime.fromPoi, legs[index].fromPoi);
    assert.equal(entry.travelTime.toPoi, legs[index].toPoi);
    assert.equal(Number(entry.travelTime.elevationGain), 12);
  });

  const query = Object.entries({
    $select: 'tour_ID,travelTime_ID,rank',
    $filter: `tour_ID eq ${tourId}`,
    $expand: 'travelTime($select=ID,positionString,fromPoi,toPoi,durationSeconds,distanceMeters,travelMode,elevationGain,elevationLoss)',
    $orderby: 'rank asc',
  }).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  const pathResponse = await fetch(`${server.url}/odata/v4/api/Tour2TravelTime?${query}`, {
    headers: { authorization },
  });
  const pathBody = await pathResponse.json();
  assert.equal(pathResponse.status, 200, JSON.stringify(pathBody));
  assert.deepEqual(pathBody.value.map(entry => entry.travelTime_ID), legs.map(leg => leg.ID));
  assert.ok(pathBody.value.every(entry => entry.travelTime.positionString === positionString));
});

// The rules for sensible suggestions (benchmark/route-rules.js) on the real seed graph.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const cds = require('@sap/cds/lib');
const { createRouteSearch, planRounds, FARTHER_PARKING_LIMIT } = require('../srv/tour-automation');
const { createRules, RULES } = require('../benchmark/route-rules');

function rows(entity) {
  const [header, ...lines] = cds.parse.csv(
    readFileSync(path.join(__dirname, '../db/doNotDeploy-data', `hwb.db.${entity}.csv`), 'utf8'));
  return lines.map((line) => Object.fromEntries(header.map((key, i) => [key, line[i]])));
}
const stamps = rows('Stampboxes').filter(({ number }) => Number(number) >= 1 && Number(number) <= 222);
const spots = rows('ParkingSpots').map(({ ID, name, latitude, longitude }) =>
  ({ NeighborsID: ID, name, latitude: Number(latitude), longitude: Number(longitude) }));
const keys = new Map(stamps.map(({ ID, number }) => [ID, String(Number(number))]));
const parkingIds = new Set(spots.map((spot) => spot.NeighborsID));
const edges = rows('TravelTimes')
  .filter(({ toPoi }) => keys.has(toPoi) || parkingIds.has(toPoi))
  .map(({ ID, fromPoi, toPoi, travelMode, durationSeconds, distanceMeters }) => ({
    ID, fromPoi, toPoi, travelMode, durationSeconds: Number(durationSeconds), distanceMeters: Number(distanceMeters),
    toPoiType: parkingIds.has(toPoi) ? 'parking' : 'stamp',
  }));
const check = createRules(edges, keys);

const meters = (a, b) => {
  const rad = Math.PI / 180;
  return Math.hypot((b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad),
    (b.latitude - a.latitude) * rad) * 6371000;
};
// `visits` maps each hiker to the numbers of the collected stamps.
async function plan(start, hours, visits = { u: [] }) {
  const users = Object.keys(visits);
  const parking = spots.slice().sort((a, b) => meters(start, a) - meters(start, b)).slice(0, FARTHER_PARKING_LIMIT);
  const stampings = users.flatMap((createdBy) => stamps
    .filter(({ number }) => visits[createdBy].includes(Number(number)))
    .map(({ ID }) => ({ stamp_ID: ID, createdBy })));
  const search = createRouteSearch(edges, stampings, users, 'u', keys);
  const maxDuration = hours * 3600;
  const { candidates, attempt } = await planRounds({
    maxDepth: 24, maxDistance: 20000, minStampCount: 1, allowDriveInRoute: false, groupMode: 'missing_any', maxDuration,
  }, parking, async (params, spot) => search({ ...params, startId: spot.NeighborsID }));
  const missing = new Set([...keys.values()].filter((key) => users.some((user) => !visits[user].includes(Number(key)))));
  const starts = parking.slice(0, attempt.stage >= 3 ? FARTHER_PARKING_LIMIT : 10).map((spot) => spot.NeighborsID);
  return { candidates, parking, broken: check(candidates, { starts, missing, maxDuration }) };
}
const upTo = (count) => Array.from({ length: count }, (_, i) => i + 1);

test('suggestions across the Harz follow the rules', async () => {
  const broken = Object.fromEntries(RULES.map((rule) => [rule, 0]));
  let count = 0;
  const half = upTo(222).filter((number) => number % 2);
  for (const visits of [{ u: [] }, { u: half }, { u: upTo(8), friend: half }])
    for (const hours of [1, 2, 3, 4])
      for (let i = 0; i < spots.length; i += 12) {
        const result = await plan(spots[i], hours, visits);
        count += result.candidates.length;
        for (const { rule } of result.broken) broken[rule] += 1;
      }
  assert.ok(count > 800, `${count} suggestions`);
  // The search is bounded, so a few ways stay hidden. Before the rules it was up to a quarter.
  for (const rule of RULES) {
    const limit = ['partOfOther', 'order'].includes(rule) ? 0 : count * 0.01;
    assert.ok(broken[rule] <= limit, `${rule}: ${broken[rule]} of ${count}`);
  }
});

test('stamps next to the chosen parking spot are not reached from a farther one', async () => {
  // Suggested for two hours: from the spot for 80, 81, 82 through Blankenburg to 76 and 78.
  const start = spots.find(({ name }) => name.startsWith('Parkplatz für 76, 77, 78'));
  const { candidates, broken } = await plan(start, 2, { u: upTo(8), friend: upTo(16) });
  assert.deepEqual(broken, []);
  assert.ok(candidates.length >= 3);
  for (const route of candidates) {
    const near = route.stampIds.every((key) => ['76', '77', '78'].includes(key));
    if (near) assert.equal(route.path[0].fromPoi, start.NeighborsID, route.stampIds.join());
  }
});

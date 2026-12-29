const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  createRouteSearch,
  findRoutes,
  planRounds,
  selectRoutes,
  validateParameters,
  toTourResult,
  relaxationStages,
  MIN_BUDGET_SHARE,
} = require('../srv/tour-automation');

const params = {
  startId: 'p',
  maxDuration: 100,
  maxDistance: 1000,
  maxDepth: 8,
  minStampCount: 1,
  allowDriveInRoute: false,
  groupMode: 'missing_any',
  latitudeStart: '51.8',
  longitudeStart: '10.6',
};
const edge = (ID, fromPoi, toPoi, durationSeconds = 10, extra = {}) => ({
  ID,
  fromPoi,
  toPoi,
  durationSeconds,
  distanceMeters: 100,
  travelMode: 'walk',
  toPoiType: toPoi === 'p' || toPoi === 'q' ? 'parking' : 'stamp',
  ...extra,
});
const graph = [
  edge('1', 'p', 'a'),
  edge('2', 'a', 'b'),
  edge('3', 'b', 'p'),
  edge('4', 'p', 'c'),
  edge('5', 'c', 'p'),
];
const visits = [
  { stamp_ID: 'a', createdBy: 'alice' },
  { stamp_ID: 'a', createdBy: 'alice' }, // Repeat visits count once.
  { stamp_ID: 'b', createdBy: 'bob' },
];
const stampKeysFor = (edges) => new Map(edges
  .filter((edge) => edge.toPoiType === 'stamp')
  .map((edge) => [edge.toPoi, edge.toPoi]));

const calculate = (overrides = {}, edges = graph, stampings = visits) =>
  findRoutes(
    { ...params, ...overrides },
    edges,
    stampings,
    ['alice', 'bob'],
    'alice',
    stampKeysFor(edges)
  ).results;

test('group modes change the route ranking, not just displayed group statistics', () => {
  const any = calculate();
  assert.deepEqual(any[0].stampIds.sort(), ['a', 'b']);
  assert.equal(any[0].matchingStampCount, 2);
  assert.equal(any[0].newStampCountForUser, 1);
  assert.equal(any[0].stampCount, 2);
  assert.equal(any[0].AverageGroupStampings, 1);
  const all = calculate({ groupMode: 'missing_all' });
  assert.equal(all.length, 1);
  assert.deepEqual(all[0].stampIds, ['c']);
  assert.equal(all[0].matchingStampCount, 1);
});

test('duration includes the return leg and accepts the exact budget', () => {
  assert.equal(calculate({ maxDuration: 19 }).length, 0);
  assert.equal(calculate({ maxDuration: 20 }).length, 1);
  assert.equal(calculate({ maxDuration: 20 })[0].duration, 20);
  assert.equal(calculate({ maxDistance: 199 }).length, 0);
  assert.equal(calculate({ maxDistance: 200 }).length, 1);
  assert.equal(calculate({ minStampCount: 2 }).length, 1);
  assert.equal(calculate({ minStampCount: 3 }).length, 0);
});

test('out-and-back paths can revisit a transit stamp without counting it twice', () => {
  const edges = [
    edge('1', 'p', 'a'),
    edge('2', 'a', 'b'),
    edge('3', 'b', 'a'),
    edge('4', 'a', 'p'),
  ];
  const routes = calculate({}, edges, []);
  assert.equal(routes[0].id, '1;2;3;4');
  assert.equal(routes[0].stampCount, 2);
  assert.equal(routes[0].duration, 40);
  assert.equal(calculate({ maxDepth: 3 }, edges, [])[0].stampCount, 1);
});

test('driving requires the car, respects time, and excludes driving distance', () => {
  const edges = [
    edge('1', 'p', 'a'),
    edge('2', 'a', 'p'),
    edge('3', 'p', 'q', 5, { travelMode: 'drive', distanceMeters: 5000 }),
    edge('4', 'q', 'b'),
    edge('5', 'b', 'q'),
    edge('6', 'a', 'q', 1, { travelMode: 'drive' }), // Car is still at p.
  ];
  assert.equal(calculate({}, edges, [])[0].stampCount, 1);
  const routes = calculate({ allowDriveInRoute: true }, edges, []);
  assert.equal(routes[0].stampCount, 2);
  assert.equal(routes[0].duration, 45);
  assert.equal(routes[0].distance, 400);
  assert.ok(
    routes.every((route) => !route.path.some((item) => item.ID === '6'))
  );
  assert.equal(
    calculate({ allowDriveInRoute: true, maxDuration: 44 }, edges, [])[0]
      .stampCount,
    1
  );
});

test('global selection deduplicates stamp sets across parking spots and caps at five', () => {
  const results = Array.from({ length: 8 }, (_, n) => ({
    id: String(n),
    stampIds: [String(n)],
    matchingStampCount: n,
    duration: 100 - n,
    distance: 100,
  }));
  const selected = selectRoutes([
    ...results,
    { ...results[7], id: 'detour', duration: 120 },
  ]);
  assert.equal(selected.length, 5);
  // The same stamps on a longer round lose, also from another parking spot.
  assert.equal(selected[0].id, '7');
  assert.equal(new Set(selected.map((item) => item.stampIds.join())).size, 5);
});

test('a detour to a parking spot and back to the same stamp never pads a round', () => {
  // Suggested near Eisdorf: parking, stamp, other parking, same stamp, parking.
  const edges = [edge('1', 'p', 'a'), edge('2', 'a', 'q'), edge('3', 'q', 'a'), edge('4', 'a', 'p')];
  assert.deepEqual(calculate({ maxDuration: 40 }, edges, []).map((round) => round.id), ['1;4']);
});

test('a round takes the shortest way over its stamps instead of padding the hour', () => {
  // Suggested for "Ruine Luisenburg – Barocke Gärten": p, 77, 78, other parking, 77, p.
  const minutes = (ID, from, to, time) => edge(ID, from, to, time * 60);
  const edges = [
    minutes('1', 'p', '77', 14), minutes('2', '77', '78', 9), minutes('3', '78', 'q', 6),
    minutes('4', 'q', '77', 9), minutes('5', '77', 'p', 14), minutes('6', '78', 'p', 17),
  ];
  const [best] = calculate({ maxDuration: 3600 }, edges, []);
  assert.deepEqual([best.id, best.duration, best.distance], ['1;2;6', 40 * 60, 300]);
});

test('a stop repeats only when every other way takes over a minute longer', () => {
  const edges = (back) => [
    edge('1', 'p', 'a', 600), edge('2', 'a', 'b', 600), edge('3', 'b', 'a', 600), edge('4', 'a', 'p', 600),
    edge('5', 'b', 'p', back),
  ];
  const both = (list) => calculate({ maxDuration: 3600 }, list, []).find((round) => round.stampIds.length === 2).id;
  assert.equal(both(edges(1260)), '1;2;5');
  // Even if the way without the repeated stop is longer in distance.
  assert.equal(both(edges(1260).map((leg) => (leg.ID === '5' ? { ...leg, distanceMeters: 700 } : leg))), '1;2;5');
  assert.equal(both(edges(1261)), '1;2;3;4');
  assert.equal(both(edges(1261).slice(0, 4)), '1;2;3;4');
});

test('another parking spot stays on foot only where the way needs it', () => {
  const edges = [edge('1', 'p', 'a'), edge('2', 'a', 'q'), edge('3', 'q', 'b'), edge('4', 'b', 'p')];
  const both = (list) => calculate({}, list, []).find((round) => round.stampIds.length === 2).id;
  assert.equal(both(edges), '1;2;3;4');
  assert.equal(both([...edges, edge('5', 'a', 'b', 20)]), '1;5;4');
});

// Plans from 20 parking spots: `edges` start at the first, one round waits at each beyond the nearest five.
async function planWithFarther(edges, farDuration, overrides = {}, directDrive) {
  const { candidates, attempt } = await planRounds({ ...params, ...overrides }, Array.from({ length: 20 }, (_, i) => i),
    async (search, spot) => {
      if (spot === 0) return findRoutes(search, edges, [], ['alice'], 'alice', stampKeysFor(edges));
      return { results: spot < 5 ? [] : [round(`far${spot}`, farDuration)], searchLimited: false };
    }, { directDrive });
  return { ids: candidates.map((route) => route.id), stage: attempt.stage };
}

test('taking the shorter way neither drops a suggestion nor asks for a farther start', async () => {
  const edges = (back) => [
    edge('1', 'p', 'a', 20), edge('2', 'a', 'b', 20), edge('3', 'b', 'q', back), edge('4', 'q', 'a', back),
    edge('5', 'a', 'p', 20), edge('6', 'b', 'p', 20),
  ];
  // Only the detour over q reaches the budget; the direct round takes 60 of 100 seconds.
  assert.deepEqual(await planWithFarther(edges(15), 95), { ids: ['1;2;6'], stage: undefined });
  // No round reaches it: the detour took 80 seconds, so 85 elsewhere are no real gain,
  // even though c now takes longer than the direct round.
  const short = await planWithFarther([...edges(10), edge('7', 'p', 'c', 35), edge('8', 'c', 'p', 35)], 85);
  assert.deepEqual([short.ids.slice(0, 2), short.stage], [['1;2;6', '7;8'], undefined]);
});

test('the estimate of another drive does not make a short round fill the time', async () => {
  // Two ways to c, estimated 90 and 46 seconds. The shorter one really takes 37.
  const way = (spot, hike) => [drive(`${spot}1`, 'p', `${spot}x`), drive(`${spot}2`, `${spot}x`, spot),
    edge(`${spot}3`, spot, 'c', hike), edge(`${spot}4`, 'c', spot, hike, { toPoiType: 'parking' })];
  const result = await planWithFarther([...way('r', 40), ...way('s', 18)], 80, { allowDriveInRoute: true },
    async ({ fromPoi, toPoi }) => drive(`new:${toPoi}`, fromPoi, toPoi, 1));
  assert.equal(result.stage, 1);
  assert.equal(result.ids.at(-1), 'new:s;s3;s4');
});

test('a shorter round on foot wins over a drive to the same stamp', () => {
  const edges = [edge('1', 'p', 'a', 30), edge('2', 'a', 'p', 30), drive('3', 'p', 'x'), drive('4', 'x', 'q'),
    edge('5', 'q', 'a', 40), edge('6', 'a', 'q', 40)];
  assert.deepEqual(calculate({ allowDriveInRoute: true }, edges, []).map((route) => route.id), ['1;2']);
});

test('a hike after a drive also takes the shortest way', () => {
  const edges = [
    drive('1', 'p', 'q'), edge('2', 'q', 'a', 20), edge('3', 'a', 'b', 10), edge('4', 'b', 'a', 10),
    edge('5', 'a', 'q', 20), edge('6', 'b', 'q', 20),
  ];
  const routes = calculate({ allowDriveInRoute: true }, edges, []);
  assert.equal(routes.find((route) => route.stampIds.length === 2).id, '1;2;3;6');
});

test('suggestions fill the time budget and prefer more stamps over the minimum', () => {
  const route = (id, duration, matchingStampCount) => ({
    id, stampIds: [id], matchingStampCount, duration, distance: duration * 70,
  });
  // Measured from Berlin with three hours: a 3-minute round used to rank first.
  const routes = [
    route('mini', 180, 1),
    route('half', 5520, 1),
    route('long', 10380, 1),
    route('full', 10800, 2),
  ];
  assert.deepEqual(
    selectRoutes(routes, { maxDuration: 10800 }).map((item) => item.id),
    ['full', 'long']
  );
  assert.equal(10800 * MIN_BUDGET_SHARE, 9180);
  // Without any round that reaches the share, the longest rounds come first.
  assert.deepEqual(
    selectRoutes([route('mini', 180, 1), route('half', 1260, 1)], { maxDuration: 3600 })
      .map((item) => item.id),
    ['half', 'mini']
  );
  // Below the share, a longer round beats a short one with more stamps.
  assert.deepEqual(
    selectRoutes([route('short', 600, 2), route('longer', 2100, 1)], { maxDuration: 3600 })
      .map((item) => item.id),
    ['longer', 'short']
  );
});

test('a final drive without walking does not count as a longer round', () => {
  const edges = [
    edge('1', 'p', 'a', 15),
    edge('2', 'a', 'p', 15),
    edge('3', 'p', 'q', 30, { travelMode: 'drive', distanceMeters: 5000 }),
  ];
  const routes = calculate({ allowDriveInRoute: true, maxDuration: 100 }, edges, []);
  assert.deepEqual(routes.map((route) => route.id), ['1;2']);
});

const drive = (ID, fromPoi, toPoi, durationSeconds = 5) =>
  edge(ID, fromPoi, toPoi, durationSeconds, { travelMode: 'drive', toPoiType: 'parking' });

const chained = [
  drive('1', 'p', 'q'),
  drive('2', 'q', 'r'),
  edge('3', 'r', 'c'),
  edge('4', 'c', 'r', 10, { toPoiType: 'parking' }),
];
// Plans from parking spot p; `google` maps "from>to" to seconds, missing pairs fail.
async function planDrives(edges, google = {}, overrides = {}) {
  const calls = [];
  const result = await planRounds(
    { ...params, allowDriveInRoute: true, ...overrides },
    [{ NeighborsID: 'p' }],
    async (searchParams, spot) => {
      return findRoutes({ ...searchParams, startId: spot.NeighborsID }, edges, [],
        ['alice'], 'alice', stampKeysFor(edges));
    },
    { directDrive: async (leg) => {
      const pair = `${leg.fromPoi}>${leg.toPoi}`;
      calls.push(pair);
      return google[pair] ? drive(`new:${pair}`, leg.fromPoi, leg.toPoi, google[pair]) : null;
    } }
  );
  for (const route of result.candidates) {
    assert.ok(route.path.every((leg, i) => !leg.open && !(leg.travelMode === 'drive' && route.path[i - 1]?.travelMode === 'drive')));
    assert.ok(route.path.every((leg, i) => i === 0 || route.path[i - 1].toPoi === leg.fromPoi));
    assert.equal(route.duration, route.path.reduce((sum, leg) => sum + leg.durationSeconds, 0));
  }
  return { ...result, calls, ids: result.candidates.map((route) => route.id) };
}

test('the search keeps chained drives as one open drive without intermediate parking', () => {
  const [route] = calculate({ allowDriveInRoute: true }, chained, []);
  assert.equal(route.openDrives, true);
  assert.deepEqual(route.path.map((leg) => `${leg.fromPoi}>${leg.toPoi}`), ['p>r', 'r>c', 'c>r']);
  assert.equal(route.duration, 30);
});

test('a chain of any length becomes one direct drive with its own duration', async () => {
  const result = await planDrives(chained, { 'p>r': 7 });
  assert.deepEqual(result.calls, ['p>r']);
  assert.deepEqual(result.ids, ['new:p>r;3;4']);
  assert.equal(result.candidates[0].duration, 27);
  assert.equal(result.candidates[0].distance, 200);
  const longer = [drive('1', 'p', 'q'), drive('2', 'q', 's'), drive('2b', 's', 'r'), ...chained.slice(2)];
  assert.deepEqual((await planDrives(longer, { 'p>r': 7 })).ids, ['new:p>r;3;4']);
});

test('a stored direct drive needs no request and single drives stay untouched', async () => {
  const result = await planDrives([...chained, drive('7', 'p', 'r')]);
  assert.deepEqual([result.ids, result.calls], [['7;3;4'], []]);
});

test('driving in a circle is no drive', async () => {
  const edges = [drive('1', 'p', 'q'), drive('2', 'q', 'p'), edge('3', 'p', 'a'), edge('4', 'a', 'p'),
    drive('0', 'p', 'p')];
  const result = await planDrives(edges);
  assert.deepEqual([result.ids, result.calls], [['3;4'], []]);
  // p > q > p > r is the drive p > r.
  const detour = await planDrives([...edges.slice(0, 2), drive('5', 'p', 'r'), ...chained.slice(2)]);
  assert.deepEqual([detour.ids, detour.calls], [['5;3;4'], []]);
});

test('a missing or too long direct drive drops the round and keeps alternatives', async () => {
  const edges = [...chained, edge('5', 'p', 'a'), edge('6', 'a', 'p')];
  // Without a direct drive neither c alone nor c together with a is reachable.
  assert.deepEqual((await planDrives(edges)).ids, ['5;6']);
  assert.deepEqual((await planDrives(edges, { 'p>r': 90 })).ids, ['5;6']);
  assert.deepEqual((await planDrives(chained)).ids, []);
  // The same stamps with a stored drive, hidden behind the shorter chained round.
  const hidden = [...edges, drive('7', 'p', 't'), edge('8', 't', 'c'),
    edge('9', 'c', 't', 20, { toPoiType: 'parking' })];
  const result = await planDrives(hidden);
  assert.ok(result.ids[0].startsWith('5;6;7;8;'), result.ids[0]);
  assert.deepEqual(result.calls, ['p>r']);
});

test('the direct drive may exactly fill the time budget', async () => {
  assert.equal((await planDrives(chained, { 'p>r': 80 })).ids.length, 1);
  assert.equal((await planDrives(chained, { 'p>r': 81 })).ids.length, 0);
});

test('real durations decide the ranking', async () => {
  // Estimated 60 s against 50 s; the direct drive shortens the chained round to 21 s.
  const edges = [
    drive('1', 'p', 'q', 20), drive('2', 'q', 'r', 20), ...chained.slice(2),
    edge('5', 'p', 'a', 25), edge('6', 'a', 'p', 25),
  ];
  const result = await planDrives(edges, { 'p>r': 1 }, { maxDuration: 70 });
  assert.deepEqual(result.ids, ['5;6', 'new:p>r;3;4']);
});

test('each directed pair is requested once, both directions separately', async () => {
  // c is at r and e at t; only r leads on to g at u, so the round with g drives t > r instead of r > t.
  const hike = (spot, stamp) => [edge(`${spot}1`, spot, stamp), edge(`${spot}2`, stamp, spot, 10, { toPoiType: 'parking' })];
  const edges = [
    drive('1', 'p', 'r', 5), drive('2', 'p', 't', 8), drive('3', 'r', 'u', 5),
    drive('4', 'r', 'q'), drive('5', 'q', 't'), drive('6', 't', 'q'), drive('7', 'q', 'r'),
    ...hike('r', 'c'), ...hike('t', 'e'), ...hike('u', 'g'),
  ];
  const result = await planDrives(edges, { 'r>t': 6, 't>r': 8 }, { maxDuration: 1000, maxDistance: 10000, maxDepth: 12 });
  assert.equal(new Set(result.calls).size, result.calls.length);
  assert.ok(result.calls.includes('r>t') && result.calls.includes('t>r'), result.calls.join());
  assert.ok(result.ids.length > 1);
});

test('a round that needs the same direct drive twice is not suggested', () => {
  const edges = [
    ...chained, drive('5', 'r', 'p'), drive('6', 'p', 's'), drive('7', 's', 'r'),
    edge('8', 'r', 'd'), edge('9', 'd', 'r', 10, { toPoiType: 'parking' }),
  ];
  for (const route of calculate({ allowDriveInRoute: true, maxDuration: 1000 }, edges, [])) {
    const pairs = route.path.filter((leg) => leg.travelMode === 'drive').map((leg) => `${leg.fromPoi}>${leg.toPoi}`);
    assert.equal(new Set(pairs).size, pairs.length);
  }
});

test('later relaxation stages do not ask again for a failed direct drive', async () => {
  const result = await planDrives(chained, {}, { ensureResult: true });
  assert.deepEqual([result.ids, result.calls], [[], ['p>r']]);
});

test('the search itself drops short rounds once a round fills the budget', () => {
  const edges = [
    edge('1', 'p', 'a'),
    edge('2', 'a', 'p'),
    edge('3', 'p', 'b', 40),
    edge('4', 'b', 'c', 20),
    edge('5', 'c', 'p', 30),
  ];
  const routes = calculate({ maxDuration: 100 }, edges, []);
  assert.deepEqual(routes.map((route) => route.id), ['3;4;5']);
  assert.deepEqual(
    calculate({ maxDuration: 60 }, edges, []).map((route) => route.id),
    ['1;2']
  );
});

test('no missing stamps, disconnected graphs and invalid edges yield no routes', () => {
  assert.deepEqual(calculate({}, [], []), []);
  assert.deepEqual(calculate({}, [edge('1', 'p', 'a')], []), []);
  assert.deepEqual(
    calculate({}, [edge('1', 'p', 'a', -10), edge('2', 'a', 'p')], []),
    []
  );
  const done = ['a', 'b', 'c'].flatMap((stamp_ID) =>
    ['alice', 'bob'].map((createdBy) => ({ stamp_ID, createdBy }))
  );
  assert.deepEqual(calculate({}, graph, done), []);
});

test('result uses the same ranked travelTime links as Tours, including geometry', () => {
  const [route] = calculate();
  const result = toTourResult(
    route,
    new Map([['1', { positionString: '10;51;0;' }]])
  );
  assert.equal(result.idListTravelTimes, route.id);
  assert.equal(result.path[0].travelTime_ID, '1');
  assert.equal(result.path[0].rank, 512);
  assert.equal(result.path[0].travelTime.fromPoi, 'p');
  assert.equal(result.path[0].travelTime.durationSeconds, 10);
  assert.equal(result.path[0].travelTime.positionString, '10;51;0;');
  assert.ok(!('stampIds' in result));
});

test('validates budgets, coordinates, modes and safe defaults without mutating input', () => {
  const minimal = {
    maxDuration: 7200,
    latitudeStart: '0',
    longitudeStart: '0',
  };
  assert.equal(validateParameters(minimal).groupMode, 'missing_any');
  assert.equal(minimal.groupMode, undefined);
  for (const invalid of [
    { maxDuration: 0 },
    { maxDuration: 86401 },
    { maxDepth: 100 },
    { maxDistance: -1 },
    { minStampCount: 0 },
    { latitudeStart: '' },
    { latitudeStart: '91' },
    { longitudeStart: '181' },
    { longitudeStart: 'NaN' },
    { groupMode: 'unknown' },
    { maxDepth: 2.5 },
    { allowDriveInRoute: 'true' },
  ])
    assert.throws(() => validateParameters({ ...params, ...invalid }));
});

test('dense graphs have a bounded search and explicitly report partial optimization', () => {
  const nodes = ['p', ...Array.from({ length: 8 }, (_, n) => `stamp-${n}`)];
  const edges = nodes.flatMap((from) =>
    nodes
      .filter((to) => to !== from)
      .map((to) => edge(`${from}-${to}`, from, to, 1, { distanceMeters: 1 }))
  );
  const result = findRoutes(
    { ...params, maxDepth: 16 },
    edges,
    [],
    ['alice'],
    'alice',
    stampKeysFor(edges)
  );
  assert.equal(result.searchLimited, true);
  assert.equal(result.results.length, 5);
  assert.ok(
    result.results.every((route) => route.duration <= params.maxDuration)
  );
});

test('a special stop is traversable but only regular stamp identities satisfy the minimum', () => {
  const edges = [
    edge('1', 'p', 'special'),
    edge('2', 'special', 'a'),
    edge('3', 'a', 'p'),
  ];
  const regularKeys = new Map([['a', '1'], ['historical-a', '1']]);
  const route = findRoutes(params, edges, [], ['alice'], 'alice', regularKeys).results[0];
  assert.deepEqual(route.path.map(({ toPoi }) => toPoi), ['special', 'a', 'p']);
  assert.equal(route.stampCount, 1);
  assert.equal(route.matchingStampCount, 1);
  assert.equal(findRoutes({ ...params, minStampCount: 2 }, edges, [], ['alice'], 'alice', regularKeys).results.length, 0);
  const visits = [{ stamp_ID: 'historical-a', createdBy: 'alice' }];
  assert.equal(findRoutes(params, edges, visits, ['alice'], 'alice', regularKeys).results.length, 0);
});

test('ignoreStampFilter lets an already collected round count (relaxation stage 5)', () => {
  const edges = [edge('1', 'p', 'a'), edge('2', 'a', 'p')];
  const regularKeys = new Map([['a', '1']]);
  const visits = [{ stamp_ID: 'a', createdBy: 'alice' }];
  assert.equal(findRoutes(params, edges, visits, ['alice'], 'alice', regularKeys).results.length, 0);
  const relaxed = findRoutes({ ...params, ignoreStampFilter: true }, edges, visits, ['alice'], 'alice', regularKeys).results;
  assert.equal(relaxed.length, 1);
  // Accepted, but not counted as a missing stamp.
  assert.equal(relaxed[0].matchingStampCount, 0);
});

test('ensureResult defaults to false and must be a boolean', () => {
  assert.equal(validateParameters({ ...params }).ensureResult, false);
  assert.equal(validateParameters({ ...params, ensureResult: true }).ensureResult, true);
  assert.throws(() => validateParameters({ ...params, ensureResult: 'yes' }));
});

test('relaxationStages widens starts and stamps before duration and keeps the caps', () => {
  const stages = relaxationStages({ ...params, maxDuration: 3600, maxDistance: 20000 });
  assert.deepEqual(stages.map((stage) => stage.stage), [1, 3, 4, 4, 5]);
  assert.deepEqual(stages[0].reasons, ['moreParking']);
  assert.equal(stages[0].parkingLimit, 10);
  const farther = stages[1];
  assert.equal(farther.parkingLimit, 20);
  assert.ok(farther.reasons.includes('fartherStart'));
  assert.ok(!farther.reasons.includes('longerDuration'));
  assert.equal(farther.maxDuration, undefined);
  assert.equal(stages[2].maxDuration, 5400);
  assert.equal(stages[3].maxDuration, 7200);
  assert.ok(stages[2].maxDistance >= 200000);
  const safety = stages[4];
  assert.equal(safety.stage, 5);
  assert.equal(safety.parkingLimit, 1);
  assert.equal(safety.ignoreStampFilter, true);
  assert.equal(safety.minStampCount, 1);
  assert.ok(safety.reasons.includes('alreadyStamped'));
});

test('relaxationStages lowers the stamp floor first and skips identical duration steps', () => {
  const stages = relaxationStages({ ...params, maxDuration: 14400, minStampCount: 3 });
  assert.deepEqual(stages.map((stage) => stage.stage), [1, 2, 3, 4, 5]);
  assert.equal(stages[1].minStampCount, 1);
  assert.ok(stages[1].reasons.includes('fewerStamps'));
  assert.ok(stages[2].reasons.includes('fewerStamps'));
  // 14400 * 1.5 already reaches the 6 h cap, so doubling adds no further step.
  assert.equal(stages[3].maxDuration, 21600);
  assert.ok(stages[3].reasons.includes('longerDuration'));
  assert.equal(stages[4].maxDuration, 21600);
});

test('a six hour budget leaves no longer-duration step', () => {
  const stages = relaxationStages({ ...params, maxDuration: 21600 });
  assert.deepEqual(stages.map((stage) => stage.stage), [1, 3, 5]);
  assert.ok(!stages.some((stage) => stage.reasons.includes('longerDuration')));
  assert.equal(stages[2].maxDuration, 21600);
});

test('guests never get the already-stamped safety net', () => {
  const stages = relaxationStages({ ...params }, { guest: true });
  assert.deepEqual(stages.map((stage) => stage.stage), [1, 3, 4, 4]);
});

test('collected stamp ids keep path order, not key catalog order', () => {
  // 'b' carries key '1' and is visited first, while the key map lists 'a' (key '2') first.
  const edges = [
    edge('1', 'p', 'b'),
    edge('2', 'b', 'a'),
    edge('3', 'a', 'p'),
  ];
  const regularKeys = new Map([['a', '2'], ['b', '1']]);
  const [route] = findRoutes(params, edges, [], ['alice'], 'alice', regularKeys).results;
  assert.deepEqual(route.stampIds, ['1', '2']);
  assert.equal(route.stampCount, 2);
  assert.equal(route.matchingStampCount, 2);
});

const spots = Array.from({ length: 20 }, (_, index) => index);
const round = (id, duration, distance = 100) => ({
  id, stampIds: [id], matchingStampCount: 1, duration, distance,
});
// `rounds` maps a parking spot index to the rounds starting there.
const plan = (rounds, overrides = {}) => {
  const searched = [];
  return planRounds({ ...params, ...overrides }, spots, async (_, spot) => {
    searched.push(spot);
    return { results: rounds[spot] ?? [], searchLimited: false };
  }).then((result) => ({ ...result, ids: result.candidates.map((route) => route.id), searched }));
};

test('a short round nearby makes the search try farther starts for the requested time', async () => {
  const result = await plan({ 0: [round('near', 30)], 12: [round('far', 95)] });
  assert.deepEqual(result.ids, ['far', 'near']);
  assert.equal(result.attempt.stage, 3);
  assert.deepEqual(result.attempt.reasons, ['moreParking', 'fartherStart']);
});

test('a longer round from a farther start never replaces a nearby one with the same stamps', async () => {
  const same = { ...round('longer', 99), stampIds: ['near'] };
  const result = await plan({ 0: [round('near', 30)], 12: [same, round('far', 95)] });
  assert.deepEqual(result.ids, ['far', 'near']);
  // The same holds between two farther starts.
  const short = { ...round('short', 60), stampIds: ['far'] };
  const both = await plan({ 0: [round('near', 30)], 12: [short], 13: [round('far', 95)] });
  assert.deepEqual(both.ids, ['short', 'near']);
});

test('every farther round must be worth the trip and the best nearby round stays', async () => {
  const far = ['f1', 'f2', 'f3', 'f4', 'f5'].map((id) => round(id, 99));
  const littleGain = { ...round('more-stamps', 86), matchingStampCount: 2 };
  const result = await plan({ 0: [round('near', 80)], 7: [littleGain, ...far] });
  assert.deepEqual(result.ids, ['f1', 'f2', 'f3', 'f4', 'near']);
});

test('farther starts are not used when the budget is filled without more stamps or little is gained', async () => {
  const far = { 7: [round('far', 99)] };
  const filled = await plan({ ...far, 0: [round('near', 90)] });
  assert.deepEqual([filled.ids, filled.searched.length], [['near'], 10]);
  const distance = await plan({ ...far, 0: [round('near', 50, 900)] });
  assert.deepEqual([distance.ids, distance.searched.length], [['near'], 10]);
  const littleGain = await plan({ 0: [round('near', 80)], 7: [round('far', 88)] });
  assert.deepEqual([littleGain.ids, littleGain.attempt.stage], [['near'], undefined]);
});

test('with a filled budget a farther start needs more new stamps, and most suggestions stay nearby', async () => {
  const richer = (id, duration = 95) => ({ ...round(id, duration), matchingStampCount: 2 });
  const near = ['n1', 'n2', 'n3', 'n4'].map((id) => round(id, 95));
  const result = await plan({ 0: near, 7: [richer('r1'), richer('r2'), richer('r3'), richer('short', 40)] });
  assert.deepEqual(result.ids, ['r1', 'r2', 'n1', 'n2', 'n3']);
  assert.deepEqual(result.attempt.reasons, ['moreParking']);
});

test('a chain of drives counts as one step, like the direct drive that replaces it', () => {
  const [route] = calculate({ allowDriveInRoute: true, maxDepth: 3 }, chained, []);
  assert.deepEqual(route.path.map((leg) => `${leg.fromPoi}>${leg.toPoi}`), ['p>r', 'r>c', 'c>r']);
});

test('steps without a way back in time do not use up the search limit', () => {
  // A dense cluster behind a one-way step has far more paths than the limit allows.
  const edges = [edge('z1', 'p', 'a', 40), edge('z2', 'a', 'p', 50), edge('0', 'p', 'c0', 1)];
  for (let from = 0; from < 10; from++)
    for (let to = 0; to < 10; to++)
      if (from !== to) edges.push(edge(`${from}-${to}`, `c${from}`, `c${to}`, 1));
  const keys = new Map(['a', ...Array.from({ length: 10 }, (_, i) => `c${i}`)].map((id) => [id, id]));
  const result = findRoutes(params, edges, [], ['alice'], 'alice', keys);
  assert.equal(result.searchLimited, false);
  assert.deepEqual(result.results.map((route) => route.id), ['z1;z2']);
});

test('a longer time budget never yields fewer stamps, even when the search is bounded', () => {
  // A 5 x 5 grid of stamps: far more rounds than can be searched completely. The
  // edge IDs lead the first branches into short detours.
  const name = (x, y) => (x === 0 && y === 0 ? 'p' : `s${x}${y}`);
  const edges = [];
  for (let x = 0; x < 5; x++)
    for (let y = 0; y < 5; y++)
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]])
        if (x + dx >= 0 && x + dx < 5 && y + dy >= 0 && y + dy < 5)
          edges.push(edge(`${dx + dy < 0 ? 0 : 1}-${x}${y}${dx}${dy}`, name(x, y), name(x + dx, y + dy)));
  const best = [40, 80, 120, 160].map((maxDuration) => {
    const { results } = findRoutes({ ...params, maxDuration, maxDistance: 10000, maxDepth: 16 },
      edges, [], ['alice'], 'alice', stampKeysFor(edges));
    return results[0].matchingStampCount;
  });
  // A round of n steps on the grid collects at most n - 1 stamps.
  assert.deepEqual(best, [3, 7, 11, 15]);
});

test('further suggestions prefer other stamps over variants of the best round', () => {
  const route = (id, stampIds) => ({
    id, stampIds, matchingStampCount: stampIds.length, duration: 100, distance: 100,
  });
  const routes = [
    route('best', ['a', 'b', 'c', 'd', 'e']),
    route('variant', ['a', 'b', 'c', 'd']),
    route('other', ['x', 'y', 'z']),
  ];
  const ids = (options) => selectRoutes(routes, { maxDuration: 100, ...options }).map((item) => item.id);
  assert.deepEqual(ids(), ['best', 'other', 'variant']);
  // Rounds already on offer count as well and are not repeated.
  assert.deepEqual(ids({ shown: [routes[0]] }), ['other', 'variant']);
});

test('a round over the full distance fills the budget, so its stamps decide', () => {
  const routes = [
    { id: 'slow', stampIds: ['a'], matchingStampCount: 1, duration: 60, distance: 900 },
    { id: 'rich', stampIds: ['b', 'c'], matchingStampCount: 2, duration: 55, distance: 1000 },
  ];
  const ids = (maxDistance) => selectRoutes(routes, { maxDuration: 100, maxDistance }).map((item) => item.id);
  assert.deepEqual(ids(1000), ['rich', 'slow']);
  assert.deepEqual(ids(5000), ['slow', 'rich']);
});

test('one prepared search serves several starts without mixing them', () => {
  const edges = [edge('1', 'p', 'a'), edge('2', 'a', 'p'), edge('3', 'q', 'b'), edge('4', 'b', 'q')];
  const search = createRouteSearch(edges, [], ['alice'], 'alice', stampKeysFor(edges));
  const ids = (startId) => search({ ...params, startId }).results.map((route) => route.id);
  assert.deepEqual([ids('p'), ids('q'), ids('p'), ids('unknown')], [['1;2'], ['3;4'], ['1;2'], []]);
});

// As measured near Eisdorf: one round fills the hour, the others take 25 to 42 minutes.
const loop = (stamp, minutes) => [
  edge(`${stamp}1`, 'p', stamp, minutes * 30),
  edge(`${stamp}2`, stamp, 'p', minutes * 30),
];
const planFrom = async (edges, maxDuration) => (await planRounds({ ...params, maxDuration }, [{ NeighborsID: 'p' }],
  async (search) => findRoutes(search, edges, [], ['alice'], 'alice', stampKeysFor(edges))
)).candidates.map((route) => route.stampIds.join('+'));

test('a short walk with too few filling rounds also offers shorter ones behind them', async () => {
  const edges = [...loop('pond', 59), ...loop('cliff', 42), ...loop('tower', 40), ...loop('hut', 35)];
  assert.deepEqual(await planFrom(edges, 3600), ['pond', 'cliff', 'tower']);
  // Less than half the time is no sensible use of it.
  assert.deepEqual(await planFrom([...loop('pond', 59), ...loop('cliff', 29)], 3600), ['pond']);
  // Neither is a part of a round that is already on offer.
  const part = [...loop('cliff', 42), edge('x', 'cliff', 'pond', 600), edge('y', 'pond', 'p', 1500)];
  assert.deepEqual(await planFrom(part, 3600), ['cliff+pond']);
});

test('enough filling rounds, longer walks and missing rounds get no shorter suggestions', async () => {
  const enough = [...loop('a', 59), ...loop('b', 58), ...loop('c', 57), ...loop('short', 42)];
  assert.deepEqual(await planFrom(enough, 3600), ['a', 'b', 'c']);
  assert.deepEqual(await planFrom([...loop('long', 119), ...loop('short', 84)], 7200), ['long']);
  assert.deepEqual(await planFrom(loop('far', 61), 3600), []);
});

test('shorter rounds never cost a request for a direct drive', async () => {
  const edges = [...loop('pond', 59), drive('1', 'p', 'q', 60), drive('2', 'q', 'r', 60),
    edge('3', 'r', 'cliff', 1200), edge('4', 'cliff', 'r', 1200, { toPoiType: 'parking' })];
  const result = await planDrives(edges, { 'p>r': 60 }, { maxDuration: 3600 });
  assert.deepEqual([result.ids, result.calls], [['pond1;pond2'], []]);
});

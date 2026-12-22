const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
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
  // The same stamps on a round that uses more of the time budget win.
  assert.equal(selected[0].id, 'detour');
  assert.equal(new Set(selected.map((item) => item.stampIds.join())).size, 5);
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
const routeIds = (edges, overrides = {}) =>
  calculate({ allowDriveInRoute: true, ...overrides }, edges, []).map((route) => route.id);

test('two drives in a row are never suggested, not even at the start', () => {
  const edges = [
    drive('1', 'p', 'q'),
    drive('2', 'q', 'r'),
    edge('3', 'r', 'c'),
    edge('4', 'c', 'r', 10, { toPoiType: 'parking' }),
  ];
  // r is only reachable through q, so its stamp is left out on purpose.
  assert.deepEqual(routeIds(edges), []);
  // The same after a hike.
  const hike = [edge('5', 'p', 'a'), edge('6', 'a', 'p')];
  assert.deepEqual(routeIds([...edges, ...hike]), ['5;6']);
  // A stored direct drive makes the target available again.
  assert.deepEqual(routeIds([...edges, drive('7', 'p', 'r')]), ['7;3;4']);
});

test('a further drive is allowed after every hike', () => {
  const edges = [
    drive('1', 'p', 'q'),
    edge('2', 'q', 'a'),
    edge('3', 'a', 'q'),
    drive('4', 'q', 'r'),
    edge('5', 'r', 'b'),
    edge('6', 'b', 'r', 10, { toPoiType: 'parking' }),
  ];
  assert.deepEqual(routeIds(edges, { maxDuration: 50 }), ['1;2;3;4;5;6']);
});

test('relaxation stages do not bring chained drives back', async () => {
  const edges = [
    drive('1', 'p', 'q'),
    drive('2', 'q', 'r'),
    edge('3', 'r', 'c'),
    edge('4', 'c', 'r', 10, { toPoiType: 'parking' }),
  ];
  const stages = [];
  const { candidates } = await planRounds(
    { ...params, allowDriveInRoute: true, ensureResult: true, minStampCount: 2 },
    [{ NeighborsID: 'p' }],
    async (searchParams, spot) => {
      stages.push(searchParams.stage);
      return findRoutes({ ...searchParams, startId: spot.NeighborsID }, edges, [],
        ['alice'], 'alice', stampKeysFor(edges));
    }
  );
  assert.deepEqual(stages, [undefined, 1, 2, 3, 4, 4, 5]);
  assert.deepEqual(candidates, []);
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

test('every farther round must be worth the trip and the best nearby round stays', async () => {
  const far = ['f1', 'f2', 'f3', 'f4', 'f5'].map((id) => round(id, 99));
  const littleGain = { ...round('more-stamps', 86), matchingStampCount: 2 };
  const result = await plan({ 0: [round('near', 80)], 7: [littleGain, ...far] });
  assert.deepEqual(result.ids, ['f1', 'f2', 'f3', 'f4', 'near']);
});

test('farther starts are not used when the time is filled, the distance is used up or little is gained', async () => {
  const far = { 7: [round('far', 99)] };
  const filled = await plan({ ...far, 0: [round('near', 90)] });
  assert.deepEqual([filled.ids, filled.searched.length], [['near'], 5]);
  const distance = await plan({ ...far, 0: [round('near', 50, 900)] });
  assert.deepEqual([distance.ids, distance.searched.length], [['near'], 5]);
  const littleGain = await plan({ 0: [round('near', 80)], 7: [round('far', 88)] });
  assert.deepEqual([littleGain.ids, littleGain.attempt.stage], [['near'], undefined]);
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

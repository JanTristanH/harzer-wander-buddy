// Benchmark for srv/tour-automation.js findRoutes on the real seed graph (db.sqlite).
// Measures runtime, search limit and result quality per scenario; --json for diffs.
// Usage: node benchmark/route-search.js [--runs 3] [--json] [--module <path>]
// Requires node:sqlite (Node >= 22.13 or >= 23; older Node needs --experimental-sqlite).
let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  console.error('node:sqlite unavailable — run with Node >= 22.13 or pass --experimental-sqlite.');
  process.exit(1);
}
const path = require('node:path');

const modulePath = (() => {
  const i = process.argv.indexOf('--module');
  return i > -1 ? path.resolve(process.argv[i + 1]) : '../srv/tour-automation';
})();
const runs = (() => {
  const i = process.argv.indexOf('--runs');
  return i > -1 ? Number(process.argv[i + 1]) : 3;
})();
const { findRoutes, selectRoutes } = require(modulePath);

function loadGraph() {
  const db = new DatabaseSync(path.join(__dirname, '..', 'db.sqlite'), { readOnly: true });
  // Same joins as the api.typedTravelTimes view: only edges ending at parking or stamp.
  const edges = db.prepare(`
    SELECT tt.ID, tt.fromPoi, tt.toPoi, tt.durationSeconds, tt.distanceMeters, tt.travelMode,
      CASE WHEN p.ID IS NOT NULL THEN 'parking' ELSE 'stamp' END AS toPoiType
    FROM hwb_db_TravelTimes tt
    LEFT JOIN hwb_db_ParkingSpots p ON tt.toPoi = p.ID
    LEFT JOIN hwb_db_Stampboxes s ON tt.toPoi = s.ID
    WHERE p.ID IS NOT NULL OR s.ID IS NOT NULL
  `).all();
  const stamps = db.prepare('SELECT ID, number FROM hwb_db_Stampboxes').all()
    .map((s) => ({ ID: s.ID, number: s.number, stampType: 'regular', catalogKey: '' }));
  const parkings = db.prepare('SELECT ID FROM hwb_db_ParkingSpots').all().map((r) => r.ID);
  db.close();
  // Production regular stamp keys: number 1..222, not special.
  const regularKeys = new Map(stamps
    .map((s) => [s.ID, /^\d+$/.test(String(s.number ?? '').trim()) && Number(s.number) >= 1 && Number(s.number) <= 222
      ? String(Number(s.number)) : null])
    .filter(([, key]) => key));
  return { edges, regularKeys, parkings };
}

const baseParams = {
  maxDistance: 20000,
  maxDepth: 12,
  minStampCount: 1,
  allowDriveInRoute: false,
  groupMode: 'missing_any',
  latitudeStart: '51.8',
  longitudeStart: '10.6',
};

function scenarios(graph) {
  const list = [];
  for (const maxDuration of [7200, 10800, 14400]) {
    for (const allowDriveInRoute of [false, true]) {
      list.push({
        name: `solo ${maxDuration / 3600}h${allowDriveInRoute ? ' drive' : ''}`,
        params: { ...baseParams, maxDuration, allowDriveInRoute },
        startId: graph.parkings[0],
      });
    }
  }
  // Production simulation: planHikingRoutes loops over up to five parking starts.
  list.push({
    name: 'prod-sim 3h (5 starts)',
    params: { ...baseParams, maxDuration: 10800 },
    startId: null,
    starts: graph.parkings.slice(0, 5),
  });
  return list;
}

function runScenario(scenario, graph) {
  const timings = [];
  let last;
  for (let i = 0; i < runs; i++) {
    const started = process.hrtime.bigint();
    if (scenario.starts) {
      // Mirrors planHikingRoutes: per-start search, then one global selection.
      let candidates = [];
      let searchLimited = false;
      for (const startId of scenario.starts) {
        const result = findRoutes(
          { ...scenario.params, startId },
          graph.edges, [], ['user1'], 'user1', graph.regularKeys
        );
        candidates.push(...result.results);
        searchLimited ||= result.searchLimited;
      }
      last = { results: selectRoutes(candidates, { maxDuration: scenario.params.maxDuration }), searchLimited };
    } else {
      last = findRoutes(
        { ...scenario.params, startId: scenario.startId },
        graph.edges, [], ['user1'], 'user1', graph.regularKeys
      );
    }
    timings.push(Number(process.hrtime.bigint() - started) / 1e6);
  }
  timings.sort((a, b) => a - b);
  const { results, searchLimited } = last;
  const fill = results.length
    ? results.reduce((sum, r) => sum + Math.min(1, r.duration / scenario.params.maxDuration), 0) / results.length
    : 0;
  return {
    name: scenario.name,
    medianMs: Math.round(timings[Math.floor(timings.length / 2)]),
    minMs: Math.round(timings[0]),
    maxMs: Math.round(timings[timings.length - 1]),
    searchLimited,
    routeCount: results.length,
    stampsTotal: results.reduce((sum, r) => sum + r.matchingStampCount, 0),
    bestStamps: Math.max(0, ...results.map((r) => r.matchingStampCount)),
    avgBudgetFill: Math.round(fill * 100) / 100,
    fingerprint: results.map((r) => [r.id, r.matchingStampCount, r.duration, r.distance]),
  };
}

const graph = loadGraph();
console.error(`graph: ${graph.edges.length} edges, ${graph.regularKeys.size} regular stamps, ${graph.parkings.length} parking spots, node ${process.version}`);
const rows = scenarios(graph).map((scenario) => runScenario(scenario, graph));
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows, null, 1));
} else {
  console.table(rows.map(({ fingerprint, ...row }) => row));
}

// Broad quality and runtime check for the whole planner (planRounds + findRoutes)
// on the real seed graph, with the parameters the app sends.
// Usage: node benchmark/route-quality.js [--module <path>] [--json] [--step 8] [--max-km 20] [--depth 24] [--min-stamps 1]
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

const option = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const { createRouteSearch, findRoutes, planRounds, FARTHER_PARKING_LIMIT } =
  require(option('--module') ? path.resolve(option('--module')) : '../srv/tour-automation');
const { createRules, RULES } = require('./route-rules');
const step = Number(option('--step') ?? 8);
const maxDistance = Number(option('--max-km') ?? 20) * 1000;
const maxDepth = Number(option('--depth') ?? 24);
const minStampCount = Number(option('--min-stamps') ?? 1);

const db = new DatabaseSync(path.join(__dirname, '..', 'db.sqlite'), { readOnly: true });
const edges = db.prepare(`
  SELECT tt.ID, tt.fromPoi, tt.toPoi, tt.durationSeconds, tt.distanceMeters, tt.travelMode,
    CASE WHEN p.ID IS NOT NULL THEN 'parking' ELSE 'stamp' END AS toPoiType
  FROM hwb_db_TravelTimes tt
  LEFT JOIN hwb_db_ParkingSpots p ON tt.toPoi = p.ID
  LEFT JOIN hwb_db_Stampboxes s ON tt.toPoi = s.ID
  WHERE p.ID IS NOT NULL OR s.ID IS NOT NULL
`).all();
const regularKeys = new Map(db.prepare("SELECT ID, number FROM hwb_db_Stampboxes WHERE stampType = 'regular'").all()
  .map((stamp) => [stamp.ID, String(Number(stamp.number))]));
const parkings = db.prepare('SELECT ID, latitude, longitude FROM hwb_db_ParkingSpots ORDER BY ID').all()
  .map((spot) => ({ NeighborsID: spot.ID, latitude: Number(spot.latitude), longitude: Number(spot.longitude) }));
db.close();

const meters = (a, b) => {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  return Math.hypot(x, (b.latitude - a.latitude) * rad) * 6371000;
};
const spotById = new Map(parkings.map((spot) => [spot.NeighborsID, spot]));
const storedDrives = new Map(edges.filter((edge) => edge.travelMode === 'drive' && edge.durationSeconds > 0)
  .map((edge) => [`${edge.fromPoi}>${edge.toPoi}`, edge]));
let requests = 0;
// Stands in for Google: 1.4 times the beeline at 45 km/h.
async function directDrive({ fromPoi, toPoi, toPoiType, name }) {
  const stored = storedDrives.get(`${fromPoi}>${toPoi}`);
  if (stored) return stored;
  // The service stops asking after ten new drives per search.
  if (requests >= 10) return null;
  requests += 1;
  const distanceMeters = Math.round(meters(spotById.get(fromPoi), spotById.get(toPoi)) * 1.4);
  return { ID: `new:${fromPoi}>${toPoi}`, fromPoi, toPoi, toPoiType, name, travelMode: 'drive',
    distanceMeters, durationSeconds: Math.max(60, Math.round(distanceMeters / 12.5)) };
}

const check = createRules(edges, regularKeys);
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
const round = (value, digits = 2) => Number(value.toFixed(digits));

function measure(route) {
  const walked = new Set();
  let repeated = 0;
  let walking = 0;
  for (const leg of route.path) {
    if (leg.travelMode === 'drive') continue;
    walking += Number(leg.durationSeconds);
    const key = [leg.fromPoi, leg.toPoi].sort().join('|');
    if (walked.has(key)) repeated += Number(leg.durationSeconds);
    walked.add(key);
  }
  return { repeated: repeated / (walking || 1), walking };
}

async function run(name, overrides, stampings) {
  const starts = parkings.filter((_, index) => index % step === 0);
  const rows = [];
  const collected = new Set(stampings.map((visit) => regularKeys.get(visit.stamp_ID)));
  const missing = new Set([...regularKeys.values()].filter((key) => !collected.has(key)));
  for (const start of starts) {
    const parking = parkings.slice().sort((a, b) => meters(start, a) - meters(start, b)).slice(0, FARTHER_PARKING_LIMIT);
    const params = { maxDepth, maxDistance, minStampCount, allowDriveInRoute: false,
      groupMode: 'missing_any', ...overrides };
    requests = 0;
    const began = performance.now();
    // Older versions prepare the graph for every start.
    const searchFrom = createRouteSearch?.(edges, stampings, ['u'], 'u', regularKeys) ??
      ((search) => findRoutes(search, edges, stampings, ['u'], 'u', regularKeys));
    const { candidates, attempt, searchLimited } = await planRounds(params, parking,
      async (search, spot) => searchFrom({ ...search, startId: spot.NeighborsID }),
      { directDrive });
    const ms = performance.now() - began;
    const sets = candidates.map((route) => new Set(route.stampIds));
    const overlaps = sets.flatMap((a, i) => sets.slice(i + 1).map((b) =>
      [...a].filter((id) => b.has(id)).length / new Set([...a, ...b]).size));
    const measured = candidates.map(measure);
    rows.push({
      ms, searchLimited, requests,
      count: candidates.length,
      best: Math.max(0, ...candidates.map((route) => route.matchingStampCount)),
      first: candidates[0]?.matchingStampCount ?? 0,
      avg: mean(candidates.map((route) => route.matchingStampCount)),
      union: new Set(candidates.flatMap((route) => route.stampIds
        .filter((id) => missing.has(id)))).size,
      broken: check(candidates, { missing, maxDuration: params.maxDuration,
        starts: parking.slice(0, attempt.stage >= 3 ? 20 : 10).map((spot) => spot.NeighborsID) }),
      overlap: overlaps.length ? mean(overlaps) : null,
      repeated: candidates.length ? mean(measured.map((entry) => entry.repeated)) : null,
      walkShare: candidates.length ? mean(measured.map((entry, i) => entry.walking / candidates[i].duration)) : null,
      stage: attempt.stage ?? 0,
      wider: attempt.stage ? 1 : 0,
      fill: candidates.length ? candidates[0].duration / params.maxDuration : 0,
      valid: candidates.every((route) => route.duration <= params.maxDuration && route.distance <= params.maxDistance
        && route.path.length <= params.maxDepth && new Set(route.path.map((leg) => leg.ID)).size === route.path.length),
    });
  }
  const times = rows.map((row) => row.ms).sort((a, b) => a - b);
  const known = (key) => rows.map((row) => row[key]).filter((value) => value !== null);
  return {
    name,
    firstPerStart: known('first'),
    routesPerStart: known('count'),
    stagePerStart: known('stage'),
    medianMs: round(times[Math.floor(times.length / 2)], 1),
    p95Ms: round(times[Math.floor(times.length * 0.95)], 1),
    limited: round(mean(rows.map((row) => Number(row.searchLimited)))),
    requests: round(mean(known('requests')), 1),
    empty: rows.filter((row) => !row.count).length,
    routes: round(mean(known('count')), 1),
    first: round(mean(known('first'))),
    best: round(mean(known('best'))),
    avg: round(mean(known('avg'))),
    union: round(mean(known('union'))),
    overlap: round(mean(known('overlap'))),
    repeated: round(mean(known('repeated'))),
    walkShare: round(mean(known('walkShare'))),
    wider: round(mean(known('wider'))),
    fill: round(mean(known('fill'))),
    valid: rows.every((row) => row.valid),
    // Suggestions that break a rule, see route-rules.js.
    ...Object.fromEntries(RULES.map((rule) =>
      [rule, rows.reduce((sum, row) => sum + row.broken.filter((entry) => entry.rule === rule).length, 0)])),
  };
}

(async () => {
  // Every second stamp collected: the usual case for people who already hike.
  const half = [...regularKeys].filter(([, key]) => Number(key) % 2).map(([stamp_ID]) => ({ stamp_ID, createdBy: 'u' }));
  const table = [];
  for (const allowDriveInRoute of [false, true])
    for (const hours of [1, 2, 3, 4, 6, 8])
      for (const [label, visits] of [['new', []], ['half', half]])
        table.push(await run(`${hours}h ${allowDriveInRoute ? 'drive' : 'walk'} ${label}`,
          { maxDuration: hours * 3600, allowDriveInRoute }, visits));
  console.error(`${edges.length} edges, node ${process.version}`);
  if (process.argv.includes('--json')) console.log(JSON.stringify(table, null, 1));
  else console.table(table.map(({ firstPerStart, routesPerStart, stagePerStart, ...row }) => row));
})();

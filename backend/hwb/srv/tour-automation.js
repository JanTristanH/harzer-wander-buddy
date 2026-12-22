// Pure route search: the service loads data and enriches the selected routes.
const MAX_SEARCH_STATES = 100000;
const { createTourPreview } = require('./tour-preview');

// A suggestion should fill the walking time the user asked for. Routes below
// this share of the budget only appear when no route reaches it.
const MIN_BUDGET_SHARE = 0.85;
// A farther start must gain at least this much to be worth the trip.
const MIN_WIDER_GAIN_SHARE = 0.1;

// Relaxation ladder for `ensureResult` requests. Farther starts come before
// longer durations and the start distance has no upper bound (decided
// 21.12.2026). Guests never count collected stamps, so they get no
// `alreadyStamped` reason.
const MAX_RELAXED_DURATION = 6 * 60 * 60;
const MAX_RELAXED_DISTANCE = 200000;
// Nearest parking spots a round may start from without relaxation.
const START_PARKING_LIMIT = 5;
const MORE_PARKING_LIMIT = 10;
const FARTHER_PARKING_LIMIT = 20;
// Farther starts tried when the nearest rounds leave the time budget unused.
const WIDER_STARTS = [
  { stage: 1, reasons: ['moreParking'], parkingLimit: MORE_PARKING_LIMIT },
  { stage: 3, reasons: ['moreParking', 'fartherStart'], parkingLimit: FARTHER_PARKING_LIMIT },
];

function compareRoutes(a, b) {
  return (
    b.matchingStampCount - a.matchingStampCount ||
    b.duration - a.duration ||
    a.distance - b.distance ||
    a.id.localeCompare(b.id)
  );
}

// Without a round that fills the budget, the longest rounds come first.
function compareShortRoutes(a, b) {
  return b.duration - a.duration || compareRoutes(a, b);
}

function selectRoutes(routes, { maxDuration, limit = 5 } = {}) {
  const minDuration = maxDuration ? maxDuration * MIN_BUDGET_SHARE : 0;
  const filling = routes.filter((route) => route.duration >= minDuration);
  const seen = new Set();
  return [...(filling.length ? filling : routes)]
    .sort(filling.length ? compareRoutes : compareShortRoutes)
    .filter((route) => {
      const key = route.stampIds.slice().sort().join(';');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

function findRoutes(params, edges, stampings, groupUserIds, currentUserId, regularKeys) {
  const stampedBy = new Map();
  for (const stamping of stampings) {
    const key = regularKeys.get(stamping.stamp_ID);
    if (!key) continue;
    if (!stampedBy.has(key)) stampedBy.set(key, new Set());
    stampedBy.get(key).add(stamping.createdBy);
  }
  const isMatching = (id) =>
    params.groupMode === 'missing_all'
      ? groupUserIds.every((userId) => !stampedBy.get(id)?.has(userId))
      : groupUserIds.some((userId) => !stampedBy.get(id)?.has(userId));

  // Stamp keys become bits: one shared mask with undo replaces a Set copy per step.
  const keyBit = new Map();
  for (const key of regularKeys.values())
    if (!keyBit.has(key)) keyBit.set(key, keyBit.size);
  const keyByBit = [...keyBit.keys()];
  const matchable = new Uint8Array(keyByBit.length);
  for (const [key, bit] of keyBit) matchable[bit] = isMatching(key) ? 1 : 0;
  const adjacent = new Map();
  for (let index = 0; index < edges.length; index++) {
    const edge = edges[index];
    const duration = Number(edge.durationSeconds);
    const distance = Number(edge.distanceMeters);
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      !Number.isFinite(distance) ||
      distance < 0
    )
      continue;
    if (!['walk', 'drive'].includes(edge.travelMode)) continue;
    if (!adjacent.has(edge.fromPoi)) adjacent.set(edge.fromPoi, []);
    const stampKey = edge.toPoiType === 'stamp' ? regularKeys.get(edge.toPoi) : undefined;
    adjacent.get(edge.fromPoi).push({
      index,
      edge,
      duration,
      distance,
      drive: edge.travelMode === 'drive',
      toParking: edge.toPoiType === 'parking',
      stampBit: stampKey ? keyBit.get(stampKey) : -1,
    });
  }
  // Skipping steps that cannot get back in time keeps the state limit for real
  // rounds. With car legs the car moves, so there is no fixed way back.
  const returnTimes = params.allowDriveInRoute
    ? null
    : shortestReturnTimes(adjacent, params.startId);
  // Stable traversal makes ties and the bounded search reproducible.
  for (const neighbors of adjacent.values())
    neighbors.sort((a, b) => String(a.edge.ID).localeCompare(String(b.edge.ID)));

  let states = 0;
  let searchLimited = false;
  const routes = [];
  const usedEdges = new Uint8Array(edges.length);
  const mask = new Uint32Array(Math.max(1, Math.ceil(keyByBit.length / 32)));
  function visit(poi, car, path, duration, distance, stampCount, matchCount) {
    if (++states > MAX_SEARCH_STATES) {
      searchLimited = true;
      return;
    }
    // A round ends on foot at its car; a final drive alone would only pad the time.
    if (path.length && poi === car && stampCount && !path[path.length - 1].drive) {
      // Relaxation stage 5 also accepts collected stamps, so a round remains when
      // everything nearby is stamped; the count still only names missing ones.
      if (params.ignoreStampFilter || matchCount >= params.minStampCount) {
        // Path order reproduces the original Set insertion order of collected keys.
        const ids = [];
        const seen = new Set();
        for (const step of path) {
          if (step.stampBit < 0) continue;
          const key = keyByBit[step.stampBit];
          if (!seen.has(key)) {
            seen.add(key);
            ids.push(key);
          }
        }
        routes.push({
          id: path.map((step) => step.edge.ID).join(';'),
          stampIds: ids,
          stampCount,
          matchingStampCount: matchCount,
          newStampCountForUser: ids.filter(
            (id) => !stampedBy.get(id)?.has(currentUserId)
          ).length,
          groupSize: groupUserIds.length,
          AverageGroupStampings:
            Math.round(
              (ids.reduce(
                (sum, id) =>
                  sum +
                  groupUserIds.filter((userId) =>
                    stampedBy.get(id)?.has(userId)
                  ).length,
                0
              ) /
                groupUserIds.length) *
                100
            ) / 100,
          duration,
          distance,
          path: path.map((step) => step.edge),
        });
      }
      // Each hike ends at its car. Multi-parking tours may drive on from here.
      if (!params.allowDriveInRoute) return;
    }
    if (path.length >= params.maxDepth || searchLimited) return;
    for (const step of adjacent.get(poi) || []) {
      if (usedEdges[step.index]) continue;
      if (step.drive && (!params.allowDriveInRoute || poi !== car || !step.toParking))
        continue;
      // Drives may be chained here; planRounds replaces each chain by one direct
      // drive. Coming back to a parking spot of the same chain is no drive at all.
      if (step.drive && revisitsParking(path, step)) continue;
      const nextDuration = duration + step.duration;
      const nextDistance = distance + (step.drive ? 0 : step.distance);
      if (
        nextDuration + (returnTimes ? returnTimes.get(step.edge.toPoi) ?? Infinity : 0) >
          params.maxDuration ||
        nextDistance > params.maxDistance
      )
        continue;
      let addedBit = -1;
      let nextStampCount = stampCount;
      let nextMatchCount = matchCount;
      if (step.stampBit >= 0) {
        const word = step.stampBit >> 5;
        const bit = 1 << (step.stampBit & 31);
        if ((mask[word] & bit) === 0) {
          mask[word] |= bit;
          addedBit = step.stampBit;
          nextStampCount = stampCount + 1;
          if (matchable[step.stampBit]) nextMatchCount = matchCount + 1;
        }
      }
      usedEdges[step.index] = 1;
      path.push(step);
      visit(
        step.edge.toPoi,
        step.drive ? step.edge.toPoi : car,
        path,
        nextDuration,
        nextDistance,
        nextStampCount,
        nextMatchCount
      );
      path.pop();
      usedEdges[step.index] = 0;
      if (addedBit >= 0) {
        const word = addedBit >> 5;
        mask[word] &= ~(1 << (addedBit & 31));
      }
      if (searchLimited) break;
    }
  }
  visit(params.startId, params.startId, [], 0, 0, 0, 0);
  const target = { maxDuration: params.targetDuration ?? params.maxDuration };
  if (!params.allowDriveInRoute) return { results: selectRoutes(routes, target), searchLimited };
  const merged = mergeDriveChains(routes);
  const results = selectRoutes(merged, target);
  // Rounds without an open drive stay available in case a direct drive fails.
  const ready = selectRoutes(merged.filter((route) => !route.openDrives), target);
  return { results: [...new Set([...results, ...ready])], searchLimited };
}

function revisitsParking(path, step) {
  if (step.edge.fromPoi === step.edge.toPoi) return true;
  for (let i = path.length - 1; i >= 0 && path[i].drive; i--)
    if (path[i].edge.fromPoi === step.edge.toPoi) return true;
  return false;
}

const drivePair = (leg) => `${leg.fromPoi}>${leg.toPoi}`;
const sumDuration = (path) => path.reduce((sum, leg) => sum + Number(leg.durationSeconds), 0);

// Turns consecutive drives into one open leg from the first to the last parking
// spot. Rounds that only differ in how they get there are the same round: one
// with a stored direct drive wins, otherwise the shortest chain, whose duration
// is the best estimate until the direct drive is known.
function mergeDriveChains(routes) {
  const rounds = new Map();
  for (const route of routes) {
    const path = [];
    let openDrives = false;
    for (const edge of route.path) {
      const previous = path[path.length - 1];
      if (edge.travelMode === 'drive' && previous?.travelMode === 'drive') {
        openDrives = true;
        path[path.length - 1] = {
          open: true,
          fromPoi: previous.fromPoi,
          toPoi: edge.toPoi,
          toPoiType: edge.toPoiType,
          name: edge.name,
          travelMode: 'drive',
          durationSeconds: Number(previous.durationSeconds) + Number(edge.durationSeconds),
        };
      } else path.push(edge);
    }
    const pairs = path.filter((leg) => leg.travelMode === 'drive').map(drivePair);
    // The same direct drive twice would be one segment twice, which cannot be saved.
    if (openDrives && new Set(pairs).size !== pairs.length) continue;
    const key = path.map((leg) => (leg.travelMode === 'drive' ? drivePair(leg) : leg.ID)).join(';');
    const known = rounds.get(key);
    if (
      known &&
      (known.openDrives !== openDrives ? openDrives : known.duration <= route.duration)
    )
      continue;
    rounds.set(key, openDrives ? { ...route, id: key, path, openDrives } : { ...route, openDrives });
  }
  return [...rounds.values()];
}

// Shortest walking time from every point back to the start.
function shortestReturnTimes(adjacent, startId) {
  const incoming = new Map();
  for (const [from, steps] of adjacent)
    for (const step of steps) {
      if (step.drive) continue;
      if (!incoming.has(step.edge.toPoi)) incoming.set(step.edge.toPoi, []);
      incoming.get(step.edge.toPoi).push({ from, duration: step.duration });
    }
  const times = new Map([[startId, 0]]);
  const queue = [startId];
  // Points whose time improves are queued again until nothing changes.
  for (let i = 0; i < queue.length; i++)
    for (const { from, duration } of incoming.get(queue[i]) || []) {
      const time = times.get(queue[i]) + duration;
      if (time < (times.get(from) ?? Infinity)) {
        times.set(from, time);
        queue.push(from);
      }
    }
  return times;
}

// Runs `search(params, parkingSpot)` over the nearest parking spots. If the
// rounds found leave much of the requested time unused, farther spots get a
// chance too. With ensureResult, relaxation stages follow while nothing is found.
// `directDrive(leg)` calculates the drive that replaces a chain and returns null if
// there is none. It runs only for selected rounds and once per directed pair.
async function planRounds(params, parking, search, { guest, directDrive = async () => null } = {}) {
  const drives = new Map();
  const getDrive = (leg) => {
    const pair = drivePair(leg);
    if (!drives.has(pair)) drives.set(pair, directDrive(leg));
    return drives.get(pair);
  };
  const attempts = [{}, ...(params.ensureResult ? relaxationStages(params, { guest }) : [])];
  // Relaxed stages may allow more time; the goal stays the requested one.
  const targetDuration = params.maxDuration;
  let searchLimited = false;
  for (const attempt of attempts) {
    const found = [];
    let searched = 0;
    const searchUpTo = async (limit) => {
      for (const spot of parking.slice(searched, limit)) {
        const result = await search({ ...params, ...attempt, targetDuration }, spot);
        found.push(...result.results);
        searchLimited ||= result.searchLimited;
      }
      searched = limit;
    };
    // Open rounds become final rounds, or null when a drive is missing or too long.
    const finished = new Map();
    const finish = async (route) => {
      const path = await Promise.all(route.path.map((leg) => (leg.open ? getDrive(leg) : leg)));
      const duration = path.every(Boolean) ? sumDuration(path) : Infinity;
      finished.set(route, duration > (attempt.maxDuration ?? params.maxDuration)
        ? null
        : { ...route, id: path.map((leg) => leg.ID).join(';'), path, duration, openDrives: false });
    };
    // Real durations change the ranking, so select again until no round is open.
    const select = async (pool, limit, minDuration = 0) => {
      for (;;) {
        const routes = pool
          .map((route) => (finished.has(route) ? finished.get(route) : route))
          .filter((route) => route && route.duration >= minDuration);
        const selected = selectRoutes(routes, { maxDuration: targetDuration, limit });
        const open = selected.filter((route) => route.openDrives);
        if (!open.length) return selected;
        await Promise.all(open.map(finish));
      }
    };
    await searchUpTo(attempt.parkingLimit ?? START_PARKING_LIMIT);
    const nearby = found.slice();
    // The best round alone decides about farther starts; the others follow at the end.
    let [best] = await select(nearby, 1);
    if (!best) continue;
    let selectFarther = async () => [];
    let used = attempt;
    for (const wider of WIDER_STARTS) {
      if (attempt.ignoreStampFilter || searched >= wider.parkingLimit) continue;
      // When the walking distance is the limit, other starts cannot help.
      if (
        best.duration >= targetDuration * MIN_BUDGET_SHARE ||
        best.distance >= params.maxDistance * MIN_BUDGET_SHARE
      )
        break;
      await searchUpTo(wider.parkingLimit);
      const minDuration = best.duration + targetDuration * MIN_WIDER_GAIN_SHARE;
      const pool = found.slice();
      const [farther] = await select(pool, 1, minDuration);
      if (!farther) continue;
      best = farther;
      selectFarther = () => select(pool, 4, minDuration);
      used = {
        ...attempt,
        stage: Math.max(attempt.stage ?? 0, wider.stage),
        reasons: [...new Set([...wider.reasons, ...(attempt.reasons ?? [])])],
      };
    }
    // The best round nearby always stays available after the longer ones.
    const farther = await selectFarther();
    const candidates = [...farther, ...await select(nearby, 5 - farther.length)];
    return { candidates, attempt: used, searchLimited };
  }
  return { candidates: [], attempt: {}, searchLimited };
}

// Parameter ladder for `ensureResult` requests: each stage runs only when the
// previous one found no rounds, overrides accumulate, and `reasons` lists what
// changed against the original request. Decided 21.12.2026: farther starts
// come before longer durations, and the start distance has no upper bound.
function relaxationStages(params, { guest } = {}) {
  const relaxedStamps = params.minStampCount > 1;
  const stampFloor = relaxedStamps ? { minStampCount: 1 } : {};
  const stampReason = relaxedStamps ? ['fewerStamps'] : [];
  // Stage 4 grows the time budget by half, then doubles it, capped at 6 h,
  // and lifts the walking distance with it.
  const duration15 = Math.min(Math.round(params.maxDuration * 1.5), MAX_RELAXED_DURATION);
  const doubled = Math.min(params.maxDuration * 2, MAX_RELAXED_DURATION);
  const farther = {
    parkingLimit: FARTHER_PARKING_LIMIT,
    maxDistance: Math.max(params.maxDistance, MAX_RELAXED_DISTANCE),
    ...stampFloor,
  };
  const stages = [
    // 1: more nearby starts, everything else unchanged.
    { stage: 1, reasons: ['moreParking'], parkingLimit: MORE_PARKING_LIMIT },
    // 2: fewer stamps required; a nearby round beats a stamp hunt far away.
    ...(relaxedStamps
      ? [{ stage: 2, reasons: ['moreParking', 'fewerStamps'], parkingLimit: MORE_PARKING_LIMIT, minStampCount: 1 }]
      : []),
    // 3: search farther away with more start spots and the lifted walking
    // distance of the decision above, keeping the desired duration.
    { stage: 3, reasons: ['moreParking', 'fartherStart', ...stampReason], ...farther },
  ];
  const longerReasons = ['moreParking', 'fartherStart', 'longerDuration', ...stampReason];
  if (duration15 > params.maxDuration)
    stages.push({ stage: 4, reasons: longerReasons, ...farther, maxDuration: duration15 });
  if (doubled > duration15 && doubled > params.maxDuration)
    stages.push({ stage: 4, reasons: longerReasons, ...farther, maxDuration: doubled });
  if (!guest) {
    // 5: safety net at the closest start; collected stamps are fine too, so a
    // round remains when everything nearby is already stamped.
    const safetyDuration = Math.max(doubled, params.maxDuration);
    stages.push({
      stage: 5,
      reasons: ['alreadyStamped', ...(safetyDuration > params.maxDuration ? ['longerDuration'] : []), ...stampReason],
      parkingLimit: 1,
      maxDuration: safetyDuration,
      maxDistance: Math.max(params.maxDistance, MAX_RELAXED_DISTANCE),
      minStampCount: 1,
      ignoreStampFilter: true,
    });
  }
  return stages;
}

function validateParameters(data) {
  const params = {
    ...data,
    maxDepth: data.maxDepth ?? 12,
    maxDistance: data.maxDistance ?? 50000,
    minStampCount: data.minStampCount ?? 1,
    allowDriveInRoute: data.allowDriveInRoute ?? false,
    groupMode: data.groupMode ?? 'missing_any',
    ensureResult: data.ensureResult ?? false,
  };
  const ranges = {
    maxDepth: [2, 24],
    maxDuration: [60, 86400],
    maxDistance: [1, 200000],
    minStampCount: [1, 222],
  };
  for (const [key, [min, max]] of Object.entries(ranges)) {
    if (
      !Number.isInteger(params[key]) ||
      params[key] < min ||
      params[key] > max
    ) {
      throw new Error(`${key} must be an integer between ${min} and ${max}.`);
    }
  }
  for (const [key, max] of [
    ['latitudeStart', 90],
    ['longitudeStart', 180],
  ]) {
    if (
      params[key] == null ||
      String(params[key]).trim() === '' ||
      !Number.isFinite(Number(params[key])) ||
      Math.abs(Number(params[key])) > max
    ) {
      throw new Error(`${key} must be a valid coordinate.`);
    }
  }
  if (!['missing_all', 'missing_any'].includes(params.groupMode))
    throw new Error('Unknown groupMode.');
  if (typeof params.allowDriveInRoute !== 'boolean')
    throw new Error('allowDriveInRoute must be a boolean.');
  if (typeof params.ensureResult !== 'boolean')
    throw new Error('ensureResult must be a boolean.');
  return params;
}

function toTourResult(route, geometryById) {
  const { stampIds, openDrives, ...result } = route;
  return {
    ...result,
    idListTravelTimes: route.id,
    previewSvg: createTourPreview(
      route.path.map((edge) => geometryById.get(edge.ID) || {})
    ),
    totalElevationGain: route.path.reduce(
      (sum, edge) => sum + (Number(edge.elevationGain) || 0),
      0
    ),
    totalElevationLoss: route.path.reduce(
      (sum, edge) => sum + (Number(edge.elevationLoss) || 0),
      0
    ),
    path: route.path.map((edge, rank) => ({
      travelTime_ID: edge.ID,
      rank: (rank + 1) * 512,
      travelTime: {
        ...edge,
        positionString: geometryById.get(edge.ID)?.positionString ?? null,
      },
    })),
  };
}

module.exports = { findRoutes,
  planRounds,
  FARTHER_PARKING_LIMIT, selectRoutes, validateParameters, toTourResult, relaxationStages, MIN_BUDGET_SHARE };

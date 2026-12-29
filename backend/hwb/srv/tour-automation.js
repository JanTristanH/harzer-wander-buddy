// Pure route search: the service loads data and enriches the selected routes.
const { createTourPreview } = require('./tour-preview');
const { sumTourElevation } = require('./tour-elevation');

// Partial rounds kept per step; smaller layers are searched completely. Tuned with
// benchmark/route-quality.js: walking rounds do not improve with more. Car legs
// multiply the choices so much that no limit is complete; four times as many
// states gain about 3 % more stamps for more than twice the time.
const MAX_LAYER_STATES = 2000;
const MAX_LAYER_STATES_DRIVE = 100;
// Stamps a partial round must gain to be worth the whole time or distance budget.
const BUDGET_WEIGHT = 3;
// Share of its value a stamp loses when it is already on offer in another suggestion.
const OVERLAP_PENALTY = 0.5;

// Seconds a round may take longer to spare a stop without use: a point it already passed or
// a parking spot without the car. Way times differ by seconds where the paths are the same.
const USELESS_STOP_COST = 60;
const costOf = (round) => round.duration + (round.uselessStops ?? 0) * USELESS_STOP_COST;
const compareWays = (a, b) => costOf(a) - costOf(b) || (a.uselessStops ?? 0) - (b.uselessStops ?? 0) ||
  a.distance - b.distance;

// Seconds a farther start must save to be worth it for the same stamps.
const NOTICEABLE_GAIN = 10 * 60;
// A round whose stamps another suggestion collects as well must be this much shorter.
const MAX_SHORTER_SHARE = 0.75;
// Rounds below this share of the time must be among the first picks, because they bring the
// most new stamps or the list is short. They are not worth a paid request for a drive.
const MIN_TIME_SHARE = 0.5;
const FEW_SUGGESTIONS = 3;
// The nearest starts use the time when one of their rounds takes this share of it.
// Otherwise more and farther starts are tried.
const MIN_BUDGET_SHARE = 0.85;
// With unused time a farther round is also worth it for this much more of it.
const MIN_WIDER_GAIN_SHARE = 0.1;
// Suggestions from farther starts. Most stay nearby if a round there uses the time,
// otherwise at least one does.
const MAX_FARTHER_ROUNDS = 2;
const MAX_FARTHER_ROUNDS_UNUSED_TIME = 4;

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

function compareRoutes(a, b) {
  return (
    b.matchingStampCount - a.matchingStampCount ||
    b.duration - a.duration ||
    a.distance - b.distance ||
    a.id.localeCompare(b.id)
  );
}

// A round is known by the stamps it collects. Others on the way are plain waypoints.
const collected = (route) => route.collectedIds ?? route.stampIds;
const setKey = (route) => collected(route).slice().sort().join(';');

// One round per set of stamps: from the nearest start that is not noticeably slower than the
// fastest one, and from there on the shortest way. Routes come nearest start first.
function shortestRounds(routes) {
  const keys = routes.map(setKey);
  const fastest = new Map();
  routes.forEach((route, i) => fastest.set(keys[i], Math.min(route.duration, fastest.get(keys[i]) ?? Infinity)));
  const best = new Map();
  routes.forEach((route, i) => {
    if (route.duration > fastest.get(keys[i]) + NOTICEABLE_GAIN) return;
    const known = best.get(keys[i]);
    if (!known || (known.spot === route.spot && compareWays(route, known) < 0)) best.set(keys[i], route);
  });
  return [...best.values()];
}

// Whoever walks the full distance uses the budget too, however long it takes.
const fillsBudget = ({ duration, distance }, maxDuration, maxDistance) =>
  duration >= maxDuration * MIN_BUDGET_SHARE || distance >= maxDistance * MIN_BUDGET_SHARE;

// Picks the rounds with the most stamps, each stamp counting less once it is on offer, so
// the suggestions are real alternatives. A round without any other stamp than a suggestion
// must be much shorter, and very short rounds only count among the first picks. The list
// then starts with the most stamps, and the longest round for the same number.
function selectRoutes(routes, { maxDuration = 0, limit = 5, isWorthIt = () => true,
  isFarther = () => false, maxFarther = limit } = {}) {
  const open = shortestRounds(routes).filter(isWorthIt).sort(compareRoutes);
  const offered = new Set();
  const selected = [];
  let farther = 0;
  while (selected.length < limit) {
    let best = null;
    let bestValue = 0;
    for (const route of open) {
      const ids = collected(route);
      if (ids.length <= bestValue || selected.includes(route) || (farther >= maxFarther && isFarther(route))
        || (selected.length >= (route.openDrives ? 1 : FEW_SUGGESTIONS)
          && route.duration < maxDuration * MIN_TIME_SHARE)) continue;
      const known = ids.filter((id) => offered.has(id)).length;
      const value = ids.length - OVERLAP_PENALTY * known;
      if (value <= bestValue) continue;
      if (known === ids.length && selected.some((other) => route.duration > other.duration * MAX_SHORTER_SHARE
        && ids.every((id) => collected(other).includes(id)))) continue;
      best = route;
      bestValue = value;
    }
    if (!best) break;
    selected.push(best);
    if (isFarther(best)) farther += 1;
    for (const id of collected(best)) offered.add(id);
  }
  return selected.sort(compareRoutes);
}

// Prepares graph and stampings once; the returned search runs for any number of
// starts. It holds the data of one request and must not outlive it.
function createRouteSearch(edges, stampings, groupUserIds, currentUserId, regularKeys) {
  const stampedBy = new Map();
  for (const stamping of stampings) {
    const key = regularKeys.get(stamping.stamp_ID);
    if (!key) continue;
    if (!stampedBy.has(key)) stampedBy.set(key, new Set());
    stampedBy.get(key).add(stamping.createdBy);
  }
  const visitors = (key) =>
    groupUserIds.reduce((sum, userId) => sum + (stampedBy.get(key)?.has(userId) ? 1 : 0), 0);
  const graph = buildGraph(edges, regularKeys);
  const visitorsByStamp = graph.stampKeys.map(visitors);

  const describe = ({ stamps, ...route }) => ({
    ...route,
    newStampCountForUser: route.stampIds.filter((id) => !stampedBy.get(id)?.has(currentUserId)).length,
    groupSize: groupUserIds.length,
    AverageGroupStampings: Math.round(
      (stamps.reduce((sum, stamp) => sum + visitorsByStamp[stamp], 0) / groupUserIds.length) * 100
    ) / 100,
  });

  return function search(params) {
    const matching = visitorsByStamp.map((count) =>
      params.groupMode === 'missing_all' ? count === 0 : count < groupUserIds.length);
    const { rounds, searchLimited } = searchRounds(graph, matching, params);
    // All rounds are returned, because only the comparison with other starts shows the best
    // ones. Those with an open drive cost a paid request, so only the strongest count.
    const strongest = params.allowDriveInRoute
      ? selectRoutes(rounds, { maxDuration: params.targetDuration ?? params.maxDuration }) : [];
    const results = rounds.filter((round) => !round.openDrives || strongest.includes(round));
    return { results: results.map(describe), searchLimited };
  };
}

// The suggestions for a single start.
function findRoutes(params, edges, stampings, groupUserIds, currentUserId, regularKeys) {
  const { results, searchLimited } =
    createRouteSearch(edges, stampings, groupUserIds, currentUserId, regularKeys)(params);
  return { results: selectRoutes(results, { maxDuration: params.maxDuration }), searchLimited };
}

// Points, stamps and edges as numbers, so the search needs no string lookups.
function buildGraph(edges, regularKeys) {
  const points = new Map();
  const pointOf = (id) => {
    if (!points.has(id)) points.set(id, points.size);
    return points.get(id);
  };
  const stampOf = new Map();
  for (const key of regularKeys.values()) if (!stampOf.has(key)) stampOf.set(key, stampOf.size);
  const steps = [];
  for (const edge of edges) {
    const duration = Number(edge.durationSeconds);
    const distance = Number(edge.distanceMeters);
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(distance) || distance < 0) continue;
    if (edge.travelMode !== 'walk' && edge.travelMode !== 'drive') continue;
    const stampKey = edge.toPoiType === 'stamp' ? regularKeys.get(edge.toPoi) : undefined;
    steps.push({
      edge,
      id: String(edge.ID),
      from: pointOf(edge.fromPoi),
      to: pointOf(edge.toPoi),
      duration,
      distance,
      drive: edge.travelMode === 'drive',
      toParking: edge.toPoiType === 'parking',
      stamp: stampKey ? stampOf.get(stampKey) : -1,
    });
  }
  // Stable traversal makes ties and the bounded search reproducible.
  steps.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const outgoing = Array.from({ length: points.size }, () => []);
  const incoming = Array.from({ length: points.size }, () => []);
  steps.forEach((step, index) => {
    step.index = index;
    outgoing[step.from].push(step);
    if (!step.drive) incoming[step.to].push(step);
  });
  const returns = new Map();
  return {
    points,
    outgoing,
    stampKeys: [...stampOf.keys()],
    // Least time, distance and number of steps to walk from any point to `target`.
    returnTo(target) {
      if (!returns.has(target))
        returns.set(target, {
          duration: shortestWays(incoming, target, (step) => step.duration),
          distance: shortestWays(incoming, target, (step) => step.distance),
          steps: shortestWays(incoming, target, () => 1),
        });
      return returns.get(target);
    },
  };
}

function shortestWays(incoming, target, cost) {
  const ways = new Float64Array(incoming.length).fill(Infinity);
  ways[target] = 0;
  const queue = [target];
  // Points whose way improves are queued again until nothing changes.
  for (let i = 0; i < queue.length; i++)
    for (const step of incoming[queue[i]]) {
      const way = ways[queue[i]] + cost(step);
      if (way < ways[step.from]) {
        ways[step.from] = way;
        queue.push(step.from);
      }
    }
  return ways;
}

// Two independent 26-bit hashes per number, combined into one safe integer.
const mix = (value, seed) => {
  let hash = Math.imul(value + 1, 0x9e3779b1) ^ seed;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
};
const HASH_RANGE = 2 ** 26;
// More than the number of points, so a pair of points fits into one integer.
const PAIR_RANGE = 2 ** 15;
const joinHashes = (a, b) => (a & (HASH_RANGE - 1)) * HASH_RANGE + (b & (HASH_RANGE - 1));

// Grows all rounds from the start by one step at a time. As long as a layer stays
// below its limit the search is complete. Larger layers keep the partial
// rounds with the most stamps for the budget they need including the way back,
// so long budgets are used across the whole area instead of along the first
// few branches.
//
// Only stamps somebody still needs count as collected: the others would only fill the time
// with way. Relaxation stage 5 collects all of them.
function searchRounds(graph, matching, params) {
  const { outgoing } = graph;
  const start = graph.points.get(params.startId);
  if (start === undefined) return { rounds: [], searchLimited: false };
  const { maxDuration, maxDistance, maxDepth, allowDriveInRoute } = params;
  const layerLimit = allowDriveInRoute ? MAX_LAYER_STATES_DRIVE : MAX_LAYER_STATES;
  let searchLimited = false;
  const closed = [];
  let layer = [{
    parent: null, step: null, point: start, car: start, legs: 0, duration: 0, distance: 0,
    uselessStops: 0, stampCount: 0, matchCount: 0, hashA: 0, hashB: 0, score: 0,
  }];
  while (layer.length) {
    const next = [];
    for (const state of layer) {
      const back = graph.returnTo(state.car);
      for (const step of outgoing[state.point]) {
        let car = state.car;
        let way = back;
        if (step.drive) {
          // Drives may be chained here; planRounds replaces each chain by one direct
          // drive. Coming back to a parking spot of the same chain is no drive at all.
          if (!allowDriveInRoute || state.point !== car || !step.toParking || revisitsParking(state, step)) continue;
          car = step.to;
          way = graph.returnTo(car);
        }
        // Steps that cannot get back to the car in time, distance or steps are useless.
        // A chain of drives ends up as one direct drive, so it counts as one step.
        const legs = state.legs + (step.drive && state.step?.drive ? 0 : 1);
        const duration = state.duration + step.duration;
        const needed = duration + way.duration[step.to];
        if (needed > maxDuration) continue;
        const distance = state.distance + (step.drive ? 0 : step.distance);
        const neededDistance = distance + way.distance[step.to];
        if (neededDistance > maxDistance || legs + way.steps[step.to] > maxDepth) continue;
        let isNew = step.stamp >= 0 && (params.ignoreStampFilter || matching[step.stamp]);
        let useless = false;
        let revisited = false;
        for (let past = state; past; past = past.parent) {
          // Coming back to a point without a new stamp since then is a detour that only
          // pads the time, such as from a stamp to a parking spot and back.
          if (past.step === step || (past.point === step.to && past.stampCount === state.stampCount)) {
            useless = true;
            break;
          }
          if (past.point === step.to) revisited = true;
          if (past.step?.stamp === step.stamp) isNew = false;
        }
        if (useless) continue;
        const child = {
          parent: state, step, point: step.to, car, legs, duration, distance,
          // Every hike ends at its car, which is a useful stop.
          uselessStops: state.uselessStops + (step.to !== car && (revisited || step.toParking) ? 1 : 0),
          stampCount: state.stampCount + (isNew ? 1 : 0),
          matchCount: state.matchCount + (isNew && matching[step.stamp] ? 1 : 0),
          hashA: isNew ? (state.hashA ^ mix(step.stamp, 1)) >>> 0 : state.hashA,
          hashB: isNew ? (state.hashB ^ mix(step.stamp, 2)) >>> 0 : state.hashB,
          score: 0,
        };
        child.score = child.matchCount -
          BUDGET_WEIGHT * Math.max(needed / maxDuration, neededDistance / maxDistance);
        // A round ends on foot at its car; a final drive alone would only pad the time.
        if (step.to === car && !step.drive && child.stampCount) {
          // Relaxation stage 5 also accepts collected stamps, so a round remains when
          // everything nearby is stamped; the count still only names missing ones.
          if (params.ignoreStampFilter || child.matchCount >= params.minStampCount) closed.push(child);
          // Each hike ends at its car. Multi-parking tours may drive on from here.
          if (!allowDriveInRoute) continue;
        }
        next.push(child);
      }
    }
    if (next.length > layerLimit) {
      searchLimited = true;
      layer = strongestStates(next, layerLimit);
    } else layer = next;
  }
  return { rounds: describeRounds(closed, graph, matching, params), searchLimited };
}

function strongestStates(states, limit) {
  // Sorting plain numbers finds the cut-off much faster than sorting all states.
  const scores = Float64Array.from(states, (state) => state.score).sort();
  const kept = [];
  const seen = new Set();
  let above = Infinity;
  for (let end = scores.length; end > 0 && kept.length < limit;) {
    const from = scores[Math.max(0, end - 2 * limit)];
    const batch = states.filter((state) => state.score >= from && state.score < above)
      .sort((a, b) => b.score - a.score);
    for (const state of batch) {
      // At the same point with the same stamps only the shortest way is worth pursuing.
      const key = joinHashes(state.hashA ^ mix(state.point, 3), state.hashB ^ mix(state.car, 4));
      if (seen.has(key)) continue;
      seen.add(key);
      if (kept.push(state) === limit) break;
    }
    above = from;
    while (end > 0 && scores[end - 1] >= from) end--;
  }
  return kept;
}

function revisitsParking(state, step) {
  if (step.from === step.to) return true;
  for (let past = state; past.step?.drive; past = past.parent)
    if (past.step.from === step.to) return true;
  return false;
}

// One round per set of stamps: the shortest one, so repeated stops and other parking
// spots only remain where avoiding them takes longer. With car legs the shortest one
// without an open drive is kept as well, in case a direct drive fails.
function describeRounds(closed, graph, matching, params) {
  const { stampKeys } = graph;
  const { allowDriveInRoute } = params;
  const best = new Map();
  const keep = (key, state) => {
    const known = best.get(key);
    if (!known || compareWays(state, known) < 0) best.set(key, state);
  };
  const open = new Set();
  if (allowDriveInRoute) {
    for (const { state, openDrives } of shortestChains(closed)) {
      if (openDrives) open.add(state);
      keep(joinHashes(state.hashA ^ mix(openDrives ? 1 : 0, 5), state.hashB), state);
    }
  } else for (const state of closed) keep(joinHashes(state.hashA, state.hashB), state);
  const describe = (state) => {
    const steps = [];
    for (let past = state; past.step; past = past.parent) steps.push(past.step);
    const { path, ...measures } = skipUselessStops(steps.reverse(), state, graph, params);
    // Stamps keep the order in which the round reaches them.
    const stamps = [...new Set(path.filter((step) => step.stamp >= 0).map((step) => step.stamp))];
    return {
      id: path.map((step) => step.id).join(';'),
      stampIds: stamps.map((stamp) => stampKeys[stamp]),
      stamps,
      collectedIds: stamps.filter((stamp) => params.ignoreStampFilter || matching[stamp])
        .map((stamp) => stampKeys[stamp]),
      stampCount: stamps.length,
      matchingStampCount: state.matchCount,
      ...measures,
      path: path.map((step) => step.edge),
    };
  };
  return [...best.values()].map((state) =>
    allowDriveInRoute ? mergeDriveChain(describe(state), open.has(state)) : describe(state));
}

// The bounded search can miss a direct way past a useless stop, so take it here.
function skipUselessStops(path, { duration, distance }, { outgoing }, { maxDuration, maxDistance }) {
  let uselessStops = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    if (i === 0) uselessStops = 0;
    const [to, from] = [path[i], path[i + 1]];
    // A stop next to a drive is where the car is.
    if (to.drive || from.drive) continue;
    const isCar = to.to === (path.slice(0, i).findLast((step) => step.drive)?.to ?? path[0].from);
    const isKnown = path.some((step, other) => other !== i && step.to === to.to);
    if (isCar || !(to.toParking || isKnown)) continue;
    if (to.toParking || path.slice(0, i).some((step) => step.to === to.to)) uselessStops += 1;
    for (const step of outgoing[to.from]) {
      if (step.drive || step.to !== from.to || path.includes(step)) continue;
      const extra = step.duration - to.duration - from.duration;
      const extraDistance = step.distance - to.distance - from.distance;
      if (extra > USELESS_STOP_COST || duration + extra > maxDuration || distance + extraDistance > maxDistance) continue;
      path.splice(i, 2, step);
      duration += extra;
      distance += extraDistance;
      // The new step may end at a stop that is useless as well, or follow one.
      i = -1;
      break;
    }
  }
  return { path, duration, distance, uselessStops };
}

const drivePair = (leg) => `${leg.fromPoi}>${leg.toPoi}`;
const sumDuration = (path) => path.reduce((sum, leg) => sum + Number(leg.durationSeconds), 0);

// Rounds that only differ in how they drive between the same parking spots are the
// same round: one with stored direct drives wins, otherwise the shortest chain,
// whose duration is the best estimate until the direct drive is known.
function shortestChains(closed) {
  const rounds = new Map();
  const drives = [];
  const openPairs = [];
  for (const state of closed) {
    let hashA = 0;
    let hashB = 0;
    drives.length = 0;
    openPairs.length = 0;
    // Backwards over the round; a chain counts as one leg between its ends.
    for (let past = state; past.step; past = past.parent) {
      let leg = past.step.index;
      if (past.step.drive) {
        const { step } = past;
        while (past.parent.step?.drive) past = past.parent;
        const isOpen = past.step !== step;
        leg = -1 - (past.step.from * PAIR_RANGE + step.to);
        drives.push(leg);
        if (isOpen) openPairs.push(leg);
      }
      hashA = mix(hashA ^ leg, 6);
      hashB = mix(hashB ^ leg, 7);
    }
    const openDrives = openPairs.length > 0;
    // The same direct drive twice would be one segment twice, which cannot be saved.
    if (openDrives && new Set(drives).size !== drives.length) continue;
    const key = joinHashes(hashA, hashB);
    const known = rounds.get(key);
    if (known && (Boolean(known.openDrives) !== openDrives ? openDrives : known.state.duration <= state.duration)) continue;
    rounds.set(key, { state, openDrives: openPairs.sort((a, b) => a - b).join() });
  }
  return rounds.values();
}

// Turns consecutive drives into one open leg from the first to the last parking spot.
function mergeDriveChain(route, openDrives) {
  if (!openDrives) return { ...route, openDrives };
  const path = [];
  for (const edge of route.path) {
    const previous = path[path.length - 1];
    if (edge.travelMode === 'drive' && previous?.travelMode === 'drive') {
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
  const id = path.map((leg) => (leg.travelMode === 'drive' ? drivePair(leg) : leg.ID)).join(';');
  return { ...route, id, path, openDrives };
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
      for (const [index, start] of parking.slice(searched, limit).entries()) {
        const result = await search({ ...params, ...attempt, targetDuration }, start);
        const spot = searched + index;
        for (const route of result.results) found.push({ ...route, spot });
        searchLimited ||= result.searchLimited;
      }
      searched = Math.max(searched, limit);
    };
    // Open rounds become final rounds, or null when a drive is missing or too long.
    const finish = async (route) => {
      const path = await Promise.all(route.path.map((leg) => (leg.open ? getDrive(leg) : leg)));
      const duration = path.every(Boolean) ? sumDuration(path) : Infinity;
      found[found.indexOf(route)] = duration > (attempt.maxDuration ?? params.maxDuration)
        ? null
        : { ...route, id: path.map((leg) => leg.ID).join(';'), path, duration, openDrives: false };
    };
    // Real durations change the ranking, so select again until no round is open.
    const select = async (options) => {
      for (;;) {
        const selected = selectRoutes(found.filter(Boolean), { maxDuration: targetDuration, ...options });
        const open = selected.filter((route) => route.openDrives);
        if (!open.length) return selected;
        await Promise.all(open.map(finish));
      }
    };
    const nearLimit = attempt.parkingLimit ?? START_PARKING_LIMIT;
    const isFarther = (route) => route.spot >= nearLimit;
    await searchUpTo(nearLimit);
    // The best round nearby decides what a farther start has to offer.
    const [nearest] = await select({ limit: 1 });
    if (!nearest) continue;
    const fills = (route) => route && !route.openDrives && fillsBudget(route, targetDuration, params.maxDistance);
    const filled = found.some(fills);
    const nearby = new Set(found.filter(Boolean).map(setKey));
    // For stamps that are in reach nearby, `shortestRounds` only lets much shorter ways through.
    const isWorthIt = (route) => !isFarther(route) || nearby.has(setKey(route))
      || route.matchingStampCount > nearest.matchingStampCount
      || (!filled && route.matchingStampCount === nearest.matchingStampCount
        && route.duration >= nearest.duration + targetDuration * MIN_WIDER_GAIN_SHARE);
    if (!attempt.ignoreStampFilter) {
      await searchUpTo(MORE_PARKING_LIMIT);
      if (!found.some((route) => fills(route) && isWorthIt(route))) await searchUpTo(FARTHER_PARKING_LIMIT);
    }
    const candidates = await select({ isWorthIt, isFarther,
      maxFarther: filled ? MAX_FARTHER_ROUNDS : MAX_FARTHER_ROUNDS_UNUSED_TIME });
    const farthest = Math.max(...candidates.map((route) => route.spot));
    if (farthest < nearLimit) return { candidates, attempt, searchLimited };
    const wider = farthest < MORE_PARKING_LIMIT ? { stage: 1, reasons: ['moreParking'] }
      : { stage: 3, reasons: ['moreParking', 'fartherStart'] };
    return { candidates, searchLimited, attempt: {
      ...attempt,
      stage: Math.max(attempt.stage ?? 0, wider.stage),
      reasons: [...new Set([...wider.reasons, ...(attempt.reasons ?? [])])],
    } };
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
  const { stampIds, collectedIds, spot, openDrives, uselessStops, ...result } = route;
  return {
    ...result,
    idListTravelTimes: route.id,
    previewSvg: createTourPreview(
      route.path.map((edge) => geometryById.get(edge.ID) || {})
    ),
    totalElevationGain: sumTourElevation(route.path, 'elevationGain'),
    totalElevationLoss: sumTourElevation(route.path, 'elevationLoss'),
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

module.exports = {
  createRouteSearch,
  findRoutes,
  planRounds,
  FARTHER_PARKING_LIMIT,
  selectRoutes,
  validateParameters,
  toTourResult,
  relaxationStages,
};

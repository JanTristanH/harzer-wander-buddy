// Ways that BRouter calculates while a tour is searched: shorter walks in place of stored
// detours, other walks where a round would use the same path twice, and the drive from the
// start to the parking spot and back. The start is a position of a user: drives from and to
// it are part of the answer only, never stored or logged.

const MAX_LIVE_SEARCHES = 4;
// One instance of the service accepts eight requests at a time.
const MAX_PARALLEL_REQUESTS = 8;
const MAX_REQUESTS_PER_SEARCH = 120;
const TIMEOUT_MS = 8000;
// Leaves time for the walks when the service has to start first.
const PARKING_TIMEOUT_MS = 4000;
// More drives take too long, and from farther away the order hardly matters.
const MAX_COMPARED_PARKING = 10;
const MAX_PARKING_DISTANCE = 15_000;

// A stored walk this much longer than the beeline may be a detour. Until it is known, the
// search takes this estimate, which about every fifth way beats.
const DETOUR = 1.5;
const EXPECTED_DETOUR = 1.3;
const MIN_BEELINE = 200;
const MAX_WALK_ROUNDS = 2;
const MAX_WALKS = 40;

const MIN_REPEATED_SHARE = 0.1;
const MAX_ALTERNATIVES = 30;
// What avoiding repeated ways may cost and must bring.
const MAX_EXTRA_SHARE = 0.08;
const MIN_SPARED_METERS = 400;

const pairOf = ({ fromPoi, toPoi }) => `${fromPoi}>${toPoi}`;
const isAsGood = (one, other) => Number(one.durationSeconds) <= Number(other.durationSeconds)
  && Number(one.distanceMeters) <= Number(other.distanceMeters);
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

let searches = 0;
let running = 0;
const queue = [];
/** Runs `task(timeout)` when a place is free, or returns null when `until` is over before. */
async function limited(until, task, now = Date.now) {
  if (running >= MAX_PARALLEL_REQUESTS) {
    const hasPlace = await new Promise(resolve => {
      const enter = () => { clearTimeout(timer); resolve(true); };
      const timer = setTimeout(() => {
        queue.splice(queue.indexOf(enter), 1);
        resolve(false);
      }, Math.max(until - now(), 0));
      queue.push(enter);
    });
    if (!hasPlace) return null;
  } else running += 1;
  try {
    const timeout = Math.floor(until - now());
    return timeout > 0 ? await task(timeout) : null;
  } finally {
    // The next request takes over the place.
    if (queue.length) queue.shift()();
    else running -= 1;
  }
}

/**
 * Runs `task(live)`; `live` is null when too many searches use BRouter already.
 * `calculate(from, to, mode, { timeout, alternative })` returns a route or null.
 */
async function withLiveWays(options, task) {
  if (searches >= MAX_LIVE_SEARCHES) return task(null);
  searches += 1;
  try {
    return await task(createLiveWays(options));
  } finally {
    searches -= 1;
  }
}

function createLiveWays({ start, places, calculate, distanceBetween, toSegment, now = Date.now }) {
  const deadline = now() + TIMEOUT_MS;
  // New rows that suggestions refer to or that spare the next search a calculation.
  const segments = new Map();
  let requests = 0;

  const request = (from, to, mode, { until = deadline, alternative } = {}) => limited(until, async timeout => {
    if (requests >= MAX_REQUESTS_PER_SEARCH) return null;
    requests += 1;
    return calculate(from, to, mode, { timeout, alternative });
  }, now);

  async function walk(edge, alternative) {
    const { fromPoi, toPoi, name, toPoiType } = edge;
    const segment = await toSegment(fromPoi, toPoi, 'walk',
      await request(places.get(fromPoi), places.get(toPoi), 'walk', { alternative }));
    if (!segment) return null;
    const { ID, durationSeconds, distanceMeters } = segment;
    return { segment, edge: { ID, fromPoi, toPoi, durationSeconds, distanceMeters, travelMode: 'walk', name, toPoiType } };
  }

  const drives = new Map();
  function drive(from, to, key, until) {
    if (!drives.has(key)) drives.set(key, request(from, to, 'drive', { until }).then(response => {
      const route = response?.routes?.[0];
      const durationSeconds = Math.round(Number.parseFloat(route?.duration));
      const distanceMeters = Math.round(Number(route?.distanceMeters));
      return durationSeconds >= 0 && distanceMeters >= 0 ? { durationSeconds, distanceMeters } : null;
    }));
    return drives.get(key);
  }
  // `ID` of a row of the parking view is the one of the search.
  const driveThere = (spot, until) => drive(start, spot, `>${spot.NeighborsID ?? spot.ID}`, until);

  return {
    segments,
    deadline,

    /** The nearest parking spots by the time it takes to drive there, or the same array if that is their order. */
    async sortParking(nearest) {
      const parking = nearest.slice(0, MAX_COMPARED_PARKING);
      const distances = parking.map(spot => distanceBetween(start, spot));
      if (!(Math.min(...distances) <= MAX_PARKING_DISTANCE)) return nearest;
      const until = Math.min(deadline, now() + PARKING_TIMEOUT_MS);
      const times = await Promise.all(parking.map(async spot => (await driveThere(spot, until))?.durationSeconds));
      const paces = times.flatMap((time, i) => (time === undefined ? [] : [time / Math.max(distances[i], 1)]));
      if (paces.length < parking.length / 2) return nearest;
      const pace = median(paces);
      const sorted = parking.map((spot, i) => ({ spot, time: times[i] ?? distances[i] * pace }))
        .sort((a, b) => a.time - b.time).map(({ spot }) => spot);
      return sorted.every((spot, i) => spot === nearest[i]) ? nearest : sorted.concat(nearest.slice(MAX_COMPARED_PARKING));
    },

    /**
     * The edges with shorter walks where the best rounds would profit, or the same array. `findRounds(edges)`
     * searches with estimates, and only the estimates it uses are calculated.
     */
    async shortenWalks(edges, isKnown, findRounds) {
      const estimates = new Map();
      for (const edge of edges) {
        if (edge.travelMode !== 'walk' || isKnown(edge)) continue;
        const [from, to] = [places.get(edge.fromPoi), places.get(edge.toPoi)];
        const beeline = from && to ? distanceBetween(from, to) : 0;
        if (!(beeline >= MIN_BEELINE) || edge.distanceMeters <= beeline * DETOUR) continue;
        const distanceMeters = Math.round(beeline * EXPECTED_DETOUR);
        estimates.set(edge, { ...edge, isEstimate: true, distanceMeters,
          durationSeconds: Math.round(edge.durationSeconds * distanceMeters / edge.distanceMeters) });
      }
      let left = MAX_WALKS;
      let current = edges;
      for (let round = 0; round < MAX_WALK_ROUNDS && estimates.size && left > 0 && now() < deadline; round++) {
        const rounds = await findRounds(current.map(edge => estimates.get(edge) ?? edge));
        const wanted = new Set(rounds.flatMap(route => route.path).filter(edge => edge.isEstimate).map(pairOf));
        const chosen = [...estimates.keys()].filter(edge => wanted.has(pairOf(edge))).slice(0, left);
        if (!chosen.length) break;
        left -= chosen.length;
        const shorter = new Map();
        await Promise.all(chosen.map(async edge => {
          estimates.delete(edge);
          const found = await walk(edge);
          if (!found) return;
          segments.set(found.segment.ID, found.segment);
          if (!isAsGood(edge, found.edge)) shorter.set(edge, isAsGood(found.edge, edge) ? [found.edge] : [edge, found.edge]);
        }));
        if (shorter.size) current = current.flatMap(edge => shorter.get(edge) ?? [edge]);
      }
      return current;
    },

    /** Replaces walks of a round that use the same path twice, if the other way is hardly longer. */
    async avoidRepeats(routes, positionOf, { maxDuration, maxDistance }) {
      const alternatives = new Map();
      const repeated = routes.map(route => {
        const lines = route.path.map(edge => edge.travelMode === 'walk' ? toLine(positionOf(edge)) : []);
        return { route, lines, share: repeatedShare(lines) };
      }).filter(({ share }) => share > MIN_REPEATED_SHARE);
      for (const { route } of repeated)
        for (const edge of route.path)
          if (edge.travelMode === 'walk' && alternatives.size < MAX_ALTERNATIVES / 2 && !alternatives.has(pairOf(edge)))
            alternatives.set(pairOf(edge), Promise.all([1, 2].map(alternative => walk(edge, alternative))));
      const better = new Map();
      for (const { route, lines, share } of repeated) {
        let best = { path: route.path, duration: route.duration, distance: route.distance, lines, share };
        for (const [i, edge] of route.path.entries())
          for (const found of edge.travelMode === 'walk' ? await alternatives.get(pairOf(edge)) ?? [] : []) {
            if (!found) continue;
            const { edge: other, segment } = found;
            const old = best.path[i];
            const distance = best.distance + other.distanceMeters - old.distanceMeters;
            const duration = best.duration + other.durationSeconds - old.durationSeconds;
            if (distance > Math.min(maxDistance, route.distance * (1 + MAX_EXTRA_SHARE)) || duration > maxDuration) continue;
            const newLines = best.lines.with(i, toLine(segment.positionString));
            const newShare = repeatedShare(newLines);
            const spared = best.share * best.distance - newShare * distance;
            if (spared < MIN_SPARED_METERS || spared < 2 * (distance - best.distance)) continue;
            best = { path: best.path.with(i, other), duration, distance, lines: newLines, share: newShare,
              replaced: { ...best.replaced, [i]: segment } };
          }
        if (best.path === route.path) continue;
        const { path, duration, distance } = best;
        for (const segment of Object.values(best.replaced)) segments.set(segment.ID, segment);
        better.set(route, { ...route, path, duration, distance, id: path.map(edge => edge.ID).join(';') });
      }
      return routes.map(route => better.get(route) ?? route);
    },

    /** The drives from the start to the round and from its last parking spot back. */
    async getDrives({ path }) {
      const [first, last] = [places.get(path[0].fromPoi), places.get(path.at(-1).toPoi)];
      if (!first || !last) return {};
      const [there, back] = await Promise.all([driveThere(first), drive(last, start, `${last.ID}>`)]);
      // One of them alone would look like the whole trip.
      return there && back ? { driveThere: there, driveBack: back } : {};
    },
  };
}

const METERS_PER_DEGREE = 111_195;
const METERS_PER_DEGREE_EAST = METERS_PER_DEGREE * Math.cos(51.75 * Math.PI / 180);
const STEP = 25;
const NEAR = 30;
// Neighbouring points of the same path are no repetition.
const MIN_STEPS_APART = 12;

// "longitude;latitude;0;…" as points in meters, one every 25 m.
function toLine(positionString) {
  const values = String(positionString ?? '').split(';').map(Number);
  const line = [];
  let left = 0;
  for (let i = 0; i + 4 < values.length; i += 3) {
    const [x, y] = [values[i] * METERS_PER_DEGREE_EAST, values[i + 1] * METERS_PER_DEGREE];
    const [dx, dy] = [values[i + 3] * METERS_PER_DEGREE_EAST - x, values[i + 4] * METERS_PER_DEGREE - y];
    const length = Math.hypot(dx, dy);
    let at = left;
    for (; at < length; at += STEP) line.push([x + dx * at / length, y + dy * at / length]);
    left = at - length;
  }
  return line;
}

// Share of a round that runs along a path it has used before.
function repeatedShare(lines) {
  const cells = new Map();
  let index = 0;
  let repeated = 0;
  for (const [x, y] of lines.flat()) {
    const [column, row] = [Math.floor(x / NEAR), Math.floor(y / NEAR)];
    const isNear = ([i, otherX, otherY]) => index - i > MIN_STEPS_APART && Math.hypot(otherX - x, otherY - y) < NEAR;
    let known = false;
    for (let i = 0; i < 9 && !known; i++)
      known = cells.get(`${column + i % 3 - 1},${row + Math.floor(i / 3) - 1}`)?.some(isNear) ?? false;
    if (known) repeated += 1;
    const cell = `${column},${row}`;
    if (!cells.has(cell)) cells.set(cell, []);
    cells.get(cell).push([index, x, y]);
    index += 1;
  }
  return index ? repeated / index : 0;
}

module.exports = { isAsGood, limited, withLiveWays, createLiveWays, toLine, repeatedShare };

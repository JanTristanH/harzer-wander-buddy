// What makes a sensible suggestion, as measurable rules. They are checked independently of
// the search: with exact shortest walks over the stored ways, not with the planner's rounds.
// Used by route-quality.js and test/tour-automation-quality.test.js.
const RULES = [
  // Passes a parking spot or a known point although a stored way avoids it.
  'avoidableStop',
  // The same new stamps take less time from the same start in another order or way.
  'longWay',
  // The same new stamps take much less time from another start.
  'shorterStart',
  // A nearer start reaches the same new stamps in the same time.
  'uselessStart',
  // Another suggestion collects all of its new stamps in hardly more time.
  'partOfOther',
  // A suggestion with fewer new stamps comes before it.
  'order',
  // One more new stamp fits into the time with hardly any extra way.
  'leftOut',
];
// Seconds of difference that count as noticeable, as little and as nothing.
const NOTICEABLE = 10 * 60;
const LITTLE = 5 * 60;
const SAME = 60;
const MUCH_SHORTER = 0.75;

function createRules(edges, regularKeys) {
  const walks = edges.filter((edge) => edge.travelMode === 'walk' && edge.durationSeconds > 0);
  const walksFrom = Map.groupBy(walks, (edge) => edge.fromPoi);
  const pointOf = new Map();
  for (const edge of edges) if (regularKeys.has(edge.toPoi)) pointOf.set(regularKeys.get(edge.toPoi), edge.toPoi);

  const times = new Map();
  // Rounds end when they reach their car, so no way leads through the start.
  function walkTimes(from, start) {
    const id = `${from}|${start}`;
    if (!times.has(id)) {
      const known = new Map([[from, 0]]);
      const queue = [from];
      for (const point of queue) {
        if (point === start && point !== from) continue;
        for (const edge of walksFrom.get(point) ?? []) {
          const time = known.get(point) + Number(edge.durationSeconds);
          if (time < (known.get(edge.toPoi) ?? Infinity)) {
            known.set(edge.toPoi, time);
            queue.push(edge.toPoi);
          }
        }
      }
      times.set(id, known);
    }
    return times.get(id);
  }
  const time = (from, to, start) => walkTimes(from, start).get(to) ?? Infinity;

  // Least time for a round from `start` over all `keys` in any order; null when there are too many.
  const rounds = new Map();
  function shortest(start, keys) {
    if (keys.length > 12) return null;
    if (!keys.length) return 0;
    const id = `${start}|${keys.slice().sort().join()}`;
    if (!rounds.has(id)) {
      const stops = keys.map((key) => pointOf.get(key));
      const all = 2 ** stops.length;
      const best = Array.from({ length: all }, () => new Float64Array(stops.length).fill(Infinity));
      stops.forEach((stop, i) => { best[1 << i][i] = time(start, stop, start); });
      for (let set = 1; set < all; set++)
        for (let last = 0; last < stops.length; last++) {
          if (best[set][last] === Infinity) continue;
          for (let next = 0; next < stops.length; next++) {
            if (set & (1 << next)) continue;
            const total = best[set][last] + time(stops[last], stops[next], start);
            if (total < best[set | (1 << next)][next]) best[set | (1 << next)][next] = total;
          }
        }
      rounds.set(id, Math.min(...stops.map((stop, i) => best[all - 1][i] + time(stop, start, start))));
    }
    return rounds.get(id);
  }

  // Points a round passes on foot although they bring nothing new.
  function avoidableStops(route) {
    let car = route.path[0].fromPoi;
    const visited = new Set();
    let count = 0;
    for (const [i, leg] of route.path.entries()) {
      if (leg.travelMode === 'drive') {
        car = leg.toPoi;
        continue;
      }
      if (leg.toPoi === car) continue;
      const known = visited.has(leg.toPoi);
      visited.add(leg.toPoi);
      if (!known && leg.toPoiType !== 'parking') continue;
      const next = route.path[i + 1];
      const direct = walksFrom.get(leg.fromPoi).find((edge) => edge.toPoi === next.toPoi);
      if (direct && direct.durationSeconds <= leg.durationSeconds + next.durationSeconds + SAME) count += 1;
    }
    return count;
  }

  // Broken rules as { rule, route, detail }; the way rules only cover rounds without drives. `starts` are the parking spots considered, nearest first.
  return function check(candidates, { starts, missing, maxDuration }) {
    const found = [];
    const add = (rule, route, detail) => found.push({ rule, route, detail });
    const fresh = candidates.map((route) => route.stampIds.filter((key) => missing.has(key)));
    candidates.forEach((route, index) => {
      const keys = fresh[index].length ? fresh[index] : route.stampIds;
      const start = route.path[0].fromPoi;
      if (avoidableStops(route)) add('avoidableStop', route);
      // A suggestion brings a stamp the others do not, or takes much less time.
      const before = fresh.findIndex((other, i) => i !== index && (i < index || other.length > keys.length)
        && keys.every((key) => other.includes(key)) && route.duration > candidates[i].duration * MUCH_SHORTER);
      if (before > -1) add('partOfOther', route, before);
      const above = fresh.findIndex((other, i) => i < index && other.length < fresh[index].length);
      if (above > -1) add('order', route, above);
      if (route.path.some((leg) => leg.travelMode === 'drive')) return;
      const here = shortest(start, keys);
      if (here === null) return;
      if (route.duration > here + Math.max(SAME, route.duration * 0.05)) add('longWay', route, here);
      const rank = starts.indexOf(start);
      const others = starts.map((spot) => (spot === start ? Infinity : shortest(spot, keys)));
      const best = Math.min(...others);
      if (route.duration > best + Math.max(NOTICEABLE, route.duration * 0.1))
        add('shorterStart', route, { best, start: starts[others.indexOf(best)] });
      const nearer = others.findIndex((other, i) => i < rank && other <= route.duration + SAME);
      if (nearer > -1) add('uselessStart', route, starts[nearer]);
      if (keys.length < 12)
        for (const key of missing) {
          if (keys.includes(key) || !pointOf.has(key)) continue;
          if (2 * time(start, pointOf.get(key), start) > maxDuration * 1.2) continue;
          const extended = shortest(start, [...keys, key]);
          if (extended <= Math.min(maxDuration, route.duration + LITTLE)) {
            add('leftOut', route, { key, extended });
            break;
          }
        }
    });
    return found;
  };
}

module.exports = { createRules, RULES };

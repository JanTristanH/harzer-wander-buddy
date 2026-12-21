// Pure route search: the service loads data and enriches the selected routes.
const MAX_SEARCH_STATES = 100000;
const { createTourPreview } = require('./tour-preview');

// A suggestion should fill the walking time the user asked for. Routes below
// this share of the budget only appear when no route reaches it.
const MIN_BUDGET_SHARE = 0.6;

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

  const adjacent = new Map();
  for (const edge of edges) {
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
    adjacent.get(edge.fromPoi).push(edge);
  }
  // Stable traversal makes ties and the bounded search reproducible.
  for (const neighbors of adjacent.values())
    neighbors.sort((a, b) => String(a.ID).localeCompare(String(b.ID)));

  let states = 0;
  let searchLimited = false;
  const routes = [];
  const usedEdges = new Set();
  function visit(poi, car, path, duration, distance, stampIds) {
    if (++states > MAX_SEARCH_STATES) {
      searchLimited = true;
      return;
    }
    // A round ends on foot at its car; a final drive alone would only pad the time.
    if (path.length && poi === car && stampIds.size && path[path.length - 1].travelMode !== 'drive') {
      const ids = [...stampIds];
      const matchingStampCount = ids.filter(isMatching).length;
      if (matchingStampCount >= params.minStampCount) {
        routes.push({
          id: path.map((edge) => edge.ID).join(';'),
          stampIds: ids,
          stampCount: ids.length,
          matchingStampCount,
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
          path: [...path],
        });
      }
      // Each hike ends at its car. Multi-parking tours may drive on from here.
      if (!params.allowDriveInRoute) return;
    }
    if (path.length >= params.maxDepth || searchLimited) return;
    for (const edge of adjacent.get(poi) || []) {
      if (usedEdges.has(edge.ID)) continue;
      const drive = edge.travelMode === 'drive';
      if (
        drive &&
        (!params.allowDriveInRoute ||
          poi !== car ||
          edge.toPoiType !== 'parking')
      )
        continue;
      const nextDuration = duration + Number(edge.durationSeconds);
      const nextDistance = distance + (drive ? 0 : Number(edge.distanceMeters));
      if (
        nextDuration > params.maxDuration ||
        nextDistance > params.maxDistance
      )
        continue;
      const nextStamps = new Set(stampIds);
      const stampKey = edge.toPoiType === 'stamp' ? regularKeys.get(edge.toPoi) : undefined;
      if (stampKey) nextStamps.add(stampKey);
      usedEdges.add(edge.ID);
      path.push(edge);
      visit(
        edge.toPoi,
        drive ? edge.toPoi : car,
        path,
        nextDuration,
        nextDistance,
        nextStamps
      );
      path.pop();
      usedEdges.delete(edge.ID);
      if (searchLimited) break;
    }
  }
  visit(params.startId, params.startId, [], 0, 0, new Set());
  return { results: selectRoutes(routes, { maxDuration: params.maxDuration }), searchLimited };
}

function validateParameters(data) {
  const params = {
    ...data,
    maxDepth: data.maxDepth ?? 12,
    maxDistance: data.maxDistance ?? 50000,
    minStampCount: data.minStampCount ?? 1,
    allowDriveInRoute: data.allowDriveInRoute ?? false,
    groupMode: data.groupMode ?? 'missing_any',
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
  return params;
}

function toTourResult(route, geometryById) {
  const { stampIds, ...result } = route;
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

module.exports = { findRoutes, selectRoutes, validateParameters, toTourResult, MIN_BUDGET_SHARE };

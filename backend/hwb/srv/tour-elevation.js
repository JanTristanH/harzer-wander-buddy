// Tour elevation from its segments. A segment without elevation data is unknown, not flat.
function isDriveTravelMode(travelMode) {
  const normalized = String(travelMode || "").trim().toLowerCase();
  return normalized.includes("drive");
}

function toKnownNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * Sum over the walking segments. Unknown segments are left out, so the sum is a lower
 * bound; null when every walking segment is unknown.
 */
function sumTourElevation(edges, field, toMeters = value => value) {
  const walks = edges.filter(edge => !isDriveTravelMode(edge.travelMode));
  const known = walks.map(edge => toKnownNumber(edge[field])).filter(value => value !== null);
  if (walks.length && !known.length) return null;
  return known.reduce((sum, value) => sum + toMeters(value), 0);
}

/** Whether the stored totals of a tour are only a lower bound of the real elevation. */
function isTourElevationIncomplete(tour, edges) {
  const walks = edges.filter(edge => !isDriveTravelMode(edge.travelMode));
  return [['totalElevationGain', 'elevationGain'], ['totalElevationLoss', 'elevationLoss']].some(([total, field]) => {
    if (walks.some(edge => toKnownNumber(edge[field]) === null)) return true;
    // Elevation added to a segment later does not change saved totals. Recalculated tours
    // drop the decimals of each segment, hence the tolerance of 1 m per segment.
    const stored = toKnownNumber(tour[total]);
    return stored !== null && sumTourElevation(edges, field) - stored > walks.length;
  });
}

module.exports = { isDriveTravelMode, sumTourElevation, isTourElevationIncomplete };

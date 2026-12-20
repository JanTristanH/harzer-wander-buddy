const METERS_PER_DEGREE_LAT = 111320;

function formatCoordinate(value, precision) {
  const fixed = value.toFixed(precision).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
  return fixed === '-0' ? '0' : fixed;
}

function formatAltitude(value) {
  const rounded = Math.round(value);
  return rounded === 0 ? '0' : String(rounded);
}

function pointToSegmentDistanceSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

function simplifyDouglasPeucker(points, toleranceMeters) {
  const count = points.length;
  if (count <= 2 || !(toleranceMeters > 0)) {
    return points;
  }

  let minLat = points[0][1];
  let maxLat = points[0][1];
  for (let i = 1; i < count; i += 1) {
    const lat = points[i][1];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const refLon = points[0][0];
  const refLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(0.01, Math.cos((refLat * Math.PI) / 180));
  const metersPerDegreeLon = METERS_PER_DEGREE_LAT * cosLat;

  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    xs[i] = (points[i][0] - refLon) * metersPerDegreeLon;
    ys[i] = (points[i][1] - refLat) * METERS_PER_DEGREE_LAT;
  }

  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;

  const tolSq = toleranceMeters * toleranceMeters;
  const stack = [[0, count - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    let maxDistSq = -1;
    let maxIndex = -1;
    const ax = xs[start];
    const ay = ys[start];
    const bx = xs[end];
    const by = ys[end];

    for (let i = start + 1; i < end; i += 1) {
      const distSq = pointToSegmentDistanceSq(xs[i], ys[i], ax, ay, bx, by);
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        maxIndex = i;
      }
    }

    if (maxDistSq > tolSq && maxIndex !== -1) {
      keep[maxIndex] = 1;
      stack.push([start, maxIndex], [maxIndex, end]);
    }
  }

  const simplified = [];
  for (let i = 0; i < count; i += 1) {
    if (keep[i]) simplified.push(points[i]);
  }
  return simplified;
}

/**
 * Compacts a semicolon-delimited `lon;lat;alt;...` route positionString using
 * Douglas-Peucker simplification (in local meters) and coordinate rounding.
 * Returns malformed inputs or strings with fewer than 2 points unchanged.
 */
function compactPositionString(positionString, { precision = 5, toleranceMeters = 3 } = {}) {
  if (typeof positionString !== 'string') return positionString;
  const trimmed = positionString.trim();
  if (!trimmed) return positionString;

  const hasTrailingSemicolon = trimmed.endsWith(';');
  const raw = hasTrailingSemicolon ? trimmed.slice(0, -1) : trimmed;
  const values = raw.split(';');
  if (values.length < 6 || values.length % 3 !== 0) {
    return positionString;
  }

  const points = [];
  for (let i = 0; i < values.length; i += 3) {
    const lonStr = values[i].trim();
    const latStr = values[i + 1].trim();
    const altStr = values[i + 2].trim();
    if (!lonStr || !latStr || !altStr) return positionString;
    const lon = Number(lonStr);
    const lat = Number(latStr);
    const alt = Number(altStr);
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      !Number.isFinite(alt) ||
      Math.abs(lon) > 180 ||
      Math.abs(lat) > 90
    ) {
      return positionString;
    }
    points.push([lon, lat, alt]);
  }

  if (points.length < 2) return positionString;

  const simplified = simplifyDouglasPeucker(points, toleranceMeters);
  const parts = new Array(simplified.length * 3);
  for (let i = 0; i < simplified.length; i += 1) {
    const [lon, lat, alt] = simplified[i];
    const base = i * 3;
    parts[base] = formatCoordinate(lon, precision);
    parts[base + 1] = formatCoordinate(lat, precision);
    parts[base + 2] = formatAltitude(alt);
  }

  return hasTrailingSemicolon ? `${parts.join(';')};` : parts.join(';');
}

// Only shared TravelTimes reads use this cache. The full input is the key, so
// edits to an edge take effect immediately, even when its ID stays the same.
function createTravelTimeCompactor({ maxEntries = 256, maxBytes = 4 * 1024 * 1024 } = {}) {
  const cache = new Map();
  let bytes = 0;

  return function compactTravelTimeGeometry(raw) {
    if (typeof raw !== 'string' || raw.length > 32 * 1024) return compactPositionString(raw);
    const cached = cache.get(raw);
    if (cached !== undefined) return cached;

    const result = compactPositionString(raw);
    // Malformed and already compact inputs pass through without occupying space.
    if (result === raw) return result;

    // Budget two bytes per UTF-16 code unit for both strings. Evict oldest first.
    const size = 2 * (raw.length + result.length);
    if (size > maxBytes || maxEntries < 1) return result;
    while (cache.size >= maxEntries || bytes + size > maxBytes) {
      const oldest = cache.keys().next().value;
      bytes -= 2 * (oldest.length + cache.get(oldest).length);
      cache.delete(oldest);
    }
    cache.set(raw, result);
    bytes += size;
    return result;
  };
}

const DEFAULT_COORDINATE_PRECISION = 6;

function roundCoordinate(value, precision = DEFAULT_COORDINATE_PRECISION) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return value;
  }
  const rounded = Number(value.toFixed(precision));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isSingleEntityRead(req) {
  if (!req || typeof req !== 'object') {
    return false;
  }
  if (Array.isArray(req.params) && req.params.length > 0) {
    return true;
  }
  const limitRows = req.query?.SELECT?.limit?.rows;
  return limitRows?.val === 1 || limitRows === 1;
}

function compactCoordinatesResult(results, req) {
  if (!results || isSingleEntityRead(req)) return results;
  const rows = Array.isArray(results) ? results : [results];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (typeof row.latitude === 'number') {
      row.latitude = roundCoordinate(row.latitude);
    }
    if (typeof row.longitude === 'number') {
      row.longitude = roundCoordinate(row.longitude);
    }
  }
  return results;
}

module.exports = {
  compactPositionString,
  createTravelTimeCompactor,
  compactTravelTimeGeometry: createTravelTimeCompactor(),
  roundCoordinate,
  compactCoordinatesResult,
};

const WALKING_NOGO = '10.8937735,51.7406935,15'; // Titan RT
const REQUEST_TIMEOUT_MS = 10_000;
const routeElevations = Symbol('BRouter elevations');

function brouterUrl(value = process.env.BROUTER_URL) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (/^https?:\/\//i.test(value.trim()) && !url.username && !url.password && !url.search && !url.hash) {
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/brouter`;
      return url;
    }
  } catch {
    // The configured value must never appear in logs.
  }
  throw new Error('Invalid BROUTER_URL. Expected an HTTP or HTTPS base URL.');
}

async function fetchBRouterRoute(baseUrl, points, { walk, offroad, signal }) {
  const request = new URL(baseUrl);
  request.searchParams.set('lonlats', points.map(point => point.join(',')).join('|'));
  request.searchParams.set('profile', walk ? 'hiking-mountain' : 'car-fast');
  request.searchParams.set('alternativeidx', '0');
  request.searchParams.set('format', 'geojson');
  if (walk) request.searchParams.set('nogos', WALKING_NOGO);
  // BRouter does not decode parameter names, so the colon must stay as it is.
  if (offroad) request.search += '&profile:use_offroad=1';

  const requestTimeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const requestSignal = signal ? AbortSignal.any([signal, requestTimeout]) : requestTimeout;
  let body;
  try {
    const response = await fetch(request, { signal: requestSignal, redirect: 'error' });
    if (!response.ok) return null;
    body = (await response.text()).trim();
  } catch {
    throw new Error(requestSignal.aborted ? 'request timed out' : 'connection failed');
  }

  // BRouter may report a missing route as plain text with HTTP 200.
  if (body && !body.startsWith('{') && !body.startsWith('[')) return null;
  let feature;
  try {
    feature = JSON.parse(body)?.features?.[0];
  } catch {
    throw new Error('invalid GeoJSON');
  }
  const distanceMeters = Number(feature?.properties?.['track-length']);
  const seconds = Number(feature?.properties?.['total-time']);
  const coordinates = feature?.geometry?.coordinates;
  if (feature?.geometry?.type !== 'LineString' || !(distanceMeters > 0) || !Number.isFinite(distanceMeters)
    || (!walk && (!(seconds > 0) || !Number.isFinite(seconds)))
    || !Array.isArray(coordinates) || coordinates.length < 2
    || !coordinates.every(point => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
      && (!walk || Number.isFinite(point[2])))) {
    throw new Error('invalid route data');
  }
  return {
    duration: `${seconds}s`,
    distanceMeters,
    polyline: { geoJsonLinestring: { coordinates: coordinates.map(([lon, lat]) => [lon, lat]) } },
    ...(walk && { [routeElevations]: coordinates.map(([, , height]) => height) }),
  };
}

module.exports = { brouterUrl, fetchBRouterRoute, routeElevations };

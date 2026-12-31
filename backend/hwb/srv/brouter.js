const WALKING_NOGO = '10.8937735,51.7406935,15'; // Titan RT
// Long enough for a cold start of the service and for a drive from outside the Harz.
const REQUEST_TIMEOUT_MS = 10_000;
// BRouter reports a request it had to stop with 400, just like a missing route.
const STOPPED = /operation killed|timeout/;
const routeElevations = Symbol('BRouter elevations');

function brouterUrl(value = process.env.BROUTER_URL) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    // The ID token for Cloud Run and the positions must not travel unencrypted.
    const secure = url.protocol === 'https:' || !url.hostname.endsWith('.run.app');
    if (secure && /^https?:\/\//i.test(value.trim()) && !url.username && !url.password && !url.search && !url.hash) {
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/brouter`;
      return url;
    }
  } catch {
    // The configured value must never appear in logs.
  }
  throw new Error('Invalid BROUTER_URL. Expected an HTTP or HTTPS base URL.');
}

// Cloud Run only lets callers with an ID token in. Google's metadata server issues it to the
// service account of this server; no other host than Cloud Run ever receives one.
let idToken = {};
async function authorization({ hostname, origin }, signal) {
  if (!hostname.endsWith('.run.app')) return {};
  if (idToken.audience !== origin || idToken.expires <= Date.now()) {
    const response = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/'
      + `default/identity?audience=${encodeURIComponent(origin)}`, { headers: { 'Metadata-Flavor': 'Google' }, signal });
    if (!response.ok) throw new Error(`no ID token, HTTP ${response.status}`);
    const value = (await response.text()).trim();
    const { exp } = JSON.parse(Buffer.from(value.split('.')[1] ?? '', 'base64url'));
    idToken = { audience: origin, value, expires: exp * 1000 - 5 * 60_000 };
  }
  return { authorization: `Bearer ${idToken.value}` };
}

/** Returns null if there is no route and throws if BRouter cannot answer. */
async function fetchBRouterRoute(baseUrl, points, { walk, offroad, alternative = 0, signal }) {
  // In the body and not in the URL, because servers log URLs and these are positions.
  const body = Object.entries({
    lonlats: points.map(point => point.join(',')).join('|'),
    profile: walk ? 'hiking-mountain' : 'car-fast',
    alternativeidx: String(alternative),
    format: 'geojson',
    ...(walk && { nogos: WALKING_NOGO }),
    // BRouter does not decode parameter names, so the colon must stay as it is.
    ...(offroad && { 'profile:use_offroad': '1' }),
  }).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&');

  const requestTimeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const requestSignal = signal ? AbortSignal.any([signal, requestTimeout]) : requestTimeout;
  let response, text;
  try {
    response = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...await authorization(baseUrl, requestSignal) },
      body, signal: requestSignal, redirect: 'error',
    });
    text = (await response.text()).trim();
  } catch (error) {
    throw new Error(requestSignal.aborted ? 'request timed out'
      : /^no ID token/.test(error.message) ? error.message : 'connection failed');
  }
  if (response.status === 400 && !STOPPED.test(text)) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  let feature;
  try {
    feature = JSON.parse(text)?.features?.[0];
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

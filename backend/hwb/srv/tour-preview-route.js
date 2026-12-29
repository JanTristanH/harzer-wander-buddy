const cds = require('@sap/cds');
const { parseRouteCoordinates } = require('./tour-preview');
const { renderTourMapPreview, routePreviewVersion, tileJsonUrl } = require('./tour-preview-map');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class OverloadedError extends Error {}

// Runs at most `concurrency` tasks at once and rejects instead of queueing without bound.
function createLimiter(concurrency, maxWaiting) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= concurrency || !waiting.length) return;
    active += 1;
    const { task, resolve, reject } = waiting.shift();
    Promise.resolve().then(task).then(resolve, reject).finally(() => {
      active -= 1;
      next();
    });
  };
  return (task) => new Promise((resolve, reject) => {
    if (waiting.length >= maxWaiting) return reject(new OverloadedError('Too many preview renders.'));
    waiting.push({ task, resolve, reject });
    next();
  });
}

// Tours are public, so their preview images are too. The OData API exposes
// previewImageVersion (a hash of the route) and clients request
// /tour-preview/<ID>.webp?v=<version>. The image is rendered on demand inside this
// request (CPU is allocated while a request is active, also on Cloud Run with request
// based billing) and stored, so later requests are a single DB read. A version always
// shows the same route, so a matching version is immutable.
function registerTourPreviewRoute(app, {
  loadTour = loadTourFromDb,
  loadEdges = loadEdgesFromDb,
  render = renderTourMapPreview,
  store = storePreviewInDb,
  enabled = () => Boolean(tileJsonUrl()),
  concurrency = 2,
  maxWaiting = 32,
  failureBackoffMs = 60 * 1000,
  maxFailureBackoffMs = 30 * 60 * 1000,
  // Missing geometry does not come back by itself, unlike a failed tile download.
  missingGeometryBackoffMs = 6 * 60 * 60 * 1000,
  log = cds.log('tour-preview'),
  now = Date.now,
} = {}) {
  const limit = createLimiter(concurrency, maxWaiting);
  const inFlight = new Map();
  // Failed renders by route version: { retryAt, count }. An entry stays until a render
  // succeeds, so the reason is logged once per series of failures and not on every retry.
  const failures = new Map();
  // Requests waiting for any render, including those sharing an in-flight job,
  // so a burst for one slow tour cannot hold an unbounded number of request slots.
  let waitingRequests = 0;

  function recentlyFailed(key) {
    const failure = failures.get(key);
    return Boolean(failure && now() < failure.retryAt);
  }

  function recordFailure(id, key, reason, fixedBackoffMs) {
    const count = (failures.get(key)?.count ?? 0) + 1;
    if (count === 1) log.warn(`Map preview for tour ${id} failed: ${reason}`);
    const backoff = fixedBackoffMs ?? Math.min(failureBackoffMs * 2 ** (count - 1), maxFailureBackoffMs);
    failures.delete(key);
    failures.set(key, { retryAt: now() + backoff, count });
    if (failures.size > 1000) failures.delete(failures.keys().next().value);
  }

  async function renderForRequest(id, version, idList) {
    if (waitingRequests >= maxWaiting) throw new OverloadedError('Too many requests waiting for previews.');
    waitingRequests += 1;
    try {
      return await renderOnce(id, version, idList);
    } finally {
      waitingRequests -= 1;
    }
  }

  function renderOnce(id, version, idList) {
    const key = `${id}:${version}`;
    if (inFlight.has(key)) return inFlight.get(key);
    if (recentlyFailed(key)) return Promise.resolve(null);
    const job = limit(async () => {
      const edges = await loadEdges(idList.split(';').filter(Boolean));
      const webp = await render(edges);
      if (!webp) {
        const withGeometry = edges.filter((edge) => parseRouteCoordinates([edge]).length).length;
        recordFailure(id, key, `only ${withGeometry} of ${edges.length} route segments have coordinates, too few to draw the route`,
          missingGeometryBackoffMs);
        return null;
      }
      const image = webp.toString('base64');
      await store({ id, idList, image, version });
      failures.delete(key);
      return image;
    }).catch((error) => {
      if (error instanceof OverloadedError) throw error;
      recordFailure(id, key, error.message);
      return null;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
    return job;
  }

  app.get('/tour-preview/:file', async (req, res, next) => {
    try {
      const match = /^(.+)\.webp$/.exec(req.params.file);
      if (!match || !UUID.test(match[1])) return res.sendStatus(404);
      const id = match[1].toLowerCase();
      const tour = await loadTour(id);
      const version = routePreviewVersion(tour?.idListTravelTimes);
      if (!version) return res.sendStatus(404);

      // Weak: the version identifies the route, while upstream tile data can change
      // the bytes of a later re-render slightly.
      const etag = `W/"${version}"`;
      const cacheControl = req.query.v === version
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=60, stale-while-revalidate=300';
      const ifNoneMatch = String(req.headers['if-none-match'] || '')
        .split(',').map((tag) => tag.trim().replace(/^W\//, ''));
      if (ifNoneMatch.includes(`"${version}"`)) {
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', cacheControl);
        return res.sendStatus(304);
      }

      let image = tour.previewImageVersion === version ? tour.previewImage : null;
      if (!image && enabled()) {
        try {
          image = await renderForRequest(id, version, tour.idListTravelTimes);
        } catch (error) {
          if (!(error instanceof OverloadedError)) throw error;
          res.setHeader('Retry-After', '5');
          res.setHeader('Cache-Control', 'no-store');
          return res.sendStatus(503);
        }
      }
      // The app shows the route SVG when the image is unavailable.
      if (!image) {
        res.setHeader('Cache-Control', 'no-store');
        return res.sendStatus(404);
      }

      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.type('image/webp').send(Buffer.from(image, 'base64'));
    } catch (error) {
      next(error);
    }
  });
}

// Short, separate statements: no transaction stays open while tiles are fetched.
function loadTourFromDb(id) {
  return cds.ql.SELECT.one.from('hwb.db.Tours')
    .columns('idListTravelTimes', 'previewImage', 'previewImageVersion')
    .where({ ID: id });
}

// Returns every segment of the route in order. Segments without geometry carry the positions
// of their end points if known, so the image shows them as a gap, never as a shorter route.
async function loadEdgesFromDb(ids) {
  const { SELECT } = cds.ql;
  const rows = await SELECT.from('hwb.db.TravelTimes')
    .columns('ID', 'fromPoi', 'toPoi', 'positionString')
    .where({ ID: { in: ids } });
  const byId = new Map(rows.map((row) => [row.ID, row]));
  const incomplete = rows.filter((row) => !parseRouteCoordinates([row]).length);
  const positions = new Map();
  if (incomplete.length) {
    const poiIds = [...new Set(incomplete.flatMap((row) => [row.fromPoi, row.toPoi]).filter(Boolean))];
    for (const entity of ['hwb.db.Stampboxes', 'hwb.db.ParkingSpots']) {
      const pois = await SELECT.from(entity).columns('ID', 'longitude', 'latitude').where({ ID: { in: poiIds } });
      for (const { ID, longitude, latitude } of pois) {
        const [position] = parseRouteCoordinates([{ positionString: `${longitude ?? ''};${latitude ?? ''};0` }]);
        if (position) positions.set(ID, position);
      }
    }
  }
  return ids.map((id) => {
    const { positionString, fromPoi, toPoi } = byId.get(id) ?? {};
    return { ID: id, positionString, from: positions.get(fromPoi), to: positions.get(toPoi) };
  });
}

function storePreviewInDb({ id, idList, image, version }) {
  // Only if the route did not change while rendering.
  return cds.ql.UPDATE('hwb.db.Tours')
    .set({ previewImage: image, previewImageVersion: version })
    .where({ ID: id, idListTravelTimes: idList });
}

module.exports = { registerTourPreviewRoute, loadEdgesFromDb, createLimiter, OverloadedError };

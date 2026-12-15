const crypto = require('node:crypto');

// Renders tour map previews strictly in the background. Requests only enqueue
// work and never wait for it: the app shows the route SVG until
// previewImageVersion is set. A small concurrency limit protects the instance CPU
// and the tile provider; failures back off so broken tours are not retried
// on every list request.
function createMapPreviewQueue({
  enabled = () => true,
  loadEdges,
  render,
  store,
  // Runs fn(context) detached from the request; the service passes a cds.spawn transaction.
  spawn = (fn) => setImmediate(() => fn()),
  concurrency = 2,
  maxQueued = 500,
  retryMs = 10 * 60 * 1000,
  log = console,
  now = Date.now,
}) {
  const pending = [];
  const known = new Set();
  const failures = new Map();
  let active = 0;
  let idleWaiters = [];

  function key(tourId, idList) {
    return `${tourId}:${idList}`;
  }

  function schedule(tourId, idList) {
    if (!tourId || !idList || !enabled()) return false;
    const jobKey = key(tourId, idList);
    if (known.has(jobKey) || pending.length >= maxQueued) return false;
    if (now() - (failures.get(tourId) || 0) < retryMs) return false;
    known.add(jobKey);
    pending.push({ tourId, idList, jobKey });
    pump();
    return true;
  }

  function pump() {
    while (active < concurrency && pending.length) {
      const job = pending.shift();
      active += 1;
      spawn((context) => run(job, context));
    }
    if (!active && !pending.length) {
      const waiters = idleWaiters;
      idleWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
  }

  async function run(job, context) {
    try {
      const ids = job.idList.split(';').filter(Boolean);
      const edges = await loadEdges(ids, context);
      const webp = await render(edges);
      if (!webp) {
        failures.set(job.tourId, now());
        return;
      }
      failures.delete(job.tourId);
      await store({
        tourId: job.tourId,
        idList: job.idList,
        image: webp.toString('base64'),
        version: crypto.createHash('sha256').update(webp).digest('hex').slice(0, 16),
      }, context);
    } catch (error) {
      failures.set(job.tourId, now());
      log.warn(`Map preview for tour ${job.tourId} failed: ${error.message}`);
    } finally {
      known.delete(job.jobKey);
      active -= 1;
      pump();
    }
  }

  return {
    schedule,
    /** Resolves once no job is queued or running (for tests and shutdown). */
    idle: () => (active || pending.length ? new Promise((resolve) => idleWaiters.push(resolve)) : Promise.resolve()),
    stats: () => ({ active, queued: pending.length }),
  };
}

module.exports = { createMapPreviewQueue };

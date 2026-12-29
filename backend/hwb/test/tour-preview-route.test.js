const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const { registerTourPreviewRoute, createLimiter, OverloadedError } = require('../srv/tour-preview-route');
const { routePreviewVersion } = require('../srv/tour-preview-map');

const ID = '296c8cac-26cb-405e-bf8a-15b74cdd5201';
const ROUTE = 'e1;e2';
const VERSION = routePreviewVersion(ROUTE);
const IMAGE = Buffer.from('RIFF0000WEBPVP8 fake');

async function withServer(options, run) {
  const app = express();
  const calls = { loadTour: 0, render: 0, store: [] };
  const tours = new Map(Object.entries(options.tours || {}));
  registerTourPreviewRoute(app, {
    enabled: () => true,
    log: { warn() {} },
    loadTour: async (id) => { calls.loadTour += 1; return tours.get(id) || null; },
    loadEdges: async (ids) => ids.map((ID) => ({ ID })),
    render: async (edges) => { calls.render += 1; return options.render ? options.render(edges) : IMAGE; },
    store: async (preview) => { calls.store.push(preview); },
    ...options.route,
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, calls);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const stored = { [ID]: { idListTravelTimes: ROUTE, previewImage: IMAGE.toString('base64'), previewImageVersion: VERSION } };
const notRendered = { [ID]: { idListTravelTimes: ROUTE, previewImage: null, previewImageVersion: null } };

test('serves a stored image for the current route immutably without rendering', async () => {
  await withServer({ tours: stored }, async (base, calls) => {
    const response = await fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(response.headers.get('etag'), `W/"${VERSION}"`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), IMAGE);
    assert.equal(calls.render, 0);
  });
});

test('renders on demand inside the request, stores the result and deduplicates concurrent requests', async () => {
  await withServer({
    tours: notRendered,
    render: async () => { await new Promise((r) => setTimeout(r, 20)); return IMAGE; },
  }, async (base, calls) => {
    const responses = await Promise.all([1, 2, 3].map(() => fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`)));
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), IMAGE);
    }
    assert.equal(calls.render, 1);
    assert.deepEqual(calls.store, [{ id: ID, idList: ROUTE, image: IMAGE.toString('base64'), version: VERSION }]);
  });
});

test('re-renders when the stored image belongs to an older route', async () => {
  const tours = { [ID]: { ...stored[ID], previewImageVersion: routePreviewVersion('old;route') } };
  await withServer({ tours }, async (base, calls) => {
    assert.equal((await fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`)).status, 200);
    assert.equal(calls.render, 1);
  });
});

test('failed renders answer with a non-cacheable 404 and back off', async () => {
  await withServer({ tours: notRendered, render: async () => { throw new Error('tiles down'); } }, async (base, calls) => {
    for (let i = 0; i < 3; i += 1) {
      const response = await fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.equal(calls.render, 1, 'retries wait for the back-off');
  });
});

test('answers 304 for a matching ETag and keeps short caching for other versions', async () => {
  await withServer({ tours: stored }, async (base) => {
    const notModified = await fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`, { headers: { 'If-None-Match': `W/"${VERSION}"` } });
    assert.equal(notModified.status, 304);
    const other = await fetch(`${base}/tour-preview/${ID}.webp?v=outdated`);
    assert.equal(other.status, 200);
    assert.equal(other.headers.get('cache-control'), 'public, max-age=60, stale-while-revalidate=300');
  });
});

test('rejects malformed ids without touching the database and 404s unknown tours', async () => {
  await withServer({ tours: stored }, async (base, calls) => {
    for (const path of ['not-a-uuid.webp', `${ID}.png`, `${ID}`, '..%2F..%2Fetc.webp']) {
      assert.equal((await fetch(`${base}/tour-preview/${path}`)).status, 404, path);
    }
    assert.equal(calls.loadTour, 0);
    assert.equal((await fetch(`${base}/tour-preview/30571653-e996-4ee5-bde3-d95674a0febb.webp`)).status, 404);
  });
});

test('the limiter caps concurrency and rejects work beyond the waiting limit', async () => {
  const limit = createLimiter(2, 1);
  let running = 0, peak = 0;
  const task = () => limit(async () => {
    running += 1; peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 10));
    running -= 1;
  });
  const results = await Promise.allSettled([task(), task(), task(), task()]);
  assert.equal(peak, 2);
  assert.equal(results.filter((r) => r.status === 'rejected' && r.reason instanceof OverloadedError).length, 1);
});

test('caps requests waiting on renders, including those sharing one in-flight job', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  await withServer({ tours: notRendered, render: async () => { await gate; return IMAGE; }, route: { maxWaiting: 2 } }, async (base, calls) => {
    const url = `${base}/tour-preview/${ID}.webp?v=${VERSION}`;
    const waiting = [fetch(url), fetch(url)];
    await new Promise((r) => setTimeout(r, 30));
    const rejected = await fetch(url);
    assert.equal(rejected.status, 503);
    assert.equal(rejected.headers.get('retry-after'), '5');
    release();
    for (const response of await Promise.all(waiting)) assert.equal(response.status, 200);
    assert.equal(calls.render, 1);
  });
});

test('logs the reason of a failing preview once and waits longer before each retry', async () => {
  let time = 0;
  let broken = true;
  const warnings = [];
  await withServer({
    tours: notRendered,
    render: async () => { if (broken) throw new Error('tiles down'); return IMAGE; },
    route: { now: () => time, log: { warn: (message) => warnings.push(message) } },
  }, async (base, calls) => {
    const status = async () => (await fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`)).status;
    assert.equal(await status(), 404);
    time += 60_000;
    assert.equal(await status(), 404);
    assert.equal(calls.render, 2);
    time += 60_000;
    assert.equal(await status(), 404);
    assert.equal(calls.render, 2, 'the second back-off is longer');
    assert.deepEqual(warnings, [`Map preview for tour ${ID} failed: tiles down`]);
    broken = false;
    time += 60_000;
    assert.equal(await status(), 200);
  });
});

test('a route without geometry names its reason and is not rendered again soon', async () => {
  let time = 0;
  const warnings = [];
  await withServer({
    tours: notRendered,
    render: async () => null,
    route: { now: () => time, log: { warn: (message) => warnings.push(message) } },
  }, async (base, calls) => {
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`)).status, 404);
      time += 60 * 60_000;
    }
    assert.equal(calls.render, 1);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /only 0 of 2 route segments have coordinates/);
  });
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const { registerTourPreviewRoute } = require('../srv/tour-preview-route');

const ID = '296c8cac-26cb-405e-bf8a-15b74cdd5201';
const IMAGE = Buffer.from('RIFF0000WEBPVP8 fake');
const VERSION = '0123456789abcdef';

async function withServer(loadPreview, run) {
  const app = express();
  const requested = [];
  registerTourPreviewRoute(app, {
    loadPreview: async (id) => { requested.push(id); return loadPreview(id); },
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, requested);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const stored = async (id) => id === ID
  ? { previewImage: IMAGE.toString('base64'), previewImageVersion: VERSION }
  : null;

test('serves the stored preview as an immutable WebP for the current version', async () => {
  await withServer(stored, async (base) => {
    const response = await fetch(`${base}/tour-preview/${ID}.webp?v=${VERSION}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(response.headers.get('etag'), `"${VERSION}"`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), IMAGE);
  });
});

test('revalidates outdated or missing versions and answers conditional requests with 304', async () => {
  await withServer(stored, async (base) => {
    const stale = await fetch(`${base}/tour-preview/${ID}.webp?v=outdated`);
    assert.equal(stale.status, 200);
    assert.equal(stale.headers.get('cache-control'), 'public, max-age=60, stale-while-revalidate=300');
    const notModified = await fetch(`${base}/tour-preview/${ID}.webp`, { headers: { 'If-None-Match': `"${VERSION}"` } });
    assert.equal(notModified.status, 304);
  });
});

test('rejects malformed ids without touching the database and 404s missing previews', async () => {
  await withServer(stored, async (base, requested) => {
    for (const path of ['not-a-uuid.webp', `${ID}.png`, `${ID}`, '..%2F..%2Fetc.webp']) {
      assert.equal((await fetch(`${base}/tour-preview/${path}`)).status, 404, path);
    }
    assert.equal(requested.length, 0);
    const missing = await fetch(`${base}/tour-preview/30571653-e996-4ee5-bde3-d95674a0febb.webp`);
    assert.equal(missing.status, 404);
  });
});

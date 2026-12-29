const assert = require('node:assert/strict');
const { test } = require('node:test');
const sharp = require('sharp');
const cds = require('@sap/cds/lib');
const {
  ALLOWED_WIDTHS,
  normalizeRequestedWidth,
  negotiateImageFormat,
  createImageVariant,
} = require('../srv/image-processing');
const { computeEtag, matchesIfNoneMatch, getImageVariant, invalidateImageCachesAfterCommit } = require('../srv/image-cache');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    admin: { password: 'pass', roles: ['admin', 'authenticated-user'] },
    alice: { password: 'pass', roles: ['authenticated-user'] },
  },
};

const server = cds.test('serve', 'all', '--in-memory');
const authHeaders = (user = 'admin') => ({
  authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`,
});
const request = (path, options = {}, user = 'admin') =>
  fetch(`${server.url}${path}`, {
    ...options,
    headers: { ...authHeaders(user), ...options.headers },
  });

async function createPhotoFixture(width = 1024, height = 1024, format = 'webp') {
  const channels = 3;
  const raw = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * channels;
      const wave = Math.sin(x * 0.04) * Math.cos(y * 0.04);
      const hash = ((x * 73856093) ^ (y * 19349663)) & 0xff;
      raw[idx] = Math.max(0, Math.min(255, Math.floor((x / width) * 180 + wave * 35 + (hash % 29))));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.floor((y / height) * 170 + wave * 40 + (hash % 37))));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.floor(90 + ((x + y) / (width + height)) * 120 + (hash % 31))));
    }
  }
  const img = sharp(raw, { raw: { width, height, channels } });
  if (format === 'png') return img.png().toBuffer();
  if (format === 'jpeg') return img.jpeg({ quality: 85 }).toBuffer();
  return img.webp({ quality: 70 }).toBuffer();
}

async function createAnimatedWebpFixture() {
  const frame1 = await sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 22, g: 131, b: 89, alpha: 1 } },
  }).raw().toBuffer();
  const frame2 = await sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 200, g: 90, b: 40, alpha: 1 } },
  }).raw().toBuffer();
  const stacked = Buffer.concat([frame1, frame2]);
  return sharp(stacked, { raw: { width: 64, height: 128, channels: 4, pages: 2, pageHeight: 64 } })
    .webp({ delay: [100, 100] })
    .toBuffer();
}

test('normalizeRequestedWidth snaps to allowed buckets and rejects invalid inputs', () => {
  assert.deepEqual(ALLOWED_WIDTHS, [128, 256, 512, 1024]);
  assert.equal(normalizeRequestedWidth(undefined), null);
  assert.equal(normalizeRequestedWidth(null), null);
  assert.equal(normalizeRequestedWidth(''), null);
  assert.equal(normalizeRequestedWidth('   '), null);
  assert.equal(normalizeRequestedWidth('abc'), null);
  assert.equal(normalizeRequestedWidth(0), null);
  assert.equal(normalizeRequestedWidth(-50), null);
  assert.equal(normalizeRequestedWidth(32), 128);
  assert.equal(normalizeRequestedWidth(128), 128);
  assert.equal(normalizeRequestedWidth('129'), 256);
  assert.equal(normalizeRequestedWidth(256), 256);
  assert.equal(normalizeRequestedWidth(300), 512);
  assert.equal(normalizeRequestedWidth(513), 1024);
  assert.equal(normalizeRequestedWidth(4096), 1024);
  assert.equal(normalizeRequestedWidth(['200', '900']), 256);
});

test('negotiateImageFormat prefers avif for thumbnails, otherwise webp, and respects q=0', () => {
  const both = 'image/avif,image/webp,image/*,*/*;q=0.8';
  assert.equal(negotiateImageFormat(both, 128), 'avif');
  assert.equal(negotiateImageFormat(both, 256), 'avif');
  // Encoding AVIF at these sizes takes longer than the saved bytes.
  assert.equal(negotiateImageFormat(both, 512), 'webp');
  assert.equal(negotiateImageFormat(both, 1024), 'webp');
  assert.equal(negotiateImageFormat(both, null), 'webp');
  assert.equal(negotiateImageFormat('image/avif', null), 'avif');
  assert.equal(negotiateImageFormat('image/webp,image/png,*/*;q=0.8', 128), 'webp');
  assert.equal(negotiateImageFormat('image/avif;q=0, image/webp;q=0.9', 128), 'webp');
  assert.equal(negotiateImageFormat('image/webp;q=0, image/png'), null);
  assert.equal(negotiateImageFormat('*/*'), null);
  assert.equal(negotiateImageFormat(undefined), null);
});

test('createImageVariant reduces bytes dramatically for 128px/256px WebP & AVIF and skips animated/SVG', async () => {
  const originalWebp = await createPhotoFixture(1024, 1024, 'webp');
  const w128Webp = await createImageVariant(originalWebp, 'image/webp', { width: 128, format: 'webp' });
  const w256Webp = await createImageVariant(originalWebp, 'image/webp', { width: 256, format: 'webp' });
  const w128Avif = await createImageVariant(originalWebp, 'image/webp', { width: 128, format: 'avif' });

  assert.equal(w128Webp.changed, true);
  assert.equal(w128Webp.mimeType, 'image/webp');
  assert.equal((await sharp(w128Webp.content).metadata()).width, 128);
  assert.ok(w128Webp.content.length < originalWebp.length * 0.25, `expected >=75% reduction, got ${w128Webp.content.length} vs ${originalWebp.length}`);

  assert.equal(w256Webp.changed, true);
  assert.equal((await sharp(w256Webp.content).metadata()).width, 256);
  assert.ok(w256Webp.content.length < originalWebp.length * 0.5, `expected >=50% reduction, got ${w256Webp.content.length} vs ${originalWebp.length}`);

  assert.equal(w128Avif.changed, true);
  assert.equal(w128Avif.mimeType, 'image/avif');
  assert.equal((await sharp(w128Avif.content).metadata()).width, 128);
  assert.ok(w128Avif.content.length < originalWebp.length * 0.25);

  const animated = await createAnimatedWebpFixture();
  assert.equal((await sharp(animated, { animated: true }).metadata()).pages, 2);
  const animatedResult = await createImageVariant(animated, 'image/webp', { width: 32, format: 'avif' });
  assert.equal(animatedResult.changed, false);
  assert.deepEqual(animatedResult.content, animated);

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"></svg>');
  const svgResult = await createImageVariant(svg, 'image/svg+xml', { width: 128, format: 'webp' });
  assert.equal(svgResult.changed, false);
  assert.deepEqual(svgResult.content, svg);
});

test('viewers share an encoded variant until images are withdrawn', async () => {
  const source = await createPhotoFixture(256, 256, 'webp');
  const options = { width: 128, format: 'webp' };
  const first = await getImageVariant(source, 'image/webp', options);
  assert.equal(await getImageVariant(Buffer.from(source), 'image/webp', options), first);
  assert.notEqual(await getImageVariant(source, 'image/webp', { ...options, format: 'avif' }), first);

  invalidateImageCachesAfterCommit({ on: (_event, handler) => handler() });
  assert.notEqual(await getImageVariant(source, 'image/webp', options), first);
});

test('ETag helpers match weak and strong tags cleanly', () => {
  const etag = computeEtag(Buffer.from('sample-image-bytes'));
  assert.match(etag, /^W\/"[0-9a-f]{16}"$/);
  assert.equal(matchesIfNoneMatch(etag, etag), true);
  assert.equal(matchesIfNoneMatch(etag.replace(/^W\//, ''), etag), true);
  assert.equal(matchesIfNoneMatch(`"other", ${etag}`, etag), true);
  assert.equal(matchesIfNoneMatch('*', etag), true);
  assert.equal(matchesIfNoneMatch('W/"0000000000000000"', etag), false);
  assert.equal(matchesIfNoneMatch(undefined, etag), false);
});

test('CAP serves right-sized variants, negotiates format, sets Cache-Control/Vary/ETag, and returns 304', async () => {
  const id = '50000000-0000-4000-8000-000000000001';
  const originalPng = await createPhotoFixture(1024, 1024, 'png');
  const create = await request('/odata/v4/api/Attachments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ID: id, filename: 'avatar.png', mimeType: 'image/png' }),
  });
  assert.equal(create.status, 201, await create.text());

  const upload = await request(`/odata/v4/api/Attachments(${id})/content`, {
    method: 'PUT',
    headers: { 'content-type': 'image/png' },
    body: originalPng,
  });
  assert.ok(upload.ok, await upload.text());

  // Full stored image (1024px WebP)
  const fullRes = await request(`/odata/v4/api/Attachments(${id})/content`, {
    headers: { accept: 'image/webp,*/*;q=0.8' },
  });
  assert.equal(fullRes.status, 200);
  const fullBytes = Buffer.from(await fullRes.arrayBuffer());
  const fullEtag = fullRes.headers.get('etag');
  assert.ok(fullEtag, 'expected ETag header');
  assert.match(fullRes.headers.get('vary') || '', /\bAccept\b/i);
  assert.match(fullRes.headers.get('vary') || '', /\bAuthorization\b/i);
  assert.equal(fullRes.headers.get('cache-control'), 'private, no-cache');

  // If-None-Match -> 304 Not Modified on cached hit
  const notModified = await request(`/odata/v4/api/Attachments(${id})/content`, {
    headers: { accept: 'image/webp,*/*;q=0.8', 'if-none-match': fullEtag },
  });
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get('etag'), fullEtag);
  assert.equal((await notModified.arrayBuffer()).byteLength, 0);

  // ?w=128 via V4 and V2
  for (const path of [
    `/odata/v4/api/Attachments(${id})/content?w=100`,
    `/odata/v2/api/Attachments/${id}/content?w=128`,
  ]) {
    const res = await request(path, { headers: { accept: 'image/webp,*/*;q=0.8' } });
    assert.equal(res.status, 200, `failed for ${path}`);
    assert.match(res.headers.get('content-type') || '', /image\/webp/);
    assert.ok(res.headers.get('etag'));
    assert.notEqual(res.headers.get('etag'), fullEtag);
    assert.match(res.headers.get('vary') || '', /Accept/i);
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal((await sharp(bytes).metadata()).width, 128);
    assert.ok(bytes.length < fullBytes.length * 0.25, `expected 128px WebP (${bytes.length}B) < 25% of full (${fullBytes.length}B)`);
  }

  // AVIF negotiation with ?w=128
  const avifRes = await request(`/odata/v4/api/Attachments(${id})/content?w=128`, {
    headers: { accept: 'image/avif,image/webp,*/*;q=0.8' },
  });
  assert.equal(avifRes.status, 200);
  assert.match(avifRes.headers.get('content-type') || '', /image\/avif/);
  const avifEtag = avifRes.headers.get('etag');
  const avifBytes = Buffer.from(await avifRes.arrayBuffer());
  assert.equal((await sharp(avifBytes).metadata()).width, 128);
  assert.ok(avifBytes.length < fullBytes.length * 0.25);

  // The full picture goes out as stored, also to apps that accept AVIF and ask without a width.
  for (const query of ['', '?w=1024']) {
    const res = await request(`/odata/v2/api/Attachments/${id}/content${query}`, {
      headers: { accept: 'image/avif,image/webp,*/*' },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /image\/webp/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), fullBytes);
  }

  // 304 on AVIF variant
  const avif304 = await request(`/odata/v4/api/Attachments(${id})/content?w=128`, {
    headers: { accept: 'image/avif,image/webp,*/*;q=0.8', 'if-none-match': avifEtag },
  });
  assert.equal(avif304.status, 304);
  assert.equal(avif304.headers.get('etag'), avifEtag);

  // 304 on V2 path
  const v2Res = await request(`/odata/v2/api/Attachments/${id}/content?w=256`, {
    headers: { accept: 'image/webp,*/*;q=0.8' },
  });
  assert.equal(v2Res.status, 200);
  const v2Etag = v2Res.headers.get('etag');
  await v2Res.arrayBuffer();
  const v2NotModified = await request(`/odata/v2/api/Attachments/${id}/content?w=256`, {
    headers: { accept: 'image/webp,*/*;q=0.8', 'if-none-match': v2Etag },
  });
  assert.equal(v2NotModified.status, 304);
});

test('large legacy images still stream in their original format', async () => {
  const ID = '50000000-0000-4000-8000-000000000002';
  const content = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><!--' +
    'x'.repeat(2 * 1024 * 1024) + '--></svg>');
  await cds.db.run(cds.ql.INSERT.into('hwb.db.Attachments_local').entries({
    ID, content, mimeType: 'image/svg+xml', filename: 'legacy.svg',
  }));

  const response = await request(`/odata/v4/api/Attachments(${ID})/content?w=128`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /image\/svg\+xml/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), content);
});

test('damaged and empty stored images do not break or bloat thumbnails', async () => {
  const jpeg = await createPhotoFixture(1024, 768, 'jpeg');
  const stored = [
    { ID: '50000000-0000-4000-8000-000000000003', content: jpeg.subarray(0, jpeg.length / 2) },
    { ID: '50000000-0000-4000-8000-000000000004', content: Buffer.alloc(0) },
    { ID: '50000000-0000-4000-8000-000000000005', content: Buffer.from('not an image') },
  ];
  await cds.db.run(cds.ql.INSERT.into('hwb.db.Attachments_local')
    .entries(stored.map(row => ({ ...row, mimeType: 'image/jpeg', filename: 'damaged.jpg' }))));
  const read = ({ ID }) => request(`/odata/v2/api/Attachments/${ID}/content?w=128`, { headers: { accept: 'image/webp,*/*' } });

  const cutOff = await read(stored[0]);
  assert.equal(cutOff.status, 200);
  assert.equal((await sharp(Buffer.from(await cutOff.arrayBuffer())).metadata()).width, 128);
  // No content is answered like an attachment without a file, not as an empty image.
  assert.equal((await read(stored[1])).status, 204);
  const unreadable = await read(stored[2]);
  assert.equal(unreadable.status, 200);
  assert.deepEqual(Buffer.from(await unreadable.arrayBuffer()), stored[2].content);
});

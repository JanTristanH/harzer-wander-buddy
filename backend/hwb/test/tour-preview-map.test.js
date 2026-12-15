const assert = require('node:assert/strict');
const { test } = require('node:test');
const sharp = require('sharp');
const { renderTourMapPreview, computeViewport } = require('../srv/tour-preview-map');

const TEMPLATE = 'https://tiles.example/{z}/{x}/{y}.png';
const route = [{ positionString: '10.60;51.80;0;10.63;51.82;0;10.66;51.81;0;' }];

function solidTile() {
  return sharp({ create: { width: 256, height: 256, channels: 3, background: '#d8e8d0' } }).png().toBuffer();
}

test('renders a compact WebP map preview from fetched tiles with the route on top', async () => {
  const requested = [];
  const image = await renderTourMapPreview(route, {
    template: TEMPLATE,
    fetchTileImpl: async (template, z, x, y) => {
      assert.equal(template, TEMPLATE);
      requested.push([z, x, y]);
      return solidTile();
    },
  });
  assert.match(image, /^data:image\/webp;base64,/);
  const buffer = Buffer.from(image.split(',')[1], 'base64');
  const meta = await sharp(buffer).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.width, 320);
  assert.equal(meta.height, 240);
  assert.ok(buffer.length < 30000, `expected compact image, got ${buffer.length} bytes`);
  assert.ok(requested.length >= 1 && requested.length <= 16);
  assert.ok(requested.every(([z]) => z === requested[0][0]));
});

test('skips map rendering when tiles are disabled or geometry is invalid', async () => {
  const fetchTileImpl = async () => assert.fail('no tile must be fetched');
  assert.equal(await renderTourMapPreview(route, { template: null, fetchTileImpl }), null);
  assert.equal(await renderTourMapPreview([{ positionString: 'NaN;x;0;' }], { template: TEMPLATE, fetchTileImpl }), null);
  assert.equal(await renderTourMapPreview([], { template: TEMPLATE, fetchTileImpl }), null);
});

test('propagates tile failures so the caller can fall back to the SVG preview', async () => {
  await assert.rejects(renderTourMapPreview(route, {
    template: TEMPLATE,
    fetchTileImpl: async () => { throw new Error('offline'); },
  }), /offline/);
});

test('viewport keeps the whole route inside the padded thumbnail', () => {
  const coordinates = [[10.6, 51.8], [10.63, 51.82], [10.66, 51.81]];
  const viewport = computeViewport(coordinates);
  for (const point of viewport.world) {
    const [x, y] = viewport.project(point);
    assert.ok(x >= 29 && x <= 291, `x=${x}`);
    assert.ok(y >= 29 && y <= 211, `y=${y}`);
  }
});

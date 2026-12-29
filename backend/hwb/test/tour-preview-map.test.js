const assert = require('node:assert/strict');
const { test } = require('node:test');
const sharp = require('sharp');
const { renderTourMapPreview, computeViewport, assertSameProviderTemplate, routePreviewVersion, routeLines } = require('../srv/tour-preview-map');

const TEMPLATE = 'https://tiles.example/planet/{z}/{x}/{y}.pbf';
const route = [{ positionString: '10.60;51.80;0;10.63;51.82;0;10.66;51.81;0;' }];
const resolveTemplate = async () => TEMPLATE;

// Minimal Mapbox Vector Tile: one "water" layer with a polygon covering the tile.
async function waterTile() {
  const { PbfWriter } = await import('pbf');
  const zigzag = (n) => (n << 1) ^ (n >> 31);
  const command = (id, count) => (count << 3) | id;
  const ring = [[-64, -64], [4160, -64], [4160, 4160], [-64, 4160]];
  const geometry = [command(1, 1), zigzag(ring[0][0]), zigzag(ring[0][1]), command(2, 3)];
  for (let i = 1; i < ring.length; i += 1) {
    geometry.push(zigzag(ring[i][0] - ring[i - 1][0]), zigzag(ring[i][1] - ring[i - 1][1]));
  }
  geometry.push(command(7, 1));
  const pbf = new PbfWriter();
  pbf.writeMessage(3, (_, layer) => {
    layer.writeVarintField(15, 2);
    layer.writeStringField(1, 'water');
    layer.writeMessage(2, (__, feature) => {
      feature.writePackedVarint(2, [0, 0]);
      feature.writeVarintField(3, 3);
      feature.writePackedVarint(4, geometry);
    });
    layer.writeStringField(3, 'class');
    layer.writeMessage(4, (__, value) => value.writeStringField(1, 'lake'));
    layer.writeVarintField(5, 4096);
  });
  return Buffer.from(pbf.finish());
}

test('renders a compact WebP preview from vector tiles with the route on top', async () => {
  const tile = await waterTile();
  const requested = [];
  const image = await renderTourMapPreview(route, {
    tileJson: 'https://tiles.example/planet',
    resolveTemplate,
    fetchTileImpl: async (template, z, x, y) => {
      assert.equal(template, TEMPLATE);
      requested.push([z, x, y]);
      return tile;
    },
  });
  assert.ok(Buffer.isBuffer(image));
  const buffer = image;
  const meta = await sharp(buffer).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.width, 320);
  assert.equal(meta.height, 240);
  assert.ok(buffer.length < 30000, `expected compact image, got ${buffer.length} bytes`);
  assert.ok(requested.length >= 1 && requested.length <= 16);
  assert.ok(requested.every(([z]) => z === requested[0][0] && z <= 14));

  // The corner is away from the route and must show the water fill (#b7d2ec).
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  const offset = (4 * info.width + 4) * info.channels;
  const [r, g, b] = data.subarray(offset, offset + 3);
  assert.ok(Math.abs(r - 0xb7) < 12 && Math.abs(g - 0xd2) < 12 && Math.abs(b - 0xec) < 12, `rgb(${r},${g},${b})`);
});

test('skips map rendering when tiles are disabled or geometry is invalid', async () => {
  const fetchTileImpl = async () => assert.fail('no tile must be fetched');
  assert.equal(await renderTourMapPreview(route, { tileJson: null, resolveTemplate, fetchTileImpl }), null);
  assert.equal(await renderTourMapPreview([{ positionString: 'NaN;x;0;' }], { tileJson: 'x', resolveTemplate, fetchTileImpl }), null);
  assert.equal(await renderTourMapPreview([], { tileJson: 'x', resolveTemplate, fetchTileImpl }), null);
});

test('propagates tile failures so the caller can fall back to the SVG preview', async () => {
  await assert.rejects(renderTourMapPreview(route, {
    tileJson: 'x',
    resolveTemplate,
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

test('tile templates must stay on the configured HTTPS provider host', () => {
  const tileJson = 'https://tiles.openfreemap.org/planet';
  assert.doesNotThrow(() => assertSameProviderTemplate(tileJson, 'https://tiles.openfreemap.org/planet/2026/{z}/{x}/{y}.pbf'));
  for (const template of [
    'http://tiles.openfreemap.org/{z}/{x}/{y}.pbf',
    'https://169.254.169.254/{z}/{x}/{y}',
    'https://tiles.openfreemap.org.evil.example/{z}/{x}/{y}.pbf',
    'https://localhost:4004/{z}/{x}/{y}',
    'https://tiles.openfreemap.org{z}/{x}/{y}.pbf',
  ]) {
    assert.throws(() => assertSameProviderTemplate(tileJson, template), /must use HTTPS/, template);
  }
});

test('preview versions are derived from the route', () => {
  assert.equal(routePreviewVersion(''), null);
  assert.match(routePreviewVersion('a;b'), /^[0-9a-f]{16}$/);
  assert.equal(routePreviewVersion('a;b'), routePreviewVersion('a;b'));
  assert.notEqual(routePreviewVersion('a;b'), routePreviewVersion('a;c'));
});

test('segments without geometry become a dashed gap instead of a shorter route', async () => {
  const first = { positionString: '10.60;51.80;0;10.61;51.81;0;' };
  const last = { positionString: '10.65;51.80;0;10.66;51.81;0;' };
  // A gap in the middle joins its neighbours, through its own end points where known.
  assert.deepEqual(routeLines([first, { from: [10.62, 51.82] }, last]), {
    startKnown: true,
    lines: [
      { gap: false, points: [[10.60, 51.80], [10.61, 51.81]] },
      { gap: true, points: [[10.61, 51.81], [10.62, 51.82], [10.65, 51.80]] },
      { gap: false, points: [[10.65, 51.80], [10.66, 51.81]] },
    ],
  });
  // Complete routes stay one line.
  assert.equal(routeLines([first, last]).lines.length, 1);
  // Unknown ends are left out, and an unknown start gets no parking marker.
  assert.deepEqual(routeLines([{}, last, {}]), {
    startKnown: false,
    lines: [{ gap: false, points: [[10.65, 51.80], [10.66, 51.81]] }],
  });
  // End points alone are no route.
  assert.equal(routeLines([{ from: [10.6, 51.8], to: [10.7, 51.9] }]), null);

  const tile = await waterTile();
  const options = { tileJson: 'https://tiles.example/planet', resolveTemplate, fetchTileImpl: async () => tile };
  const image = await renderTourMapPreview([first, {}, last], options);
  assert.equal((await sharp(image).metadata()).width, 320);
});

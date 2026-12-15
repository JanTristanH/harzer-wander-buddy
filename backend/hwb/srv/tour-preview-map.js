// Renders the tour list thumbnail as one small WebP: a muted raster map from
// standard XYZ tiles with the real route drawn on top. The result is cached on
// Tours.previewImage, so tiles are only requested once per tour geometry.
const fetch = require('node-fetch');
const sharp = require('sharp');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { getProxyForUrl } = require('proxy-from-env');
const { parseRouteCoordinates } = require('./tour-preview');

const WIDTH = 320;
const HEIGHT = 240;
const PADDING = 30;
const TILE_SIZE = 256;
const MAX_ZOOM = 16;
const MAX_TILES = 16;
const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const USER_AGENT = 'HarzerWanderBuddy-TourPreview/1.0 (+https://github.com/JanTristanH/harzer-wander-buddy)';

function tileUrlTemplate() {
  const configured = process.env.TOUR_PREVIEW_TILE_URL;
  if (configured === undefined) return DEFAULT_TILE_URL;
  const value = configured.trim();
  return value && value !== 'off' ? value : null;
}

const tileCache = new Map();
const TILE_CACHE_LIMIT = 256;

async function fetchTile(template, z, x, y) {
  const url = template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  if (tileCache.has(url)) {
    const cached = tileCache.get(url);
    tileCache.delete(url);
    tileCache.set(url, cached);
    return cached;
  }
  const proxy = getProxyForUrl(url);
  const response = await fetch(url, {
    agent: proxy ? new HttpsProxyAgent(proxy) : undefined,
    headers: { 'User-Agent': USER_AGENT },
    timeout: 5000,
    size: 1024 * 1024,
  });
  if (!response.ok) throw new Error(`Tile ${z}/${x}/${y} failed with HTTP ${response.status}`);
  const buffer = await response.buffer();
  tileCache.set(url, buffer);
  if (tileCache.size > TILE_CACHE_LIMIT) tileCache.delete(tileCache.keys().next().value);
  return buffer;
}

// Web Mercator in tile pixels at zoom 0.
function mercator([lon, lat]) {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return [
    ((lon + 180) / 360) * TILE_SIZE,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE_SIZE,
  ];
}

function computeViewport(coordinates) {
  const world = coordinates.map(mercator);
  const xs = world.map((p) => p[0]);
  const ys = world.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const fit = Math.min(
    (WIDTH - 2 * PADDING) / Math.max(maxX - minX, 1e-9),
    (HEIGHT - 2 * PADDING) / Math.max(maxY - minY, 1e-9)
  );
  const fractionalZoom = Math.max(1, Math.min(MAX_ZOOM, Math.log2(fit)));
  const zoom = Math.ceil(fractionalZoom);
  // Tiles of the next integer zoom are downscaled by `scale` (0.5–1] for crisp detail.
  const scale = 2 ** (fractionalZoom - zoom);
  const factor = 2 ** zoom;
  const centerX = ((minX + maxX) / 2) * factor;
  const centerY = ((minY + maxY) / 2) * factor;
  const viewWidth = WIDTH / scale;
  const viewHeight = HEIGHT / scale;
  return {
    zoom,
    scale,
    left: centerX - viewWidth / 2,
    top: centerY - viewHeight / 2,
    viewWidth,
    viewHeight,
    project: ([x, y]) => [
      ((x * factor) - (centerX - viewWidth / 2)) * scale,
      ((y * factor) - (centerY - viewHeight / 2)) * scale,
    ],
    world,
  };
}

function routeOverlaySvg(points, start) {
  const polyline = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [sx, sy] = start.map((v) => Math.round(v));
  // The "P" is drawn as a path so the overlay does not depend on installed fonts.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
<g fill="none" stroke-linecap="round" stroke-linejoin="round">
<polyline points="${polyline}" stroke="#fff" stroke-width="8"/>
<polyline points="${polyline}" stroke="#2e6b4b" stroke-width="4"/>
</g>
<circle cx="${sx}" cy="${sy}" r="10" fill="#2e6b4b" stroke="#fff" stroke-width="3"/>
<path d="M${sx - 3} ${sy + 5}V${sy - 5}h3.4a3.1 3.1 0 0 1 0 6.2H${sx - 3}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>
</svg>`;
}

async function renderTourMapPreview(edges, { fetchTileImpl = fetchTile, template = tileUrlTemplate() } = {}) {
  if (!template) return null;
  const coordinates = parseRouteCoordinates(edges);
  if (coordinates.length < 2) return null;

  const viewport = computeViewport(coordinates);
  const { zoom, left, top, viewWidth, viewHeight } = viewport;
  const maxTile = 2 ** zoom - 1;
  const tx0 = Math.floor(left / TILE_SIZE), tx1 = Math.floor((left + viewWidth - 1) / TILE_SIZE);
  const ty0 = Math.max(0, Math.floor(top / TILE_SIZE)), ty1 = Math.min(maxTile, Math.floor((top + viewHeight - 1) / TILE_SIZE));
  const tiles = [];
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) tiles.push({ tx, ty });
  }
  if (!tiles.length || tiles.length > MAX_TILES) return null;

  const buffers = await Promise.all(tiles.map(({ tx, ty }) =>
    fetchTileImpl(template, zoom, ((tx % (maxTile + 1)) + maxTile + 1) % (maxTile + 1), ty)));

  const mosaicWidth = (tx1 - tx0 + 1) * TILE_SIZE;
  const mosaicHeight = (ty1 - ty0 + 1) * TILE_SIZE;
  const mosaic = await sharp({
    create: { width: mosaicWidth, height: mosaicHeight, channels: 3, background: '#eaf0e6' },
  })
    .composite(tiles.map(({ tx, ty }, index) => ({
      input: buffers[index],
      left: (tx - tx0) * TILE_SIZE,
      top: (ty - ty0) * TILE_SIZE,
    })))
    .png()
    .toBuffer();

  const cropLeft = Math.max(0, Math.round(left - tx0 * TILE_SIZE));
  const cropTop = Math.max(0, Math.round(top - ty0 * TILE_SIZE));
  const base = await sharp(mosaic)
    .extract({
      left: cropLeft,
      top: cropTop,
      width: Math.min(mosaicWidth - cropLeft, Math.round(viewWidth)),
      height: Math.min(mosaicHeight - cropTop, Math.round(viewHeight)),
    })
    .resize(WIDTH, HEIGHT, { fit: 'fill', kernel: 'lanczos3' })
    // Muted so the green route stays the most prominent element.
    .modulate({ saturation: 0.55, brightness: 1.04 })
    .png()
    .toBuffer();

  const stride = Math.max(1, Math.ceil(viewport.world.length / 120));
  const sampled = viewport.world.filter((_, i) => i % stride === 0 || i === viewport.world.length - 1);
  const overlay = routeOverlaySvg(sampled.map(viewport.project), viewport.project(viewport.world[0]));

  const webp = await sharp(base)
    .composite([{ input: Buffer.from(overlay), left: 0, top: 0 }])
    .webp({ quality: 58, effort: 5 })
    .toBuffer();
  return `data:image/webp;base64,${webp.toString('base64')}`;
}

module.exports = { renderTourMapPreview, computeViewport, tileUrlTemplate };

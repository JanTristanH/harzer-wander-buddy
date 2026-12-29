// Renders the tour list thumbnail as one small WebP buffer: a simplified map drawn from
// OpenFreeMap vector tiles (same source as the app's main map) with the real route
// on top. GET /tour-preview/<ID>.webp renders it on demand and caches it on
// Tours.previewImage, so tiles are only requested once per tour route. Only a handful
// of layers are drawn and no labels, which keeps rendering pure JS
// (MVT -> SVG -> sharp) without a native GL renderer.
const crypto = require('node:crypto');
const { default: fetch } = require('node-fetch');
const sharp = require('sharp');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { getProxyForUrl } = require('proxy-from-env');
const { parseRouteCoordinates } = require('./tour-preview');

const WIDTH = 320;
const HEIGHT = 240;
const PADDING = 30;
const TILE_SIZE = 256;
const MAX_ZOOM = 16;
const MAX_TILE_ZOOM = 14; // OpenFreeMap vector tiles end at z14 and overzoom from there.
const MAX_TILES = 16;
const DEFAULT_TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const USER_AGENT = 'HarzerWanderBuddy-TourPreview/1.0 (+https://github.com/JanTristanH/harzer-wander-buddy)';
const TILEJSON_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_TILEJSON_BYTES = 1024 * 1024;
const MAX_TILE_BYTES = 2 * 1024 * 1024;
const TILE_CACHE_BYTES = 32 * 1024 * 1024;
// Bump when the drawing changes so every client fetches a newly rendered image.
const PREVIEW_STYLE_VERSION = '2';

// Muted take on the OpenFreeMap "liberty" style so the green route stays prominent.
const COLORS = {
  background: '#f3f1ea',
  farmland: '#eef0de',
  grass: '#dde9cf',
  wood: '#cfe2bf',
  residential: '#ebe6df',
  building: '#e0dbd2',
  water: '#b7d2ec',
  roadCasing: '#d8d2c6',
  majorRoad: '#fbf1d6',
  minorRoad: '#ffffff',
  track: '#b9a68b',
};

function tileJsonUrl() {
  const configured = process.env.TOUR_PREVIEW_TILEJSON_URL;
  if (configured === undefined) return DEFAULT_TILEJSON_URL;
  const value = configured.trim();
  return value && value !== 'off' ? value : null;
}

/**
 * Version of a tour's preview image, derived from its route and the drawing style.
 * Any route change (via any API) yields a new version and therefore a new image URL.
 */
function routePreviewVersion(idListTravelTimes) {
  const idList = String(idListTravelTimes || '').trim();
  if (!idList) return null;
  return crypto.createHash('sha256').update(`${PREVIEW_STYLE_VERSION}:${idList}`).digest('hex').slice(0, 16);
}

function agentFor(url) {
  const proxy = getProxyForUrl(url);
  return proxy ? new HttpsProxyAgent(proxy) : undefined;
}

async function fetchBuffer(url, size) {
  const response = await fetch(url, {
    agent: agentFor(url),
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(5000),
    size,
    // Redirects could leave the configured provider; tiles are served directly.
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`${url} failed with HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

// The TileJSON URL is trusted configuration; its tile template must stay on the same
// HTTPS host so a compromised or misconfigured TileJSON cannot point the backend at
// internal or arbitrary destinations.
function assertSameProviderTemplate(tileJson, template) {
  const configured = new URL(tileJson);
  // Placeholders may only appear in the path, never in the authority.
  const authority = /^https:\/\/([^/?#]*)[/?#]/i.exec(template)?.[1] ?? '';
  const tiles = new URL(template.replace(/\{[xyz]\}/g, '0'));
  if (tiles.protocol !== 'https:' || authority.includes('{') || tiles.host !== configured.host) {
    throw new Error(`Tile template ${tiles.protocol}//${tiles.host} must use HTTPS on the configured provider ${configured.host}.`);
  }
}

let tileJsonCache = null;
async function resolveTileTemplate(url) {
  if (tileJsonCache && tileJsonCache.url === url && Date.now() - tileJsonCache.at < TILEJSON_TTL_MS) {
    return tileJsonCache.template;
  }
  const tileJson = JSON.parse((await fetchBuffer(url, MAX_TILEJSON_BYTES)).toString('utf8'));
  const template = tileJson.tiles && tileJson.tiles[0];
  if (typeof template !== 'string' || !/\{z\}/.test(template) || !/\{x\}/.test(template) || !/\{y\}/.test(template)) {
    throw new Error('TileJSON does not contain an XYZ tile template.');
  }
  assertSameProviderTemplate(url, template);
  tileJsonCache = { url, template, at: Date.now() };
  return template;
}

// LRU bounded by bytes, not entries, so a few large tiles cannot exhaust memory.
const tileCache = new Map();
const tileDownloads = new Map();
let tileCacheBytes = 0;
async function fetchTile(template, z, x, y) {
  const url = template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  if (tileCache.has(url)) {
    const cached = tileCache.get(url);
    tileCache.delete(url);
    tileCache.set(url, cached);
    return cached;
  }
  // Concurrent renders share one download, so a tile is fetched and counted once.
  if (tileDownloads.has(url)) return tileDownloads.get(url);
  const download = fetchBuffer(url, MAX_TILE_BYTES).finally(() => tileDownloads.delete(url));
  tileDownloads.set(url, download);
  const buffer = await download;
  if (tileCache.has(url)) return buffer;
  tileCache.set(url, buffer);
  tileCacheBytes += buffer.length;
  while (tileCacheBytes > TILE_CACHE_BYTES && tileCache.size > 1) {
    const [oldestUrl, oldest] = tileCache.entries().next().value;
    tileCache.delete(oldestUrl);
    tileCacheBytes -= oldest.length;
  }
  return buffer;
}

let vectorTileModules;
function loadVectorTileModules() {
  // Both packages are ESM-only; a dynamic import keeps this CommonJS service loadable.
  vectorTileModules ||= Promise.all([import('@mapbox/vector-tile'), import('pbf')])
    .then(([{ VectorTile }, { PbfReader }]) => ({ VectorTile, PbfReader }));
  return vectorTileModules;
}

// Web Mercator in pixels at zoom 0.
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
  const zoom = Math.max(1, Math.min(MAX_ZOOM, Math.log2(fit)));
  const factor = 2 ** zoom;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const halfWidth = WIDTH / 2 / factor;
  const halfHeight = HEIGHT / 2 / factor;
  return {
    zoom,
    world,
    bounds: { left: centerX - halfWidth, right: centerX + halfWidth, top: centerY - halfHeight, bottom: centerY + halfHeight },
    project: ([x, y]) => [(x - centerX) * factor + WIDTH / 2, (y - centerY) * factor + HEIGHT / 2],
  };
}

function classify(layerName, properties) {
  const cls = properties.class;
  if (layerName === 'water') return properties.brunnel === 'tunnel' ? null : { fill: COLORS.water, order: 4 };
  if (layerName === 'landcover') {
    if (cls === 'wood') return { fill: COLORS.wood, order: 2 };
    if (cls === 'grass' || cls === 'wetland') return { fill: COLORS.grass, order: 1 };
    if (cls === 'farmland') return { fill: COLORS.farmland, order: 0 };
    return null;
  }
  if (layerName === 'park') return { fill: COLORS.grass, order: 1 };
  if (layerName === 'landuse') {
    return ['residential', 'suburb', 'neighbourhood', 'commercial', 'industrial', 'retail'].includes(cls)
      ? { fill: COLORS.residential, order: 3 } : null;
  }
  if (layerName === 'building') return { fill: COLORS.building, order: 5, minZoom: 14 };
  if (layerName === 'waterway') {
    return properties.brunnel === 'tunnel' ? null
      : { stroke: COLORS.water, width: cls === 'river' ? 2 : 1, order: 6 };
  }
  if (layerName === 'transportation') {
    if (properties.brunnel === 'tunnel') return null;
    if (['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(cls)) {
      return { stroke: COLORS.majorRoad, casing: COLORS.roadCasing, width: 2.6, order: 9 };
    }
    if (['minor', 'service'].includes(cls)) {
      return { stroke: COLORS.minorRoad, casing: COLORS.roadCasing, width: 1.6, order: 8, minZoom: 12 };
    }
    if (['track', 'path'].includes(cls)) {
      return { stroke: COLORS.track, width: 0.9, dash: '2.5 1.8', order: 7, minZoom: 12 };
    }
  }
  return null;
}

const DRAWN_LAYERS = ['landcover', 'park', 'landuse', 'water', 'building', 'waterway', 'transportation'];

function featurePath(rings, toOutput, closed) {
  let d = '';
  for (const ring of rings) {
    if (ring.length < 2) continue;
    for (let i = 0; i < ring.length; i += 1) {
      const [x, y] = toOutput(ring[i]);
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    if (closed) d += 'Z';
  }
  return d;
}

function mapLayersSvg(tiles, viewport, tileZoom, { VectorTile, PbfReader }) {
  const groups = new Map();
  const lineScale = Math.min(1.6, Math.max(0.6, 2 ** (viewport.zoom - 13)));
  for (const { tx, ty, buffer } of tiles) {
    const tile = new VectorTile(new PbfReader(buffer));
    for (const layerName of DRAWN_LAYERS) {
      const layer = tile.layers[layerName];
      if (!layer) continue;
      const scale = TILE_SIZE / layer.extent / 2 ** tileZoom;
      const toOutput = (point) => viewport.project([(tx * layer.extent + point.x) * scale, (ty * layer.extent + point.y) * scale]);
      for (let i = 0; i < layer.length; i += 1) {
        const feature = layer.feature(i);
        const style = classify(layerName, feature.properties);
        if (!style || (style.minZoom && viewport.zoom < style.minZoom)) continue;
        const polygon = feature.type === 3;
        if (polygon !== Boolean(style.fill)) continue;
        const d = featurePath(feature.loadGeometry(), toOutput, polygon);
        if (!d) continue;
        const key = JSON.stringify(style);
        if (!groups.has(key)) groups.set(key, { style, paths: [] });
        groups.get(key).paths.push(d);
      }
    }
  }
  const ordered = [...groups.values()].sort((a, b) => a.style.order - b.style.order);
  const casings = ordered.filter((g) => g.style.casing).map(({ style, paths }) =>
    `<path d="${paths.join('')}" fill="none" stroke="${style.casing}" stroke-width="${((style.width + 1.2) * lineScale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  const body = ordered.map(({ style, paths }) => style.fill
    ? `<path d="${paths.join('')}" fill="${style.fill}" fill-rule="nonzero"/>`
    : `<path d="${paths.join('')}" fill="none" stroke="${style.stroke}" stroke-width="${(style.width * lineScale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"${style.dash ? ` stroke-dasharray="${style.dash}"` : ''}/>`);
  // Road casings sit below all line fills, above areas.
  const firstLine = ordered.findIndex((g) => !g.style.fill);
  if (firstLine >= 0) body.splice(firstLine, 0, ...casings);
  return body.join('');
}

/**
 * Splits a route into lines to draw. Consecutive segments with geometry form one solid line.
 * Segments without geometry become a dashed straight line between their neighbours, through
 * the segment's own end points (`from`/`to`) where known. Returns null if there is no real
 * geometry to show.
 */
function routeLines(edges) {
  const lines = [];
  let known = 0;
  for (const edge of edges || []) {
    let points = parseRouteCoordinates([edge]);
    const gap = !points.length;
    if (gap) points = [edge.from, edge.to].filter(Boolean);
    else known += points.length;
    const previous = lines.at(-1);
    if (previous && previous.gap === gap) previous.points.push(...points);
    else lines.push({ gap, points });
  }
  if (known < 2) return null;
  lines.forEach((line, index) => {
    if (!line.gap) return;
    const before = lines[index - 1]?.points.at(-1);
    const after = lines[index + 1]?.points[0];
    line.points = [before, ...line.points, after].filter(Boolean);
  });
  // Without the first segment's start the parking marker would be in the wrong place.
  const startKnown = Boolean(parseRouteCoordinates([edges[0]]).length || edges[0].from);
  return { lines: lines.filter((line) => line.points.length > 1), startKnown };
}

function routeOverlaySvg(lines, start) {
  const drawn = lines.map(({ gap, points }) => ({
    gap,
    polyline: points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '),
  }));
  const route = `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
${drawn.map(({ polyline }) => `<polyline points="${polyline}" stroke="#fff" stroke-width="8"/>`).join('')}
${drawn.map(({ gap, polyline }) => `<polyline points="${polyline}" stroke="#2e6b4b" stroke-width="4"${gap ? ' stroke-dasharray="1 8"' : ''}/>`).join('')}
</g>`;
  if (!start) return route;
  const [sx, sy] = start.map((v) => Math.round(v));
  // The "P" is drawn as a path so the overlay does not depend on installed fonts.
  return `${route}
<circle cx="${sx}" cy="${sy}" r="10" fill="#2e6b4b" stroke="#fff" stroke-width="3"/>
<path d="M${sx - 3} ${sy + 5}V${sy - 5}h3.4a3.1 3.1 0 0 1 0 6.2H${sx - 3}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>`;
}

async function renderTourMapPreview(edges, {
  fetchTileImpl = fetchTile,
  resolveTemplate = resolveTileTemplate,
  tileJson = tileJsonUrl(),
} = {}) {
  if (!tileJson) return null;
  const route = routeLines(edges);
  if (!route) return null;

  const viewport = computeViewport(route.lines.flatMap((line) => line.points));
  const tileZoom = Math.min(MAX_TILE_ZOOM, Math.ceil(viewport.zoom));
  const tileWorld = TILE_SIZE / 2 ** tileZoom;
  const maxTile = 2 ** tileZoom - 1;
  const { left, right, top, bottom } = viewport.bounds;
  const tx0 = Math.floor(left / tileWorld), tx1 = Math.floor(right / tileWorld);
  const ty0 = Math.max(0, Math.floor(top / tileWorld)), ty1 = Math.min(maxTile, Math.floor(bottom / tileWorld));
  const wanted = [];
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) wanted.push({ tx, ty });
  }
  if (!wanted.length || wanted.length > MAX_TILES) throw new Error(`route needs ${wanted.length} map tiles`);

  const template = await resolveTemplate(tileJson);
  // allSettled: no download keeps running after this render slot is released.
  const [modules, settled] = await Promise.all([
    loadVectorTileModules(),
    Promise.allSettled(wanted.map(({ tx, ty }) =>
      fetchTileImpl(template, tileZoom, ((tx % (maxTile + 1)) + maxTile + 1) % (maxTile + 1), ty))),
  ]);
  const failed = settled.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  const tiles = wanted.map((tile, index) => ({ ...tile, buffer: settled[index].value }));

  const stride = Math.max(1, Math.ceil(viewport.world.length / 120));
  const lines = route.lines.map(({ gap, points }) => ({
    gap,
    points: points.filter((_, i) => gap || i % stride === 0 || i === points.length - 1)
      .map((point) => viewport.project(mercator(point))),
  }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">`
    + `<rect width="${WIDTH}" height="${HEIGHT}" fill="${COLORS.background}"/>`
    + mapLayersSvg(tiles, viewport, tileZoom, modules)
    + routeOverlaySvg(lines, route.startKnown ? viewport.project(viewport.world[0]) : null)
    + '</svg>';

  return sharp(Buffer.from(svg)).webp({ quality: 70, effort: 5 }).toBuffer();
}

module.exports = { renderTourMapPreview, computeViewport, routeLines, tileJsonUrl, routePreviewVersion, assertSameProviderTemplate };

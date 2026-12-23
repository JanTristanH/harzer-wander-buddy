import { HARZ_TILE_ROWS } from './harz-map-tiles.generated';

/**
 * OpenFreeMap permits 3,000 tiles and 50 MB per download, at most four parallel requests.
 * The terms do not say whether that means transferred or unpacked bytes. We count unpacked
 * bytes, the larger of the two, so both readings are met.
 */
export const OFFLINE_MAP_MAX_BYTES = 50_000_000;
export const OFFLINE_MAP_MAX_TILES = 3000;
export const OFFLINE_MAP_PARALLEL_REQUESTS = 4;
/** Zoom 7 shows the whole Harz on a phone; packs saved by older app versions start at 10. */
export const OFFLINE_MAP_MIN_ZOOM = 7;
const LEGACY_MIN_ZOOM = 10;
export const OFFLINE_MAP_MAX_ZOOM = 14;
export const OFFLINE_MAP_USER_AGENT = 'HarzerWanderBuddy/OfflineMaps (+https://www.harzer-wander-buddy.de)';
export const OFFLINE_MAP_GLYPH_RANGES = ['0-255', '256-511', '512-767', '768-1023', '8192-8447'];
export type MapBounds = [west: number, south: number, east: number, north: number];
export type MapTile = { z: number; x: number; y: number };
/** What the user can download: the trimmed Harz or a rectangle. */
export type OfflineMapTarget = { name: string; bounds: MapBounds; area?: 'harz' };
export type OfflineMapPack = OfflineMapTarget & {
  id: string; bytes: number; createdAt: string; tileCount: number; minZoom?: number;
  /** Lower than usual when the full detail would have exceeded the download limit. */
  maxZoom?: number;
};
export type OfflineMapProgress = { completed: number; total: number; bytes: number };
export const OFFLINE_MAP_AREAS = [
  { name: 'Brocken & Schierke', latitude: 51.789, longitude: 10.635 },
  { name: 'Wernigerode', latitude: 51.83, longitude: 10.785 },
  { name: 'Thale & Bodetal', latitude: 51.737, longitude: 11.025 },
  { name: 'Goslar & Hahnenklee', latitude: 51.87, longitude: 10.37 },
  { name: 'Braunlage', latitude: 51.727, longitude: 10.61 },
];

const longitudeOfTile = (x: number, z: number) => x / 2 ** z * 360 - 180;
const latitudeOfTile = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
export function tileAt(latitude: number, longitude: number, z: number): MapTile {
  const n = 2 ** z;
  return { z, x: Math.floor((longitude + 180) / 360 * n),
    y: Math.floor((1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2 * n) };
}

const harzColumns = HARZ_TILE_ROWS.flatMap(([, ...ranges]) => ranges);
export const HARZ_TARGET: OfflineMapTarget = {
  name: 'Gesamter Harz', area: 'harz', bounds: [
    longitudeOfTile(Math.min(...harzColumns), OFFLINE_MAP_MAX_ZOOM),
    latitudeOfTile(HARZ_TILE_ROWS[HARZ_TILE_ROWS.length - 1][0] + 1, OFFLINE_MAP_MAX_ZOOM),
    longitudeOfTile(Math.max(...harzColumns) + 1, OFFLINE_MAP_MAX_ZOOM),
    latitudeOfTile(HARZ_TILE_ROWS[0][0], OFFLINE_MAP_MAX_ZOOM),
  ],
};

export function boundsAround(latitude: number, longitude: number): MapBounds {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < 51.3 || latitude > 52.1 || longitude < 9.9 || longitude > 11.7) {
    throw new Error('Bitte wähle einen Kartenausschnitt im Harz.');
  }
  // Approximately 10 x 10 km at Harz latitude.
  return [longitude - 0.072, latitude - 0.045, longitude + 0.072, latitude + 0.045];
}

export function tilesForBounds(bounds: MapBounds, minZoom = OFFLINE_MAP_MIN_ZOOM) {
  const [west, south, east, north] = bounds;
  if (bounds.some(value => !Number.isFinite(value)) || west >= east || south >= north ||
    west < -180 || east > 180 || south < -85 || north > 85) throw new Error('Ungültiger Kartenausschnitt.');
  const tiles: MapTile[] = [];
  for (let z = minZoom; z <= OFFLINE_MAP_MAX_ZOOM; z++) {
    const { x: x0, y: y0 } = tileAt(north, west, z);
    const last = tileAt(south, east, z);
    const x1 = Math.min(2 ** z - 1, last.x), y1 = last.y;
    if (tiles.length + (x1 - x0 + 1) * (y1 - y0 + 1) > OFFLINE_MAP_MAX_TILES) {
      throw new Error('Dieser Ausschnitt ist zu groß. Bitte wähle einen kleineren Bereich.');
    }
    for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) tiles.push({ z, x: tx, y: ty });
  }
  return tiles;
}

/** The detailed Harz tiles and every coarser tile above them. */
function harzTiles() {
  const tiles: MapTile[] = [];
  for (let z = OFFLINE_MAP_MIN_ZOOM; z <= OFFLINE_MAP_MAX_ZOOM; z++) {
    const shift = OFFLINE_MAP_MAX_ZOOM - z;
    const seen = new Set<string>();
    for (const [row, ...ranges] of HARZ_TILE_ROWS) {
      const y = row >> shift;
      for (let i = 0; i < ranges.length; i += 2) for (let x = ranges[i] >> shift; x <= ranges[i + 1] >> shift; x++) {
        if (seen.has(`${x}/${y}`)) continue;
        seen.add(`${x}/${y}`);
        tiles.push({ z, x, y });
      }
    }
  }
  return tiles;
}

export function tilesForTarget(target: OfflineMapTarget & { minZoom?: number; maxZoom?: number }) {
  const tiles = target.area === 'harz' ? harzTiles() : tilesForBounds(target.bounds, target.minZoom);
  return tiles.filter(tile => tile.z <= (target.maxZoom ?? OFFLINE_MAP_MAX_ZOOM));
}
export const packMinZoom = (pack: OfflineMapPack) => pack.minZoom ?? LEGACY_MIN_ZOOM;
export const packMaxZoom = (pack: OfflineMapPack) => pack.maxZoom ?? OFFLINE_MAP_MAX_ZOOM;
/** Two downloads of the same area share this key; the newer one replaces the older. */
export const offlineMapKey = ({ area, bounds }: OfflineMapTarget) => area ?? bounds.join(',');

const coverageCache = new WeakMap<OfflineMapPack, Map<number, Set<string>>>();
function packCoverage(pack: OfflineMapPack) {
  let coverage = coverageCache.get(pack);
  if (!coverage) {
    coverage = new Map();
    for (const { z, x, y } of tilesForTarget({ ...pack, minZoom: packMinZoom(pack) })) {
      if (!coverage.has(z)) coverage.set(z, new Set());
      coverage.get(z)!.add(`${x}/${y}`);
    }
    coverageCache.set(pack, coverage);
  }
  return coverage;
}

export function isCoveredByPacks(packs: OfflineMapPack[], latitude: number, longitude: number, zoom: number) {
  return packs.some(pack => {
    const z = Math.max(packMinZoom(pack), Math.min(packMaxZoom(pack), Math.floor(zoom)));
    const { x, y } = tileAt(latitude, longitude, z);
    return packCoverage(pack).get(z)?.has(`${x}/${y}`) ?? false;
  });
}

/** Outline of the saved tiles of one zoom level, one rectangle per run of tiles. */
export function packArea(pack: OfflineMapPack, z: number): GeoJSON.MultiPolygon {
  const rows = new Map<number, number[]>();
  for (const key of packCoverage(pack).get(z) ?? []) {
    const [x, y] = key.split('/').map(Number);
    rows.set(y, [...(rows.get(y) ?? []), x]);
  }
  const coordinates: GeoJSON.Position[][][] = [];
  for (const [y, columns] of rows) {
    columns.sort((a, b) => a - b);
    let start = columns[0];
    columns.forEach((x, i) => {
      if (columns[i + 1] === x + 1) return;
      const west = longitudeOfTile(start, z), east = longitudeOfTile(x + 1, z);
      const north = latitudeOfTile(y, z), south = latitudeOfTile(y + 1, z);
      coordinates.push([[[west, south], [east, south], [east, north], [west, north], [west, south]]]);
      start = columns[i + 1];
    });
  }
  return { type: 'MultiPolygon', coordinates };
}

function providerUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'tiles.openfreemap.org' || url.username || url.password || url.port) {
    throw new Error('Die Kartenquelle enthält eine unerwartete Download-Adresse.');
  }
  return value;
}

/** Retrying cannot help when a download exceeds the provider's limit. */
export class OfflineMapLimitError extends Error {}

export type OfflineMapDownloadIO = {
  read: (url: string, remainingBytes: number, signal: AbortSignal) => Promise<Uint8Array>;
  write: (relativePath: string, data: Uint8Array) => Promise<void>;
  /** Called once the current map edition is known, before any file is looked up or written. */
  prepare?: (edition: string) => Promise<void>;
  /** Size of a file kept from an interrupted download, or 0. */
  savedBytes?: (relativePath: string) => number;
  /** Removes the tiles of a zoom level that did not fit. */
  dropZoom?: (z: number) => Promise<void>;
};

const RETRY_DELAYS_MS = [500, 2000];

/**
 * A pack is only usable once every tile and glyph has been persisted successfully.
 * Coarse zoom levels come first. If only the most detailed one exceeds the limit, the pack
 * is completed without it: the map stays usable and is enlarged from the level above.
 */
export async function downloadOfflineMap(
  target: OfflineMapTarget, io: OfflineMapDownloadIO, signal: AbortSignal,
  onProgress: (progress: OfflineMapProgress) => void,
) {
  const tiles = tilesForTarget(target);
  if (tiles.length > OFFLINE_MAP_MAX_TILES) throw new OfflineMapLimitError('Dieser Ausschnitt ist zu groß.');
  let bytes = 0, completed = 0;
  const total = 1 + tiles.length + OFFLINE_MAP_GLYPH_RANGES.length;
  function account(length: number) {
    if (bytes + length > OFFLINE_MAP_MAX_BYTES) {
      throw new OfflineMapLimitError('Der Download überschreitet 50 MB. Bitte wähle einen anderen Ausschnitt.');
    }
    bytes += length;
  }
  async function read(url: string) {
    if (signal.aborted) throw new Error('Download abgebrochen.');
    const data = await io.read(providerUrl(url), OFFLINE_MAP_MAX_BYTES - bytes, signal);
    if (!data.byteLength) throw new Error('Die Kartenquelle hat keine Kartendaten geliefert. Bitte erneut versuchen.');
    account(data.byteLength);
    return data;
  }
  const tileJson = JSON.parse(new TextDecoder().decode(await read('https://tiles.openfreemap.org/planet'))) as {
    tiles?: string[]; maxzoom?: number; minzoom?: number; scheme?: string;
  };
  const template = tileJson.tiles?.[0];
  if (!template || !template.includes('{z}') || !template.includes('{x}') || !template.includes('{y}') ||
    (tileJson.scheme && tileJson.scheme !== 'xyz') || (tileJson.maxzoom ?? 14) < OFFLINE_MAP_MAX_ZOOM || (tileJson.minzoom ?? 0) > OFFLINE_MAP_MIN_ZOOM) {
    throw new Error('Die Kartenquelle unterstützt diesen Offline-Download nicht.');
  }
  providerUrl(template);
  await io.prepare?.(template);
  onProgress({ bytes, completed: ++completed, total });
  type MapFile = { path: string; url: string };
  const tileFile = ({ z, x, y }: MapTile): MapFile => ({ path: `${z}/${x}/${y}.pbf`,
    url: template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)) });
  async function save({ path, url }: MapFile) {
    const saved = io.savedBytes?.(path) ?? 0;
    if (saved) return account(saved);
    for (let attempt = 0; ; attempt++) {
      try {
        const data = await read(url);
        // A cancelled download must not write into a directory that is being removed.
        if (signal.aborted) throw new Error('Download abgebrochen.');
        return await io.write(path, data);
      } catch (error) {
        if (signal.aborted || error instanceof OfflineMapLimitError || attempt >= RETRY_DELAYS_MS.length) throw error;
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      }
    }
  }
  async function saveAll(files: MapFile[]) {
    let next = 0, failure: unknown;
    await Promise.all(Array.from({ length: OFFLINE_MAP_PARALLEL_REQUESTS }, async () => {
      while (next < files.length && failure === undefined) {
        try {
          await save(files[next++]);
          onProgress({ bytes, completed: ++completed, total });
        } catch (error) {
          failure ??= error;
        }
      }
    }));
    if (signal.aborted) throw new Error('Download abgebrochen.');
    if (failure !== undefined) throw failure;
  }
  const coarse = tiles.filter(tile => tile.z < OFFLINE_MAP_MAX_ZOOM);
  await saveAll([
    ...OFFLINE_MAP_GLYPH_RANGES.map(range => ({ path: `fonts/Noto Sans Regular/${range}.pbf`,
      url: `https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/${range}.pbf` })),
    ...coarse.map(tileFile),
  ]);
  // Everything up to here is complete, so the pack may do without the last zoom level.
  const coarseBytes = bytes;
  try {
    await saveAll(tiles.filter(tile => tile.z === OFFLINE_MAP_MAX_ZOOM).map(tileFile));
  } catch (error) {
    if (!(error instanceof OfflineMapLimitError) || !io.dropZoom) throw error;
    await io.dropZoom(OFFLINE_MAP_MAX_ZOOM);
    return { bytes: coarseBytes, tileCount: coarse.length, maxZoom: OFFLINE_MAP_MAX_ZOOM - 1 };
  }
  return { bytes, tileCount: tiles.length, maxZoom: OFFLINE_MAP_MAX_ZOOM };
}

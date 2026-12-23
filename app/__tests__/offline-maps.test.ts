import { boundsAround, downloadOfflineMap, HARZ_TARGET, isCoveredByPacks, OFFLINE_MAP_MAX_BYTES, OFFLINE_MAP_MAX_TILES,
  tileAt, tilesForBounds, tilesForTarget, type OfflineMapPack } from '@/lib/offline-maps';
import { offlineMapStyle } from '@/lib/offline-map-style';
const encoder = new TextEncoder();
const tileJSON = encoder.encode(JSON.stringify({ tiles: ['https://tiles.openfreemap.org/planet/fixture/{z}/{x}/{y}.pbf'], maxzoom: 14 }));
const bounds = boundsAround(51.789, 10.635);
const target = { name: 'Brocken', bounds };
const pack: OfflineMapPack = { ...target, id: 'map-test', bytes: 10, createdAt: '2026-12-01', tileCount: 1, minZoom: 7 };
function io(size: (url: string) => number = () => 3) {
  return {
    read: jest.fn(async (url: string) => url.endsWith('/planet') ? tileJSON : new Uint8Array(size(url))),
    write: jest.fn(async (_path: string, _data: Uint8Array) => {}),
    dropZoom: jest.fn(async (_z: number) => {}),
  };
}
const run = (storage: ReturnType<typeof io>, area: Parameters<typeof downloadOfflineMap>[0] = target, signal = new AbortController().signal, progress = jest.fn()) =>
  downloadOfflineMap(area, storage, signal, progress);

test('covers the selected geographic bounds with bounded XYZ tile coordinates', () => {
  const tiles = tilesForBounds(bounds);
  expect(new Set(tiles.map(tile => tile.z))).toEqual(new Set([7, 8, 9, 10, 11, 12, 13, 14]));
  expect(new Set(tiles.map(tile => JSON.stringify(tile))).size).toBe(tiles.length);
  expect(() => tilesForBounds([-180, -80, 180, 80])).toThrow('zu groß');
  expect(() => boundsAround(NaN, 10)).toThrow();
  expect(() => boundsAround(0, 0)).toThrow();
});
test('fits the whole Harz into one permitted download without missing coarser tiles', () => {
  const tiles = tilesForTarget(HARZ_TARGET);
  expect(tiles.length).toBeLessThan(OFFLINE_MAP_MAX_TILES);
  const keys = new Set(tiles.map(({ z, x, y }) => `${z}/${x}/${y}`));
  expect(keys.size).toBe(tiles.length);
  expect(tiles.every(({ z, x, y }) => z === 7 || keys.has(`${z - 1}/${x >> 1}/${y >> 1}`))).toBe(true);
  for (const [latitude, longitude] of [[51.7991, 10.6156], [51.9059, 10.4289], [51.7373, 11.0283]]) {
    const { z, x, y } = tileAt(latitude, longitude, 14);
    expect(keys.has(`${z}/${x}/${y}`)).toBe(true);
  }
});
test('downloads tiles and glyphs with at most four requests and reports complete progress', async () => {
  const storage = io();
  let active = 0, maxActive = 0;
  const read = storage.read.getMockImplementation()!;
  storage.read.mockImplementation(async url => {
    maxActive = Math.max(maxActive, ++active);
    await Promise.resolve(); active--;
    return read(url);
  });
  const progress = jest.fn();
  const result = await run(storage, target, undefined, progress);
  expect(maxActive).toBeLessThanOrEqual(4);
  expect(result).toEqual({ maxZoom: 14, tileCount: tilesForBounds(bounds).length, bytes: tileJSON.length + 3 * (tilesForBounds(bounds).length + 5) });
  expect(storage.write).toHaveBeenCalledTimes(result.tileCount + 5);
  expect(storage.read.mock.calls.every(([url]) => url.startsWith('https://tiles.openfreemap.org/'))).toBe(true);
  const last = progress.mock.calls.at(-1)![0];
  expect(last.completed).toBe(last.total);
});
test('leaves out the most detailed zoom level when only that exceeds the limit', async () => {
  const storage = io(url => /\/14\/\d+\/\d+\.pbf$/.test(url) ? 40_000 : 20_000);
  const result = await run(storage, HARZ_TARGET);
  expect(result.maxZoom).toBe(13);
  expect(storage.dropZoom).toHaveBeenCalledWith(14);
  const kept = tilesForTarget({ ...HARZ_TARGET, maxZoom: 13 }).length;
  expect(result.tileCount).toBe(kept);
  expect(result.bytes).toBe(tileJSON.length + 20_000 * (kept + 5));
  const read = storage.read.mock.calls.length * 40_000;
  expect(read).toBeLessThan(OFFLINE_MAP_MAX_BYTES * 1.5);
});
test('never leaves out a zoom level while a coarser tile is missing', async () => {
  const storage = io(url => /\/14\/\d+\/\d+\.pbf$/.test(url) ? 40_000 : 20_000);
  const read = storage.read.getMockImplementation()!;
  const last = tilesForTarget({ ...HARZ_TARGET, maxZoom: 13 }).at(-1)!;
  storage.read.mockImplementation(async url => {
    if (url.endsWith(`/13/${last.x}/${last.y}.pbf`)) throw new Error('network failed');
    return read(url);
  });
  await expect(run(storage, HARZ_TARGET)).rejects.toThrow('network failed');
  expect(storage.dropZoom).not.toHaveBeenCalled();
});
test('fails when even the coarser zoom levels exceed the limit', async () => {
  await expect(run(io(() => 200_000), HARZ_TARGET)).rejects.toThrow('50 MB');
});
test('retries a tile, but never completes partial or cancelled downloads', async () => {
  const flaky = io();
  flaky.read.mockResolvedValueOnce(tileJSON).mockRejectedValueOnce(new Error('network failed'));
  await expect(run(flaky)).resolves.toMatchObject({ maxZoom: 14 });
  const broken = io();
  broken.read.mockReset().mockResolvedValueOnce(tileJSON).mockRejectedValue(new Error('network failed'));
  await expect(run(broken)).rejects.toThrow('network failed');
  const controller = new AbortController();
  const cancelled = io();
  cancelled.read.mockImplementation(async () => { controller.abort(); return tileJSON; });
  await expect(run(cancelled, target, controller.signal)).rejects.toThrow('abgebrochen');
  expect(cancelled.write).not.toHaveBeenCalled();
});
test('rejects unknown providers and incompatible tile schemes', async () => {
  const storage = io();
  storage.read.mockResolvedValueOnce(encoder.encode(JSON.stringify({ tiles: ['https://evil.example/{z}/{x}/{y}'] })));
  await expect(run(storage)).rejects.toThrow('unerwartete');
  expect(storage.read).toHaveBeenCalledTimes(1);
  storage.read.mockResolvedValueOnce(encoder.encode(JSON.stringify({ tiles: ['https://tiles.openfreemap.org/{z}/{x}/{y}'], scheme: 'tms' })));
  await expect(run(storage)).rejects.toThrow('unterstützt');
});
test('knows where a saved map ends', () => {
  expect(isCoveredByPacks([pack], 51.789, 10.635, 14)).toBe(true);
  expect(isCoveredByPacks([pack], 51.9, 10.43, 14)).toBe(false);
  const harz = { ...pack, ...HARZ_TARGET };
  expect(isCoveredByPacks([harz], 51.9059, 10.4289, 17)).toBe(true);
  expect(isCoveredByPacks([harz], 52.37, 9.73, 12)).toBe(false);
});
test('offline style has no HTTP resources, preserves attribution and draws the Harz above single areas', () => {
  const harz = { ...pack, ...HARZ_TARGET, id: 'map-harz', createdAt: '2026-11-01' };
  const style = offlineMapStyle([pack, harz], item => `file:///documents/maps/${item.id}/`);
  expect(JSON.stringify(style)).not.toMatch(/https?:/);
  expect(style.glyphs).toBe('file:///documents/maps/map-harz/fonts/{fontstack}/{range}.pbf');
  const ids = style.layers.map(layer => layer.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.indexOf('map-harz:area-14')).toBeGreaterThan(ids.indexOf('map-test:walking-paths'));
  expect(JSON.stringify(style.sources)).toContain('OpenStreetMap');
});

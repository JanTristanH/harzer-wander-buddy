import { act, renderHook } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { previewKey, previewUrls, saveImages, deleteImages, shouldOfferImages, cancelImages } from '@/lib/offline-stamp-images';
import { readFiles, download } from '@/lib/stamp-image-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { listOfflineMaps, offlineMapDirectory, removeOfflineMap, saveOfflineMap } from '@/lib/offline-map-storage';
import { boundsAround, OFFLINE_MAP_USER_AGENT, tilesForBounds } from '@/lib/offline-maps';

jest.mock('expo-file-system', () => {
  const nodes = new Map();
  const uri = (parts: any[]) => parts.map(part => typeof part === 'string' ? part : part.uri).join('/').replace(/(?<!:)\/{2,}/g, '/');
  class Directory {
    uri: string;
    constructor(...parts: any[]) { this.uri = uri(parts); }
    get name() { return this.uri.split('/').pop(); }
    get exists() { return nodes.has(this.uri); }
    create() {
      nodes.set(this.uri, { directory: true });
      let parent = this.uri.slice(0, this.uri.lastIndexOf('/'));
      while (parent.length > 'file://'.length) { nodes.set(parent, { directory: true }); parent = parent.slice(0, parent.lastIndexOf('/')); }
    }
    delete() { for (const key of nodes.keys()) if (key === this.uri || key.startsWith(this.uri + '/')) nodes.delete(key); }
    list() { return [...nodes.entries()].filter(([key]) => key.startsWith(this.uri + '/') && !key.slice(this.uri.length + 1).includes('/'))
      .map(([key, value]) => value.directory ? new Directory(key) : new File(key)); }
  }
  class File {
    uri: string;
    constructor(...parts: any[]) { this.uri = uri(parts); }
    get exists() { return nodes.has(this.uri); }
    get name() { return this.uri.split('/').pop(); }
    delete() { nodes.delete(this.uri); }
    moveSync(target: File) { nodes.set(target.uri, nodes.get(this.uri)); this.delete(); this.uri = target.uri; }
    write(data: string | Uint8Array) { nodes.set(this.uri, { data }); }
    get size() { return nodes.get(this.uri)?.data.length ?? 0; }
    async text() { return nodes.get(this.uri).data; }
  }
  return { Directory, File, Paths: { document: 'file:///documents', availableDiskSpace: 100_000_000 }, __reset: () => nodes.clear() };
});
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));
const mockFetch = fetch as jest.Mock;
const mockReset = jest.requireMock('expo-file-system').__reset;
const encoder = new TextEncoder();
const bounds = boundsAround(51.789, 10.635);
const response = (data: Uint8Array) => ({ ok: true, headers: { get: () => null }, body: {
  getReader: () => { let sent = false; return { read: async () => {
    if (sent) return { done: true }; sent = true; return { done: false, value: data };
  }, releaseLock: () => {} }; },
} });
beforeEach(() => {
  mockReset();
  mockFetch.mockReset().mockImplementation(async (url: string) => response(url.endsWith('/planet')
    ? encoder.encode(JSON.stringify({ tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'] }))
    : new Uint8Array([1, 2, 3])));
});
test('persists a completed pack across fresh listing and deletes all of its resources', async () => {
  const pack = await saveOfflineMap({ name: 'Brocken', bounds }, new AbortController().signal, jest.fn());
  expect(await listOfflineMaps()).toEqual([pack]);
  expect(new File(offlineMapDirectory(pack), 'fonts', 'Noto Sans Regular', '0-255.pbf').exists).toBe(true);
  expect(mockFetch.mock.calls.every(([, options]) => options.headers['User-Agent'] === OFFLINE_MAP_USER_AGENT)).toBe(true);
  await removeOfflineMap(pack);
  expect(await listOfflineMaps()).toEqual([]);
  expect(offlineMapDirectory(pack).exists).toBe(false);
});
test('interrupted downloads never appear ready and are removed after network errors', async () => {
  mockFetch.mockRejectedValueOnce(new Error('network disconnected'));
  await expect(saveOfflineMap({ name: 'Brocken', bounds }, new AbortController().signal, jest.fn())).rejects.toThrow('Prüfe deine Internetverbindung');
  expect(await listOfflineMaps()).toEqual([]);
  const abandoned = new Directory(Paths.document, 'offline-hiking-maps-v1', 'map-abandoned');
  abandoned.create();
  new File(abandoned, 'partial.pbf').write('partial');
  expect(await listOfflineMaps()).toEqual([]);
  expect(abandoned.exists).toBe(false);
});
test('continues an interrupted download and starts over when the map edition changed', async () => {
  const area = { name: 'Brocken', bounds };
  const usual = mockFetch.getMockImplementation()!;
  let requests = 0;
  mockFetch.mockImplementation(async (url: string) => {
    if (++requests > 40) throw new Error('network disconnected');
    return usual(url);
  });
  await expect(saveOfflineMap(area, new AbortController().signal, jest.fn())).rejects.toThrow('Prüfe deine Internetverbindung');
  expect(await listOfflineMaps()).toEqual([]);
  mockFetch.mockReset().mockImplementation(usual);
  const pack = await saveOfflineMap(area, new AbortController().signal, jest.fn());
  expect(mockFetch.mock.calls.length).toBeLessThan(pack.tileCount - 20);

  requests = 0;
  mockFetch.mockImplementation(async (url: string) => {
    if (++requests > 40) throw new Error('network disconnected');
    return usual(url);
  });
  await expect(saveOfflineMap(area, new AbortController().signal, jest.fn())).rejects.toThrow();
  // The finished map stays available while its update is incomplete.
  expect(await listOfflineMaps()).toEqual([pack]);
  mockFetch.mockReset().mockImplementation(async (url: string) => url.endsWith('/planet')
    ? response(encoder.encode(JSON.stringify({ tiles: ['https://tiles.openfreemap.org/planet/next/{z}/{x}/{y}.pbf'] }))) : usual(url));
  const updated = await saveOfflineMap(area, new AbortController().signal, jest.fn());
  expect(mockFetch).toHaveBeenCalledTimes(1 + updated.tileCount + 5);
  expect(await listOfflineMaps()).toEqual([updated]);
});
test('keeps maps saved by earlier app versions', async () => {
  const legacy = { id: 'map-legacy', name: 'Brocken', bounds, bytes: 100, createdAt: '2026-11-01T00:00:00Z', tileCount: tilesForBounds(bounds, 10).length };
  const directory = new Directory(Paths.document, 'offline-hiking-maps-v1', legacy.id);
  directory.create();
  new File(directory, 'complete.json').write(JSON.stringify(legacy));
  expect(await listOfflineMaps()).toEqual([legacy]);
});
test('cancellation never writes a completion manifest and permits a later retry', async () => {
  const controller = new AbortController();
  await expect(saveOfflineMap({ name: 'Brocken', bounds }, controller.signal, () => controller.abort())).rejects.toThrow('abgebrochen');
  expect(await listOfflineMaps()).toEqual([]);
  const retry = await saveOfflineMap({ name: 'Retry', bounds }, new AbortController().signal, jest.fn());
  expect(await listOfflineMaps()).toEqual([retry]);
});
test('rejects declared oversized responses before consuming body data', async () => {
  mockFetch.mockResolvedValueOnce({ ok: true, headers: { get: () => '50000001' }, body: { getReader: jest.fn() } });
  await expect(saveOfflineMap({ name: 'Brocken', bounds }, new AbortController().signal, jest.fn())).rejects.toThrow('50 MB');
  expect(await listOfflineMaps()).toEqual([]);
});

test('rejects HTML error pages and disallows redirects before marking a pack ready', async () => {
  mockFetch.mockResolvedValueOnce({ ok: true, headers: { get: (name: string) => name === 'content-type' ? 'text/html' : null } });
  await expect(saveOfflineMap({ name: 'Brocken', bounds }, new AbortController().signal, jest.fn())).rejects.toThrow('keine Kartendaten');
  expect(mockFetch.mock.calls[0][1].redirect).toBe('error');
  expect(await listOfflineMaps()).toEqual([]);
});

test('ignores malformed manifests while keeping valid maps available', async () => {
  const pack = await saveOfflineMap({ name: 'Brocken', bounds }, new AbortController().signal, jest.fn());
  for (const [index, invalid] of [{ createdAt: null }, { bounds: [0, 0, 0, 0] }, { tileCount: 0 }].entries()) {
    const corrupt = { ...pack, id: `map-invalid-${index}`, ...invalid };
    const directory = new Directory(Paths.document, 'offline-hiking-maps-v1', corrupt.id);
    directory.create();
    new File(directory, 'complete.json').write(JSON.stringify(corrupt));
  }
  expect(await listOfflineMaps()).toEqual([pack]);
});

describe('offline stamp previews', () => {
  const root = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/';
  const urls = previewUrls([{ image: root + 'one.jpg' }, { heroImageUrl: root + 'two.png' }]);
  const data = Uint8Array.from([82, 73, 70, 70, 12, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 32, 0, 0, 0, 0]);
  const ok = { status: 200, ok: true, headers: { get: (name: string) => name === 'etag' ? '"v1"' : null },
    arrayBuffer: async () => data.buffer };

  test('deduplicates official title images and never requests attachments or external URLs', () => {
    expect(previewUrls([{ image: root + 'one.jpg' }, { heroImageUrl: root + 'one.jpg' },
      { image: '/odata/v4/api/Attachments(x)/content' }, { image: 'https://example.com/photo.jpg' },
      { image: root + '../user.jpg' }, { image: root + 'w256/one.jpg.webp' }]))
      .toEqual([root + 'w256/one.jpg.webp']);
  });

  test('offers once, resumes only missing files, validates unchanged assets and removes deleted ones', async () => {
    expect(await shouldOfferImages()).toBe(true);
    expect(await shouldOfferImages()).toBe(false);
    mockFetch.mockResolvedValueOnce(ok).mockRejectedValueOnce(new Error('offline'));
    await saveImages(urls, false);
    expect([...readFiles().keys()]).toEqual([previewKey(urls[0])]);
    mockFetch.mockClear().mockResolvedValue(ok);
    await saveImages(urls, false);
    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([urls[1]]);
    expect(readFiles().size).toBe(2);
    mockFetch.mockResolvedValueOnce({ status: 304 }).mockResolvedValueOnce({ status: 404 });
    await saveImages(urls, true);
    expect(mockFetch.mock.calls[1][1].headers['If-None-Match']).toBe('"v1"');
    expect([...readFiles().keys()]).toEqual([previewKey(urls[0])]);
    await deleteImages();
    expect(readFiles().size).toBe(0);
    expect(await shouldOfferImages()).toBe(false);
  });

  test('keeps the previous file if publishing fails and continues past a bad response', async () => {
    mockFetch.mockResolvedValueOnce({ status: 503, ok: false }).mockResolvedValue(ok);
    await saveImages(urls, false);
    const previous = readFiles().get(previewKey(urls[1]));
    expect(previous).toBeDefined();
    const move = jest.spyOn(File.prototype, 'moveSync').mockImplementationOnce(() => { throw new Error('disk'); });
    try {
      await expect(download(urls[1], previous, new AbortController().signal)).rejects.toThrow('disk');
      expect(readFiles().get(previewKey(urls[1]))).toEqual(previous);
    } finally { move.mockRestore(); }
    await deleteImages();
  });

  test('stops after three consecutive failures and resets the count on success', async () => {
    const batch = previewUrls(Array.from({ length: 7 }, (_, index) => ({ image: root + index + '.jpg' })));
    const timeout = new Error('timeout');
    mockFetch.mockRejectedValueOnce(timeout).mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(ok).mockRejectedValue(timeout);
    await saveImages(batch, false);
    expect(mockFetch).toHaveBeenCalledTimes(6);
    expect([...readFiles().keys()]).toEqual([previewKey(batch[2])]);
    await deleteImages();
  });

  test('rejects truncated images, cleans interrupted writes and checks space before requesting', async () => {
    const signal = new AbortController().signal;
    mockFetch.mockResolvedValueOnce({ ...ok, arrayBuffer: async () => data.slice(0, -1).buffer });
    await expect(download(urls[0], undefined, signal)).rejects.toThrow();
    mockFetch.mockImplementationOnce(async () => { cancelImages(); return ok; });
    await saveImages(urls, false);
    expect(readFiles().size).toBe(0);
    const space = jest.replaceProperty(Paths, 'availableDiskSpace', 1);
    try {
      await expect(download(urls[0], undefined, signal)).rejects.toThrow('Speicher');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    } finally { space.restore(); }
  });

  describe('automatic download', () => {
    // Every test is a fresh app start on the same device.
    const restart = () => {
      let next!: typeof import('@/lib/offline-stamp-images');
      const device = ['react', 'expo-file-system', 'expo/fetch', '@react-native-async-storage/async-storage']
        .map(name => [name, require(name)] as const);
      jest.isolateModules(() => {
        for (const [name, shared] of device) jest.doMock(name, () => shared);
        next = require('@/lib/offline-stamp-images');
      });
      return next;
    };
    beforeEach(async () => {
      await AsyncStorage.clear();
      await saveImages(urls.slice(0, 1), false); // Switches it on again after a deletion.
      mockReset();
      mockFetch.mockReset().mockResolvedValue(ok);
    });

    test('first start loads every image once, one at a time', async () => {
      const app = restart();
      let running = 0;
      mockFetch.mockImplementation(async () => {
        expect(++running).toBe(1);
        await Promise.resolve();
        running--;
        return ok;
      });
      await Promise.all([app.autoSaveImages(urls, new AbortController()), app.autoSaveImages(urls, new AbortController())]);
      expect(mockFetch.mock.calls.map(([url]) => url)).toEqual(urls);
      await app.autoSaveImages(urls, new AbortController());
      await restart().autoSaveImages(urls, new AbortController());
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    test('continues after an interruption and keeps images outside its own list', async () => {
      const first = restart();
      const request = new AbortController();
      mockFetch.mockResolvedValueOnce(ok).mockImplementationOnce(async () => { request.abort(); return ok; });
      await first.autoSaveImages(urls, request);
      expect([...readFiles().keys()]).toEqual([previewKey(urls[0])]);
      mockFetch.mockClear();
      await restart().autoSaveImages(urls.slice(1), new AbortController());
      expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([urls[1]]);
      expect(readFiles().size).toBe(2);
    });

    test('stays silent without a connection or free space and tries again later', async () => {
      const app = restart();
      const view = await renderHook(() => app.useOfflineStampImages());
      mockFetch.mockRejectedValue(new Error('offline'));
      await act(() => app.autoSaveImages(urls, new AbortController()));
      const space = jest.replaceProperty(Paths, 'availableDiskSpace', 1);
      try { await act(() => app.autoSaveImages(urls, new AbortController())); } finally { space.restore(); }
      expect(view.result.current).toMatchObject({ error: null, progress: null });
      mockFetch.mockResolvedValue(ok);
      await act(() => app.autoSaveImages(urls, new AbortController()));
      expect(readFiles().size).toBe(2);
    });

    test('deleting stops a running download and lasts until a download by hand', async () => {
      const app = restart();
      let deletion: Promise<void> | undefined;
      mockFetch.mockResolvedValueOnce(ok).mockImplementationOnce(async () => { deletion = app.deleteImages(); return ok; });
      await app.autoSaveImages(urls, new AbortController());
      await deletion;
      expect(readFiles().size).toBe(0);
      mockFetch.mockClear();
      await app.autoSaveImages(urls, new AbortController());
      const next = restart();
      await next.autoSaveImages(urls, new AbortController());
      expect(await next.shouldOfferImages()).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
      await next.saveImages(urls.slice(0, 1), false);
      await restart().autoSaveImages(urls, new AbortController());
      expect(readFiles().size).toBe(2);
    });
  });
});

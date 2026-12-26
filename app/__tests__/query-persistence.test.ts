import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PersistedClient } from '@tanstack/react-query-persist-client';
import { clearPersistedQueryCache, queryPersister } from '@/lib/query-persistence';

const ANDROID_CURSOR_WINDOW_BYTES = 2 * 1024 * 1024;
const ANDROID_SQLITE_DB_LIMIT_BYTES = 6 * 1024 * 1024;
const LEGACY_CACHE_KEY = 'hwb-react-query-cache-v1';

const utf8ByteLength = (value: string) => Buffer.byteLength(value, 'utf8');

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();

  const totalBytes = () => {
    let sum = 0;
    for (const [k, v] of store.entries()) sum += Buffer.byteLength(k, 'utf8') + Buffer.byteLength(v, 'utf8');
    return sum;
  };

  const checkReadable = (value: string) => {
    if (Buffer.byteLength(value, 'utf8') > 2 * 1024 * 1024) {
      throw new Error('Row too big to fit into CursorWindow requiredPos=0, totalRows=1');
    }
  };

  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => {
        const value = store.get(key);
        if (value === undefined) return null;
        checkReadable(value);
        return value;
      }),
      setItem: jest.fn(async (key: string, value: string) => {
        const previous = store.get(key);
        const prevBytes = previous === undefined ? 0 : Buffer.byteLength(key, 'utf8') + Buffer.byteLength(previous, 'utf8');
        const nextBytes = Buffer.byteLength(key, 'utf8') + Buffer.byteLength(value, 'utf8');
        if (totalBytes() - prevBytes + nextBytes > 6 * 1024 * 1024) {
          throw new Error('database or disk is full (code 13 SQLITE_FULL)');
        }
        store.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      __store: store,
      __totalBytes: totalBytes,
      __reset: () => {
        store.clear();
      },
    },
  };
});

jest.mock('expo-file-system', () => {
  const nodes = new Map<string, { directory?: boolean; data?: string }>();
  const writtenUris: string[] = [];
  let writeHook: ((uri: string, data: string) => Promise<void> | void) | null = null;
  const joinUri = (parts: (string | { uri: string })[]) =>
    parts.map(part => (typeof part === 'string' ? part : part.uri)).join('/').replace(/(?<!:)\/{2,}/g, '/');

  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = joinUri(parts);
    }
    get name() {
      return this.uri.split('/').pop() ?? '';
    }
    get exists() {
      return nodes.get(this.uri)?.directory === true;
    }
    create() {
      nodes.set(this.uri, { directory: true });
      let parent = this.uri.slice(0, this.uri.lastIndexOf('/'));
      while (parent.length > 'file://'.length) {
        nodes.set(parent, { directory: true });
        parent = parent.slice(0, parent.lastIndexOf('/'));
      }
    }
    delete() {
      for (const key of [...nodes.keys()]) {
        if (key === this.uri || key.startsWith(`${this.uri}/`)) {
          nodes.delete(key);
        }
      }
    }
    list() {
      if (!this.exists) throw new Error(`Directory does not exist: ${this.uri}`);
      return [...nodes.entries()]
        .filter(([key]) => key.startsWith(`${this.uri}/`) && !key.slice(this.uri.length + 1).includes('/'))
        .map(([key, value]) => (value.directory ? new Directory(key) : new File(key)));
    }
  }

  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = joinUri(parts);
    }
    get name() {
      return this.uri.split('/').pop() ?? '';
    }
    get exists() {
      const entry = nodes.get(this.uri);
      return entry !== undefined && !entry.directory;
    }
    async write(data: string) {
      if (writeHook) {
        await writeHook(this.uri, data);
      }
      writtenUris.push(this.uri);
      nodes.set(this.uri, { data });
    }
    async text() {
      const entry = nodes.get(this.uri);
      if (!entry || entry.directory || entry.data === undefined) {
        throw new Error(`File does not exist: ${this.uri}`);
      }
      return entry.data;
    }
    delete() {
      nodes.delete(this.uri);
    }
  }

  return {
    Directory,
    File,
    Paths: { document: new Directory('file:///documents') },
    __nodes: nodes,
    __writtenUris: writtenUris,
    __setWriteHook: (hook: typeof writeHook) => {
      writeHook = hook;
    },
    __reset: () => {
      nodes.clear();
      writtenUris.length = 0;
      writeHook = null;
    },
  };
});

const mockAsyncStorage = AsyncStorage as typeof AsyncStorage & {
  __store: Map<string, string>;
  __totalBytes: () => number;
  __reset: () => void;
};
const mockFs = jest.requireMock('expo-file-system') as {
  __nodes: Map<string, { directory?: boolean; data?: string }>;
  __writtenUris: string[];
  __setWriteHook: (hook: ((uri: string, data: string) => Promise<void> | void) | null) => void;
  __reset: () => void;
};

function makeQuery(queryKey: unknown[], data: unknown, updatedAt = 1_700_000_000_000) {
  return {
    dehydratedAt: updatedAt,
    queryKey,
    queryHash: JSON.stringify(queryKey),
    state: {
      data,
      dataUpdateCount: 1,
      dataUpdatedAt: updatedAt,
      error: null,
      errorUpdateCount: 0,
      errorUpdatedAt: 0,
      fetchFailureCount: 0,
      fetchFailureReason: null,
      fetchMeta: null,
      isInvalidated: false,
      status: 'success' as const,
      fetchStatus: 'idle' as const,
    },
  };
}

function buildPerTourClient(tourCount: number, pointsPerTour = 1200, label = 'v1'): PersistedClient {
  const queries = Array.from({ length: tourCount }, (_, index) => {
    const polyline = Array.from({ length: pointsPerTour }, (__, i) => [51.75 + i * 0.0001, 10.61 + i * 0.0001]);
    return makeQuery(['tour', `tour-${index + 1}`], {
      ID: `tour-${index + 1}`,
      name: `Harzer Höhenweg #${index + 1} – Brocken & Wurmberg 🥾🏔️ (${label})`,
      notes: `Runde über Äcker, Bäche und Felsen bei ${index + 1}°`,
      polyline,
    });
  });
  return {
    timestamp: Date.now(),
    buster: 'v3-supabase-auth',
    clientState: { mutations: [], queries },
  };
}

function listNativeCacheFiles() {
  return [...mockFs.__nodes.entries()].filter(
    ([uri, entry]) => !entry.directory && uri.includes('/react-query-cache-v1/')
  );
}

const originalPlatformOs = Platform.OS;

beforeEach(async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  jest.useFakeTimers();
  mockAsyncStorage.__reset();
  mockFs.__reset();
  jest.clearAllMocks();
  await clearPersistedQueryCache();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(Platform, 'OS', { value: originalPlatformOs, configurable: true });
});

async function persistNow(client: PersistedClient) {
  const promise = Promise.resolve(queryPersister.persistClient(client));
  await jest.advanceTimersByTimeAsync(1100);
  await promise;
}

describe('query-persistence (Native per-query files)', () => {
  it('persists and restores 250 tours (> 6 MB total) outside Android SQLite without touching offline queues', async () => {
    mockAsyncStorage.__store.set('hwb-offline-visit-queue-v1', '{"entries":[{"id":"v1"}]}');
    mockAsyncStorage.__store.set('hwb-offline-note-queue-v1', '{"entries":[{"id":"n1"}]}');

    const largeClient = buildPerTourClient(250, 1200, '250-tours');
    const wholeBytes = utf8ByteLength(JSON.stringify(largeClient));
    expect(wholeBytes).toBeGreaterThan(ANDROID_SQLITE_DB_LIMIT_BYTES);

    await persistNow(largeClient);
    const restored = await queryPersister.restoreClient();

    expect(restored).toEqual(largeClient);
    // Only the tiny index pointer (~40 bytes) lives in AsyncStorage alongside the offline queues.
    expect(mockAsyncStorage.__totalBytes()).toBeLessThan(1024);
    expect(mockAsyncStorage.__store.get('hwb-offline-visit-queue-v1')).toBe('{"entries":[{"id":"v1"}]}');
    expect(mockAsyncStorage.__store.get('hwb-offline-note-queue-v1')).toBe('{"entries":[{"id":"n1"}]}');
  });

  it('writes only the changed query and index after restore and removes deleted query files', async () => {
    const initial = buildPerTourClient(50, 400, 'initial');
    await persistNow(initial);

    // Cold restart: restoreClient populates persisted data references so unchanged queries are not rewritten.
    const restored = await queryPersister.restoreClient();
    expect(restored).toBeDefined();
    mockFs.__writtenUris.length = 0;

    const smallQuery = makeQuery(['klein'], { a: 1 });
    const withSmallChange: PersistedClient = {
      ...restored!,
      timestamp: Date.now() + 1000,
      clientState: {
        mutations: [],
        queries: [...restored!.clientState.queries, smallQuery],
      },
    };
    await persistNow(withSmallChange);

    // Exactly 1 new query file + 1 new index file written (not the 50 unchanged tour queries).
    expect(mockFs.__writtenUris).toHaveLength(2);
    expect(mockFs.__writtenUris[0]).toMatch(/\/q-.*\.json$/);
    expect(mockFs.__writtenUris[1]).toMatch(/\/index-.*\.json$/);

    // Removing the small query deletes its file after switching the index.
    const smallQueryFileUri = mockFs.__writtenUris[0];
    mockFs.__writtenUris.length = 0;
    const afterRemoval: PersistedClient = {
      ...restored!,
      timestamp: Date.now() + 2000,
      clientState: {
        mutations: [],
        queries: restored!.clientState.queries,
      },
    };
    await persistNow(afterRemoval);

    expect(mockFs.__writtenUris).toHaveLength(1); // Only the new index file.
    expect(mockFs.__nodes.has(smallQueryFileUri)).toBe(false);
    expect(listNativeCacheFiles()).toHaveLength(51); // 50 tour files + 1 index file.
    expect(await queryPersister.restoreClient()).toEqual(afterRemoval);
  });

  it('keeps the previous snapshot intact on failed write, retries with the same references, and cleans up orphans', async () => {
    const first = buildPerTourClient(5, 200, 'first');
    await persistNow(first);

    const second = buildPerTourClient(5, 200, 'second');
    let writeCount = 0;
    mockFs.__setWriteHook(() => {
      writeCount += 1;
      if (writeCount === 3) {
        throw new Error('simulated mid-write failure');
      }
    });
    await persistNow(second);
    mockFs.__setWriteHook(null);

    // Place an unreferenced orphan file as left behind by a hard process crash.
    const orphanFile = new File(Paths.document, 'react-query-cache-v1', 'q-orphaned-crash.json');
    mockFs.__nodes.set(orphanFile.uri, { data: '{"truncated":true' });

    // Previous snapshot must remain completely readable (never mixed).
    expect(await queryPersister.restoreClient()).toEqual(first);

    // Failed write was not marked as persisted -> retrying with the exact same `second` object writes all 5 queries + index.
    mockFs.__writtenUris.length = 0;
    await persistNow(second);
    expect(mockFs.__writtenUris).toHaveLength(6);
    expect(orphanFile.exists).toBe(false);
    expect(listNativeCacheFiles()).toHaveLength(6);
    expect(await queryPersister.restoreClient()).toEqual(second);
  });

  it('keeps all other queries when a single file is unreadable', async () => {
    const saved = buildPerTourClient(5, 10);
    await persistNow(saved);
    const [damagedUri] = listNativeCacheFiles().find(([, entry]) => entry.data?.includes('"tour-3"') && !entry.data.includes('"tour-4"'))!;
    mockFs.__nodes.set(damagedUri, { data: '{"truncated":' });
    const restored = await queryPersister.restoreClient();
    expect(restored?.clientState.queries).toEqual(saved.clientState.queries.filter((_, index) => index !== 2));
  });

  it('migrates a readable legacy AsyncStorage cache and recovers cleanly from an oversized legacy entry > 2 MB', async () => {
    const legacy = buildPerTourClient(3, 100, 'legacy');
    const serialized = JSON.stringify(legacy);
    expect(utf8ByteLength(serialized)).toBeLessThan(ANDROID_CURSOR_WINDOW_BYTES);
    mockAsyncStorage.__store.set(LEGACY_CACHE_KEY, serialized);

    expect(await queryPersister.restoreClient()).toEqual(legacy);

    const migrated = buildPerTourClient(4, 100, 'migrated');
    await persistNow(migrated);
    expect(mockAsyncStorage.__store.has(LEGACY_CACHE_KEY)).toBe(false);
    expect(await queryPersister.restoreClient()).toEqual(migrated);

    await clearPersistedQueryCache();
    const oversized = buildPerTourClient(130, 850, 'oversized-legacy');
    const oversizedSerialized = JSON.stringify(oversized);
    expect(utf8ByteLength(oversizedSerialized)).toBeGreaterThan(ANDROID_CURSOR_WINDOW_BYTES);
    mockAsyncStorage.__store.set(LEGACY_CACHE_KEY, oversizedSerialized);

    await expect(queryPersister.restoreClient()).resolves.toBeUndefined();
    expect(mockAsyncStorage.__store.has(LEGACY_CACHE_KEY)).toBe(false);
  });

  it('clears all files on account switch, blocks in-flight old-account writes, and propagates deletion errors', async () => {
    mockAsyncStorage.__store.set('hwb-offline-visit-queue-v1', '{"entries":[{"id":"v1"}]}');
    await persistNow(buildPerTourClient(5, 100, 'account-a'));

    let releaseWrite!: () => void;
    let writeStarted!: () => void;
    let paused = false;
    const started = new Promise<void>(resolve => {
      writeStarted = resolve;
    });
    mockFs.__setWriteHook(() => {
      if (paused) return;
      paused = true;
      return new Promise<void>(resolve => {
        releaseWrite = resolve;
        writeStarted();
      });
    });

    const staleWrite = persistNow(buildPerTourClient(5, 100, 'account-a-stale'));
    await started;

    const clearPromise = clearPersistedQueryCache();
    releaseWrite();
    await Promise.all([staleWrite, clearPromise]);
    mockFs.__setWriteHook(null);

    expect(await queryPersister.restoreClient()).toBeUndefined();
    expect(listNativeCacheFiles()).toHaveLength(0);
    expect(mockAsyncStorage.__store.get('hwb-offline-visit-queue-v1')).toBe('{"entries":[{"id":"v1"}]}');

    // Deletion errors must propagate to callers while still attempting remaining removals.
    mockAsyncStorage.__store.set(LEGACY_CACHE_KEY, '{"legacy":true}');
    await persistNow(buildPerTourClient(2, 50, 'error-case'));
    (AsyncStorage.removeItem as jest.Mock).mockRejectedValueOnce(new Error('remove failed'));
    await expect(clearPersistedQueryCache()).rejects.toThrow('remove failed');
    expect(listNativeCacheFiles()).toHaveLength(0);
    expect(mockAsyncStorage.__store.has(LEGACY_CACHE_KEY)).toBe(false);
  });
});

describe('query-persistence (Web)', () => {
  beforeEach(async () => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    await clearPersistedQueryCache();
    jest.clearAllMocks();
  });

  it('purges legacy web data and never persists new snapshots', async () => {
    mockAsyncStorage.__store.set('hwb-offline-visit-queue-v1', '{"entries":[{"id":"v1"}]}');
    mockAsyncStorage.__store.set(LEGACY_CACHE_KEY, 'old');
    expect(await queryPersister.restoreClient()).toBeUndefined();
    const webClient = buildPerTourClient(3, 50, 'web-v1');
    await persistNow(webClient);

    expect(mockAsyncStorage.__store.has(LEGACY_CACHE_KEY)).toBe(false);
    expect(await queryPersister.restoreClient()).toBeUndefined();

    await clearPersistedQueryCache();
    expect(await queryPersister.restoreClient()).toBeUndefined();
    expect(mockAsyncStorage.__store.get('hwb-offline-visit-queue-v1')).toBe('{"entries":[{"id":"v1"}]}');
  });
});

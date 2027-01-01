import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import {
  defaultShouldDehydrateQuery,
  type DehydratedState,
  type Query,
} from '@tanstack/react-query';
import { isEncrypted, seal, unseal } from '@/lib/private-storage';
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { appAnnouncementKey } from '@/lib/app-announcement';
import { appUpdatePromptsKey } from '@/lib/app-update-prompt';
import {
  clearPersistedODataEtagCache,
  hydrateODataEtagCache,
} from '@/lib/odata-etag-cache';
import { isStaticWebsite } from '@/lib/static-website';

const QUERY_PERSISTENCE_STORAGE_KEY = 'hwb-react-query-cache-v1';
const QUERY_PERSISTENCE_INDEX_POINTER_KEY = `${QUERY_PERSISTENCE_STORAGE_KEY}:index-file`;
const QUERY_PERSISTENCE_DIRECTORY_NAME = 'react-query-cache-v1';
const QUERY_PERSISTENCE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const QUERY_PERSISTENCE_THROTTLE_MS = 1000;
const FILE_IO_CONCURRENCY = 8;

type DehydratedQuery = DehydratedState['queries'][number];

type PersistedQueryIndexEntry = Omit<DehydratedQuery, 'state'> & {
  state: Omit<DehydratedQuery['state'], 'data'>;
  entryId?: string;
};

type PersistedQueryIndex = {
  version: 2;
  timestamp: number;
  buster: string;
  mutations: DehydratedState['mutations'];
  queries: PersistedQueryIndexEntry[];
};

type PersistedEntryRecord = {
  data: unknown;
  entryId?: string;
};

let cacheEpoch = 0;
let entrySequence = 0;
let pendingStorageWrite = Promise.resolve();

function queueStorageWrite(operation: () => Promise<void>) {
  const write = pendingStorageWrite.then(operation);
  pendingStorageWrite = write.catch(() => undefined);
  return write;
}

function createEntryId(prefix: 'q' | 'index'): string {
  return `${prefix}-${Date.now().toString(36)}-${++entrySequence}-${Math.random().toString(36).slice(2, 6)}`;
}

function getCacheDirectory(): Directory {
  return new Directory(Paths.document, QUERY_PERSISTENCE_DIRECTORY_NAME);
}

function entryFileName(entryId: string): string {
  return `${entryId}.json`;
}

async function runInBatches<T, R>(
  items: readonly T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = await Promise.all(items.slice(i, i + batchSize).map(fn));
    results.push(...batch);
  }
  return results;
}

function safeDeleteEntry(entry: File | Directory) {
  try {
    if (entry.exists) {
      entry.delete();
    }
  } catch {
    // Best-effort cleanup of unreferenced or superseded cache files.
  }
}

function createThrottledPersist(
  fn: (client: PersistedClient) => Promise<void>,
  interval: number
): (client: PersistedClient) => Promise<void> {
  let nextExecutionTime = 0;
  let lastClient: PersistedClient | null = null;
  let isExecuting = false;
  let isScheduled = false;

  return async (client: PersistedClient) => {
    lastClient = client;
    if (isScheduled) return;
    isScheduled = true;

    while (isExecuting) {
      await new Promise<void>(resolve => setTimeout(resolve, interval));
    }
    while (Date.now() < nextExecutionTime) {
      await new Promise<void>(resolve => setTimeout(resolve, nextExecutionTime - Date.now()));
    }

    isScheduled = false;
    isExecuting = true;
    try {
      if (lastClient) {
        await fn(lastClient);
      }
    } catch {
      // Failed saves leave persistedEntries unchanged so the next save retries.
    } finally {
      nextExecutionTime = Date.now() + interval;
      isExecuting = false;
    }
  };
}

async function readLegacyAsyncStorageCache(): Promise<PersistedClient | undefined> {
  let legacyJson: string | null = null;
  try {
    legacyJson = await AsyncStorage.getItem(QUERY_PERSISTENCE_STORAGE_KEY);
  } catch {
    // On Android, an existing legacy row > 2 MB fails with SQLiteBlobTooBigException.
    // Remove the unreadable entry so startup recovers cleanly instead of failing repeatedly.
    await AsyncStorage.removeItem(QUERY_PERSISTENCE_STORAGE_KEY).catch(() => undefined);
    return undefined;
  }
  if (!legacyJson) return undefined;
  return JSON.parse(legacyJson) as PersistedClient;
}

async function removeAllPersistedCache(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(QUERY_PERSISTENCE_STORAGE_KEY);
    return;
  }

  let firstError: unknown = null;
  const capture = (error: unknown) => {
    if (firstError === null) firstError = error;
  };

  try {
    await AsyncStorage.removeItem(QUERY_PERSISTENCE_INDEX_POINTER_KEY);
  } catch (error) {
    capture(error);
  }

  try {
    await AsyncStorage.removeItem(QUERY_PERSISTENCE_STORAGE_KEY);
  } catch (error) {
    capture(error);
  }

  try {
    const cacheDir = getCacheDirectory();
    if (cacheDir.exists) {
      cacheDir.delete();
    }
  } catch (error) {
    capture(error);
  }

  if (firstError !== null) {
    throw firstError;
  }
}

function createNativeFilePersister(epoch: number): Persister {
  let persistedEntries = new Map<string, PersistedEntryRecord>();
  let activeIndexFileName: string | null = null;
  let cleanedOrphans = false;

  const restoreClient = async (): Promise<PersistedClient | undefined> => {
    const indexFileName = await AsyncStorage.getItem(QUERY_PERSISTENCE_INDEX_POINTER_KEY);
    if (epoch !== cacheEpoch) return undefined;

    if (!indexFileName) {
      const legacy = await readLegacyAsyncStorageCache();
      if (legacy && epoch === cacheEpoch) await persistSnapshot(legacy).catch(() => undefined);
      return epoch === cacheEpoch ? legacy : undefined;
    }

    const cacheDir = getCacheDirectory();
    const rawIndex = await new File(cacheDir, indexFileName).text();
    const indexJson = await unseal(indexFileName, rawIndex);
    if (epoch !== cacheEpoch) return undefined;

    const index = JSON.parse(indexJson) as PersistedQueryIndex;
    if (index?.version !== 2 || !Array.isArray(index.queries)) {
      throw new Error('Invalid persisted query cache index');
    }

    const entryIds = index.queries
      .map(entry => entry.entryId)
      .filter((id): id is string => Boolean(id));
    const dataByEntryId = new Map<string, unknown>();
    if (entryIds.length > 0) {
      const entries = await runInBatches(entryIds, FILE_IO_CONCURRENCY, async entryId => {
        try {
          return [entryId, JSON.parse(await unseal(entryId, await new File(cacheDir, entryFileName(entryId)).text()))] as const;
        } catch {
          // One unreadable file must not cost the whole offline copy; the next sync reloads it.
          return undefined;
        }
      });
      if (epoch !== cacheEpoch) return undefined;
      for (const entry of entries) {
        if (entry) dataByEntryId.set(entry[0], entry[1]);
      }
    }

    const queries: DehydratedQuery[] = [];
    const restoredEntries = new Map<string, PersistedEntryRecord>();
    for (const entry of index.queries) {
      const { entryId, state: stateMeta, ...queryMeta } = entry;
      if (entryId && !dataByEntryId.has(entryId)) continue;
      const data = entryId ? dataByEntryId.get(entryId) : undefined;
      queries.push({
        ...queryMeta,
        state: {
          ...stateMeta,
          data,
        },
      } as DehydratedQuery);
      restoredEntries.set(entry.queryHash, { data, entryId });
    }

    activeIndexFileName = indexFileName;
    const restored = {
      timestamp: index.timestamp,
      buster: index.buster,
      clientState: {
        mutations: index.mutations ?? [],
        queries,
      },
    };
    if (isEncrypted(rawIndex)) persistedEntries = restoredEntries;
    // Keep the readable old snapshot if there is not enough space for migration.
    else await persistSnapshot(restored).catch(() => undefined);
    return epoch === cacheEpoch ? restored : undefined;
  };

  const persistSnapshot = (client: PersistedClient) =>
    queueStorageWrite(async () => {
      if (epoch !== cacheEpoch) return;

      const newEntries: { entryId: string; serialized: string }[] = [];
      const nextIndexQueries: PersistedQueryIndexEntry[] = [];
      const nextPersistedEntries = new Map<string, PersistedEntryRecord>();
      const obsoleteEntryIds: string[] = [];
      const seenHashes = new Set<string>();

      for (const query of client.clientState.queries) {
        seenHashes.add(query.queryHash);
        const { state: { data, ...stateMeta }, ...queryMeta } = query;
        const previous = persistedEntries.get(query.queryHash);

        if (previous && Object.is(previous.data, data)) {
          nextIndexQueries.push({
            ...queryMeta,
            state: stateMeta,
            ...(previous.entryId ? { entryId: previous.entryId } : {}),
          });
          nextPersistedEntries.set(query.queryHash, previous);
          continue;
        }

        if (previous?.entryId) {
          obsoleteEntryIds.push(previous.entryId);
        }

        if (data === undefined) {
          nextIndexQueries.push({
            ...queryMeta,
            state: stateMeta,
          });
          nextPersistedEntries.set(query.queryHash, { data: undefined });
          continue;
        }

        const entryId = createEntryId('q');
        newEntries.push({ entryId, serialized: JSON.stringify(data) });
        nextIndexQueries.push({
          ...queryMeta,
          state: stateMeta,
          entryId,
        });
        nextPersistedEntries.set(query.queryHash, { data, entryId });
      }

      for (const [hash, previous] of persistedEntries.entries()) {
        if (!seenHashes.has(hash) && previous.entryId) {
          obsoleteEntryIds.push(previous.entryId);
        }
      }

      const index: PersistedQueryIndex = {
        version: 2,
        timestamp: client.timestamp,
        buster: client.buster,
        mutations: client.clientState.mutations,
        queries: nextIndexQueries,
      };
      const indexJson = JSON.stringify(index);

      // Store each query's data and the index as immutable files outside Android's 2 MB
      // CursorWindow and 6 MB SQLite database limit, then atomically flip the pointer.
      const cacheDir = getCacheDirectory();
      if (!cacheDir.exists) {
        cacheDir.create({ idempotent: true, intermediates: true });
      }

      const nextIndexFileName = entryFileName(createEntryId('index'));
      const writtenFiles: File[] = [];

      try {
        await runInBatches(newEntries, FILE_IO_CONCURRENCY, async ({ entryId, serialized }) => {
          const file = new File(cacheDir, entryFileName(entryId));
          writtenFiles.push(file);
          await file.write(await seal(entryId, serialized));
        });

        const nextIndexFile = new File(cacheDir, nextIndexFileName);
        writtenFiles.push(nextIndexFile);
        await nextIndexFile.write(await seal(nextIndexFileName, indexJson));

        await AsyncStorage.setItem(QUERY_PERSISTENCE_INDEX_POINTER_KEY, nextIndexFileName);
      } catch (error) {
        cleanedOrphans = false;
        for (const file of writtenFiles) {
          safeDeleteEntry(file);
        }
        throw error;
      }

      const previousIndexFileName = activeIndexFileName;
      persistedEntries = nextPersistedEntries;
      activeIndexFileName = nextIndexFileName;

      if (!cleanedOrphans) {
        const activeFileNames = new Set<string>([nextIndexFileName]);
        for (const entry of nextPersistedEntries.values()) {
          if (entry.entryId) {
            activeFileNames.add(entryFileName(entry.entryId));
          }
        }
        try {
          for (const entry of cacheDir.list()) {
            if (!activeFileNames.has(entry.name)) {
              safeDeleteEntry(entry);
            }
          }
          cleanedOrphans = true;
        } catch {
          // Retry full orphan sweep on the next save.
        }
      } else {
        if (previousIndexFileName && previousIndexFileName !== nextIndexFileName) {
          safeDeleteEntry(new File(cacheDir, previousIndexFileName));
        }
        for (const obsoleteId of obsoleteEntryIds) {
          safeDeleteEntry(new File(cacheDir, entryFileName(obsoleteId)));
        }
      }

      await AsyncStorage.removeItem(QUERY_PERSISTENCE_STORAGE_KEY).catch(() => undefined);
    });

  return {
    persistClient: createThrottledPersist(persistSnapshot, QUERY_PERSISTENCE_THROTTLE_MS),
    restoreClient,
    removeClient: clearPersistedQueryCache,
  };
}

function createQueryPersister(epoch: number): Persister {
  return Platform.OS === 'web'
    ? {
        persistClient: async () => {},
        restoreClient: async () => { await removeAllPersistedCache(); return undefined; },
        removeClient: clearPersistedQueryCache,
      }
    : createNativeFilePersister(epoch);
}

let activePersister = createQueryPersister(cacheEpoch);
export const queryPersister: typeof activePersister = {
  persistClient: cache => activePersister.persistClient(cache),
  restoreClient: async () => {
    void hydrateODataEtagCache();
    return activePersister.restoreClient();
  },
  removeClient: clearPersistedQueryCache,
};

export const queryPersistOptions = {
  persister: queryPersister,
  dehydrateOptions: {
    shouldDehydrateQuery: (query: Query) =>
      query.queryKey[0] !== 'pendingNoticeCount'
      // The key contains the position of the user.
      && query.queryKey[0] !== 'route-to-stamp-from-position'
      && query.queryKey[0] !== 'admin-notices'
      && query.queryKey[0] !== 'premium-status'
      && query.queryKey[0] !== 'premium-offers'
      && query.queryKey[0] !== 'legacy-account-candidate'
      && query.queryKey[0] !== 'legacy-account-dismissed'
      && query.queryKey[0] !== appAnnouncementKey[0]
      && query.queryKey[0] !== appUpdatePromptsKey[0]
      && defaultShouldDehydrateQuery(query),
  },
  maxAge: QUERY_PERSISTENCE_MAX_AGE_MS,
  buster: isStaticWebsite
    ? `static-${process.env.EXPO_PUBLIC_STATIC_REVISION || 'preview'}`
    : 'v3-supabase-auth',
};

export async function clearPersistedQueryCache() {
  // A throttled snapshot from the previous account can still be queued.
  activePersister = createQueryPersister(++cacheEpoch);
  await Promise.all([
    queueStorageWrite(() => removeAllPersistedCache()),
    clearPersistedODataEtagCache(),
  ]);
}

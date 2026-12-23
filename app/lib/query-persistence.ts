import { defaultShouldDehydrateQuery, type Query } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { appAnnouncementKey } from '@/lib/app-announcement';
import { appUpdatePromptsKey } from '@/lib/app-update-prompt';
import {
  clearPersistedODataEtagCache,
  hydrateODataEtagCache,
} from '@/lib/odata-etag-cache';
import { isStaticWebsite } from '@/lib/static-website';

const QUERY_PERSISTENCE_STORAGE_KEY = 'hwb-react-query-cache-v1';
const QUERY_PERSISTENCE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

let cacheEpoch = 0;
let pendingStorageWrite = Promise.resolve();

function queueStorageWrite(operation: () => Promise<void>) {
  const write = pendingStorageWrite.then(operation);
  pendingStorageWrite = write.catch(() => undefined);
  return write;
}

function createQueryPersister(epoch: number) {
  return createAsyncStoragePersister({
    storage: {
      getItem: key => AsyncStorage.getItem(key),
      removeItem: key => AsyncStorage.removeItem(key),
      setItem: (key, value) => queueStorageWrite(async () => {
        if (epoch === cacheEpoch) await AsyncStorage.setItem(key, value);
      }),
    },
    key: QUERY_PERSISTENCE_STORAGE_KEY,
    throttleTime: 1000,
  });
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
      && query.queryKey[0] !== 'admin-notices'
      && query.queryKey[0] !== 'legacy-account-candidate'
      && query.queryKey[0] !== 'legacy-account-dismissed'
      && query.queryKey[0] !== 'newsletter-consent'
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
    queueStorageWrite(() => AsyncStorage.removeItem(QUERY_PERSISTENCE_STORAGE_KEY)),
    clearPersistedODataEtagCache(),
  ]);
}

import { privateStorage } from '@/lib/private-storage';
import { type QueryClient } from '@tanstack/react-query';

import {
  buildPointsOfInterestFromCatalog, fetchCurrentUserProfile, fetchMapData, fetchProfileOverview, fetchTourPaths, fetchTours, type Tour, type TourPathEntry,
} from '@/lib/api';
import {
  CORE_QUERY_STALE_TIME, fetchSharedFriendsOverview, fetchSharedInactiveStampPois, fetchSharedParkingSpots,
  fetchSharedStampsOverview, getCatalogMutationEpoch, isCatalogMutationInProgress, queryKeys, type TourDetailData,
} from '@/lib/queries';

const CORE_SYNC_METADATA_KEY = 'hwb-core-offline-sync-v1';
const CORE_SYNC_SCHEMA_VERSION = 2;
const TOUR_PREFETCH_CONCURRENCY = 2;
// A tour has at most 63 segments, so a bundle stays below the 1,000 rows of one response.
const TOUR_PREFETCH_BUNDLE_SIZE = 15;
// The overview lists every tour; route details are only prepared for the newest ones.
const TOUR_PREFETCH_LIMIT = 250;
// A single lost request is skipped; several in a row mean the connection is gone.
const TOUR_PREFETCH_MAX_FAILURES_IN_A_ROW = 3;
// Geometry can change without affecting a tour's totals, so reload each path once a day.
const TOUR_PATH_REUSE_MS = 24 * 60 * 60 * 1000;

type CoreOfflineSyncMetadata = { schemaVersion: number; userId: string; lastSyncAt: string };
type CoreOfflineSyncParams = {
  queryClient: QueryClient;
  accessToken: string;
  userId?: string;
  currentUserProfile?: { id: string; name: string; picture?: string } | null;
  force?: boolean;
  isSessionCurrent?: () => boolean;
};

export async function readCoreOfflineSyncMetadata() {
  try {
    const raw = await privateStorage.getItem(CORE_SYNC_METADATA_KEY);
    return raw ? JSON.parse(raw) as CoreOfflineSyncMetadata : null;
  } catch { return null; }
}

/** Visits make a tour stale, but only a changed route makes its path stale. */
function hasUnchangedPath(cached: TourDetailData, tour: Tour) {
  return cached.path.length > 0 && Boolean(tour.idListTravelTimes)
    && cached.tour.idListTravelTimes === tour.idListTravelTimes
    && cached.tour.distance === tour.distance
    && cached.tour.duration === tour.duration
    && cached.tour.totalElevationGain === tour.totalElevationGain
    && cached.tour.totalElevationLoss === tour.totalElevationLoss
    && cached.tour.elevationIncomplete === tour.elevationIncomplete;
}

/** Smaller bundles help against a broken tour or a too large response, not without connection, sign-in or capacity. */
function canSplitBundle(error: unknown) {
  const { name, status } = (error ?? {}) as { name?: string; status?: number };
  return name === 'TimeoutError' || name === 'TruncatedResponseError'
    || (status !== undefined && status !== 401 && status !== 429 && status !== 503);
}

const inFlight = new WeakMap<QueryClient, Map<string, Promise<void>>>();

export function runCoreOfflineSync(params: CoreOfflineSyncParams) {
  // Never populate an anonymous cache while an authenticated identity is unresolved.
  if (!params.userId?.trim()) return Promise.resolve();
  let tasks = inFlight.get(params.queryClient);
  if (!tasks) { tasks = new Map(); inFlight.set(params.queryClient, tasks); }
  const userId = params.userId.trim();
  const existing = tasks.get(userId);
  if (existing) return existing;
  const task = syncCore(params, userId).finally(() => {
    if (tasks.get(userId) === task) tasks.delete(userId);
  });
  tasks.set(userId, task);
  return task;
}

async function syncCore(params: CoreOfflineSyncParams, userId: string) {
  const current = params.isSessionCurrent ?? (() => true);
  const client = params.queryClient;
  const metadata = await readCoreOfflineSyncMetadata();
  if (!current()) return;
  const baseKeys = [
    queryKeys.stampsOverviewByFilter(userId, 'validToday'), queryKeys.mapData(userId),
    queryKeys.friendsOverview(userId), queryKeys.profileOverview(userId),
    queryKeys.pointsOfInterest(userId), queryKeys.toursOverview(userId),
  ];
  const cachedTours = client.getQueryData<Tour[]>(queryKeys.toursOverview(userId));
  const requiredKeys = [...baseKeys, ...(cachedTours ?? []).map(tour => queryKeys.tourDetail(userId, tour.ID))];
  const age = metadata ? Date.now() - Date.parse(metadata.lastSyncAt) : Number.NaN;
  const recentlySynced = metadata?.schemaVersion === CORE_SYNC_SCHEMA_VERSION
    && metadata.userId === userId
    && age >= 0 && age < CORE_QUERY_STALE_TIME;
  // A timestamp alone cannot tell us whether persisted data was restored or evicted.
  if (!params.force && recentlySynced && requiredKeys.every(key => {
    const state = client.getQueryState(key);
    return state?.data !== undefined && !state.isInvalidated;
  })) return;

  if (isCatalogMutationInProgress(client, userId)) return;
  const catalogEpoch = getCatalogMutationEpoch(client, userId);
  const isSyncCurrent = () =>
    current() &&
    !isCatalogMutationInProgress(client, userId) &&
    getCatalogMutationEpoch(client, userId) === catalogEpoch;

  const staleTime = params.force ? 0 : CORE_QUERY_STALE_TIME;
  let forceParking = Boolean(params.force);
  const overviewKey = queryKeys.toursOverview(userId);
  let overviewLoadedAt: number | undefined;
  // On a weak signal single requests fail. Save whatever arrives, and report the
  // first failure at the end so that the caller tries the missing rest again.
  const failures: unknown[] = [];
  const attempt = <T>(work: Promise<T>) => work.catch((error: unknown) => {
    failures.push(error);
    return undefined;
  });
  try {
    const overview = await fetchSharedStampsOverview(client, params.accessToken, userId, undefined, params.force);
    if (!isSyncCurrent()) return;
    const [friends, mapData, inactiveStamps, tours] = await Promise.all([
      attempt(fetchSharedFriendsOverview(client, params.accessToken, userId, params.force)),
      attempt(client.fetchQuery({
        queryKey: queryKeys.mapData(userId), staleTime,
        queryFn: async () => {
          // Read the current shared catalog instead of closing over pre-save sync state so a
          // save-triggered refetch never republishes stale stamps or parking spots.
          const shouldForceParking = forceParking && isSyncCurrent();
          forceParking = false;
          const [currentOverview, parkingSpots] = await Promise.all([
            fetchSharedStampsOverview(client, params.accessToken, userId, undefined, false),
            fetchSharedParkingSpots(
              client, params.accessToken, userId, shouldForceParking
            ),
          ]);
          return fetchMapData(
            params.accessToken,
            userId,
            currentOverview.stamps,
            currentOverview.lastVisited,
            'validToday',
            undefined,
            parkingSpots
          );
        },
      })),
      attempt(fetchSharedInactiveStampPois(client, params.accessToken, userId, params.force)),
      attempt(client.fetchQuery({
        queryKey: overviewKey, staleTime,
        queryFn: () => fetchTours(params.accessToken, [userId]),
      }).then(loadedTours => {
        overviewLoadedAt = client.getQueryState(overviewKey)?.dataUpdatedAt;
        return loadedTours;
      })),
    ]);
    if (!isSyncCurrent()) return;
    if (mapData && inactiveStamps) client.setQueryData(
      queryKeys.pointsOfInterest(userId),
      buildPointsOfInterestFromCatalog(overview.stamps, mapData.parkingSpots, inactiveStamps)
    );
    if (friends) await attempt(client.fetchQuery({
      queryKey: queryKeys.profileOverview(userId), staleTime,
      queryFn: async () => {
        const [currentOverview, currentFriends, profile] = await Promise.all([
          fetchSharedStampsOverview(client, params.accessToken, userId, undefined, false),
          fetchSharedFriendsOverview(client, params.accessToken, userId, false),
          params.currentUserProfile?.id === userId
            ? Promise.resolve(params.currentUserProfile)
            : client.fetchQuery({
              queryKey: ['current-user-profile', userId], staleTime,
              queryFn: () => fetchCurrentUserProfile(params.accessToken),
            }),
        ]);
        return fetchProfileOverview(params.accessToken, userId, profile, currentOverview.stamps, currentFriends);
      },
    }));
    if (!isSyncCurrent()) return;

    const prefetchTours = (tours ?? []).slice(0, TOUR_PREFETCH_LIMIT);
    let next = 0;
    let failuresInARow = 0;
    let lastFailure: unknown;
    const canLoadTours = () => failuresInARow < TOUR_PREFETCH_MAX_FAILURES_IN_A_ROW && isSyncCurrent();

    const needsPath = (tour: Tour) => {
      const queryKey = queryKeys.tourDetail(userId, tour.ID);
      const cached = client.getQueryState<TourDetailData>(queryKey);
      if (params.force || !cached?.data) return true;
      const age = Date.now() - cached.dataUpdatedAt;
      const fresh = !cached.isInvalidated && age < staleTime;
      const overviewState = client.getQueryState(overviewKey);
      // An edit during this sync outdates `tours`; then the path must come from the server.
      const overviewCurrent = overviewState?.dataUpdatedAt === overviewLoadedAt && !overviewState?.isInvalidated;
      if (overviewCurrent && cached.fetchStatus === 'idle' && age < TOUR_PATH_REUSE_MS && hasUnchangedPath(cached.data, tour)) {
        // Keep the time the path was loaded, so repeated reuse cannot extend its age.
        if (!fresh) client.setQueryData<TourDetailData>(queryKey, { tour, path: cached.data.path }, { updatedAt: cached.dataUpdatedAt });
        return false;
      }
      return !fresh;
    };

    // Returns the paths that could be loaded. Halving a failed bundle isolates the tours that fail on their own.
    const loadPaths = async (tourIds: string[]): Promise<Map<string, TourPathEntry[]>> => {
      if (!canLoadTours()) return new Map();
      try {
        const paths = await fetchTourPaths(params.accessToken, tourIds);
        failuresInARow = 0;
        return paths;
      } catch (error) {
        lastFailure = error;
        if (tourIds.length === 1 || !canSplitBundle(error)) {
          failuresInARow++;
          return new Map();
        }
        const middle = Math.ceil(tourIds.length / 2);
        const first = await loadPaths(tourIds.slice(0, middle));
        return new Map([...first, ...await loadPaths(tourIds.slice(middle))]);
      }
    };

    const prefetchBundle = async (bundle: Tour[]) => {
      const loaded: Awaited<ReturnType<typeof loadPaths>> = new Map();
      let request: Promise<void> | undefined;
      // Shared by all tours of the bundle; a retry only requests the ones still missing.
      const load = () => request ??= loadPaths(bundle.map(tour => tour.ID).filter(id => !loaded.has(id))).then(paths => {
        for (const [id, path] of paths) loaded.set(id, path);
      }).finally(() => { request = undefined; });
      await Promise.all(bundle.map(tour => attempt(client.fetchQuery<TourDetailData>({
        queryKey: queryKeys.tourDetail(userId, tour.ID), staleTime,
        // The overview already contains exactly the fields fetched by fetchTourById.
        queryFn: async () => {
          // Another tour's retry may already have loaded this path.
          if (!loaded.has(tour.ID)) await load();
          const path = loaded.get(tour.ID);
          if (!path) throw lastFailure ?? new Error('Offline sync stopped');
          return { tour, path };
        },
      }))));
    };

    await Promise.all(Array.from({ length: TOUR_PREFETCH_CONCURRENCY }, async () => {
      while (next < prefetchTours.length && canLoadTours()) {
        const bundle: Tour[] = [];
        while (next < prefetchTours.length && bundle.length < TOUR_PREFETCH_BUNDLE_SIZE) {
          const tour = prefetchTours[next++];
          if (needsPath(tour)) bundle.push(tour);
        }
        await prefetchBundle(bundle);
      }
    }));
    if (!isSyncCurrent()) return;
    if (failures.length) throw failures[0];
    await privateStorage.setItem(CORE_SYNC_METADATA_KEY, JSON.stringify({
      schemaVersion: CORE_SYNC_SCHEMA_VERSION, userId, lastSyncAt: new Date().toISOString(),
    } satisfies CoreOfflineSyncMetadata));
  } catch (error) {
    if (!isSyncCurrent()) return;
    throw error;
  }
}

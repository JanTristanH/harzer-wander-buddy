import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  buildPointsOfInterestFromCatalog,
  fetchAllPointsOfInterest, fetchCurrentUserProfile, fetchInactiveStampPointsOfInterest,
  fetchLatestVisitedStamp, fetchMapData, fetchParkingSpots, fetchProfileOverview, fetchStampboxes,
  fetchFriendsOverview, fetchTourPaths, fetchTours, fetchTourById,
} from '@/lib/api';
import { runCoreOfflineSync } from '@/lib/core-offline-sync';
import {
  fetchSharedInactiveStampPois, fetchSharedParkingSpots, fetchSharedStampsOverview,
  invalidateStampCatalogQueries, queryKeys,
} from '@/lib/queries';
import { invalidateVisitQueries } from '@/lib/query-invalidation';

jest.mock('@/lib/auth', () => ({ useAuth: jest.fn(), useIdTokenClaims: jest.fn() }));
jest.mock('@/lib/api', () => ({
  ...Object.fromEntries([
    'fetchAllPointsOfInterest', 'fetchCurrentUserProfile', 'fetchInactiveStampPointsOfInterest',
    'fetchLatestVisitedStamp', 'fetchMapData', 'fetchParkingSpots', 'fetchProfileOverview',
    'fetchStampboxes', 'fetchFriendsOverview', 'fetchTourPaths', 'fetchTours', 'fetchTourById',
  ].map(name => [name, jest.fn()])),
  buildPointsOfInterestFromCatalog: jest.requireActual('@/lib/api').buildPointsOfInterestFromCatalog,
}));

const metadataKey = 'hwb-core-offline-sync-v1';
const user = { id: 'alice', name: 'Alice' };
const stamps = [{ ID: 'stamp', number: '009', orderBy: '009', name: 'Brocken', latitude: 51.799, longitude: 10.615 }];
const inactiveStamps = [{ ID: 'stamp-expired', number: '005', orderBy: '005', name: 'Alte Stempelstelle', latitude: 51.75, longitude: 10.62 }];
const parkingSpots = [{ ID: 'parking-1', name: 'Torfhaus', latitude: 51.802, longitude: 10.537 }];
const friends = { currentUserId: 'alice', friends: [] };
const tours = Array.from({ length: 6 }, (_, index) => ({ ID: `tour-${index}`, name: `Tour ${index}` }));
let client: QueryClient;
const respondWithPath = (path: unknown[]) => (fetchTourPaths as jest.Mock)
  .mockImplementation(async (_token: string, ids: string[]) => new Map(ids.map(id => [id, path])));
const requestedTours = () => (fetchTourPaths as jest.Mock).mock.calls.map(([, ids]) => ids);
const params = () => ({ queryClient: client, accessToken: 'token', userId: 'alice', currentUserProfile: user });

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } } });
  (fetchStampboxes as jest.Mock).mockResolvedValue(stamps);
  (fetchInactiveStampPointsOfInterest as jest.Mock).mockResolvedValue([]);
  (fetchLatestVisitedStamp as jest.Mock).mockResolvedValue(null);
  (fetchFriendsOverview as jest.Mock).mockResolvedValue(friends);
  (fetchParkingSpots as jest.Mock).mockResolvedValue(parkingSpots);
  (fetchMapData as jest.Mock).mockResolvedValue({
    stamps,
    parkingSpots: parkingSpots.map(spot => ({ ...spot, kind: 'parking' })),
  });
  (fetchProfileOverview as jest.Mock).mockResolvedValue({ stamps, friends: [] });
  (fetchAllPointsOfInterest as jest.Mock).mockResolvedValue([]);
  // A sync cancelled in one test may leave its one-time answer unused.
  (fetchTours as jest.Mock).mockReset().mockResolvedValue(tours);
  (fetchTourPaths as jest.Mock).mockReset();
  respondWithPath([]);
  (fetchCurrentUserProfile as jest.Mock).mockResolvedValue(user);
});
afterEach(() => client.clear());

test('startup joins the visible list request and simultaneous syncs, without rereading tour metadata or AllPointsOfInterest', async () => {
  let release!: (value: typeof stamps) => void;
  (fetchStampboxes as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const visibleList = fetchSharedStampsOverview(client, 'token', 'alice');
  const first = runCoreOfflineSync(params());
  const second = runCoreOfflineSync(params());
  expect(first).toBe(second);
  await new Promise(resolve => setImmediate(resolve));
  expect(fetchStampboxes).toHaveBeenCalledTimes(1);
  release(stamps);
  await Promise.all([visibleList, first, second]);
  expect(fetchStampboxes).toHaveBeenCalledTimes(1);
  expect(fetchLatestVisitedStamp).toHaveBeenCalledTimes(1);
  expect(fetchParkingSpots).toHaveBeenCalledTimes(1);
  expect(fetchAllPointsOfInterest).not.toHaveBeenCalled();
  expect(fetchTourById).not.toHaveBeenCalled();
  expect(fetchTourPaths).toHaveBeenCalledTimes(1);
  expect(fetchMapData).toHaveBeenCalledWith('token', 'alice', stamps, null, 'validToday', undefined, parkingSpots);
  expect(fetchProfileOverview).toHaveBeenCalledWith('token', 'alice', user, stamps, friends);
  expect(client.getQueryData(queryKeys.pointsOfInterest('alice'))).toEqual([
    expect.objectContaining({ ID: 'stamp', name: 'Brocken', poiType: 'stamp', stampNumber: '009', orderBy: '009' }),
    expect.objectContaining({ ID: 'parking-1', name: 'Torfhaus', poiType: 'parking', orderBy: '999' }),
  ]);
  expect(client.getQueryData(queryKeys.tourDetail('alice', tours[0].ID))).toEqual({ tour: tours[0], path: [] });
});

test('restored complete recent data starts without any API requests', async () => {
  await runCoreOfflineSync(params());
  jest.clearAllMocks();
  await runCoreOfflineSync(params());
  for (const request of [fetchStampboxes, fetchInactiveStampPointsOfInterest, fetchParkingSpots, fetchMapData, fetchAllPointsOfInterest, fetchFriendsOverview, fetchProfileOverview, fetchTours, fetchTourPaths]) {
    expect(request).not.toHaveBeenCalled();
  }
});

test('sync preserves expired/relocated stamp POIs referenced by saved offline tours', async () => {
  (fetchInactiveStampPointsOfInterest as jest.Mock).mockResolvedValue(inactiveStamps);
  respondWithPath([
    {
      rank: 1,
      travelTime: {
        fromPoi: 'parking-1',
        toPoi: 'stamp-expired',
        positionString: '10.537;51.802;0;10.62;51.75;0;',
      },
    },
  ]);

  await runCoreOfflineSync(params());

  const pois = client.getQueryData<Array<{ ID: string; orderBy?: string }>>(queryKeys.pointsOfInterest('alice'));
  expect(pois?.map((poi) => poi.ID)).toEqual(['stamp-expired', 'stamp', 'parking-1']);
  expect(client.getQueryData(queryKeys.tourDetail('alice', tours[0].ID))).toEqual({
    tour: tours[0],
    path: [expect.objectContaining({ travelTime: expect.objectContaining({ toPoi: 'stamp-expired' }) })],
  });
});

test('a recent sync marker does not hide missing cached list data', async () => {
  await runCoreOfflineSync(params());
  client.removeQueries({ queryKey: queryKeys.stampsOverviewByFilter('alice', 'validToday'), exact: true });
  await runCoreOfflineSync(params());
  expect(fetchStampboxes).toHaveBeenCalledTimes(2);
  expect(fetchMapData).toHaveBeenCalledTimes(1);
});

test('data older than fifteen minutes is refreshed despite the global infinite stale time', async () => {
  await runCoreOfflineSync(params());
  const oldTime = Date.now() - 20 * 60 * 1000;
  for (const query of client.getQueryCache().getAll()) {
    client.setQueryData(query.queryKey, query.state.data, { updatedAt: oldTime });
  }
  await AsyncStorage.setItem(metadataKey, JSON.stringify({ schemaVersion: 2, userId: 'alice', lastSyncAt: new Date(oldTime).toISOString() }));
  await runCoreOfflineSync(params());
  expect(fetchStampboxes).toHaveBeenCalledTimes(2);
  expect(fetchTourPaths).toHaveBeenCalledTimes(2);
});

test('a visit refreshes tours but only reloads changed or day-old paths', async () => {
  const path = [{ rank: 1, travelTime: { positionString: '10;51;0;11;52;0;' } }];
  const routed = tours.map((tour, index) => ({ ...tour, idListTravelTimes: `edge-${index}`, newStampCountForUser: 2 }));
  (fetchTours as jest.Mock).mockResolvedValue(routed);
  respondWithPath(path);
  await runCoreOfflineSync(params());
  expect(fetchTourPaths).toHaveBeenCalledTimes(1);

  (fetchTourPaths as jest.Mock).mockClear();
  const visited = routed.map((tour, index) => ({
    ...tour, newStampCountForUser: 1, ...(index === 0 ? { idListTravelTimes: 'edge-new' } : {}),
  }));
  (fetchTours as jest.Mock).mockResolvedValue(visited);
  await invalidateVisitQueries(client);
  await runCoreOfflineSync(params());
  expect(requestedTours()).toEqual([['tour-0']]);
  expect(client.getQueryData(queryKeys.tourDetail('alice', 'tour-1'))).toEqual({ tour: visited[1], path });

  (fetchTourPaths as jest.Mock).mockClear();
  const dayOldKey = queryKeys.tourDetail('alice', 'tour-2');
  client.setQueryData(dayOldKey, client.getQueryData(dayOldKey), { updatedAt: Date.now() - 23.9 * 60 * 60 * 1000 });
  await invalidateVisitQueries(client);
  await runCoreOfflineSync(params());
  expect(fetchTourPaths).not.toHaveBeenCalled();

  // Reuse must not renew the age of the path.
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 20 * 60 * 1000);
  await runCoreOfflineSync(params());
  now.mockRestore();
  expect(requestedTours()).toEqual([['tour-2']]);
});

const manyTours = Array.from({ length: 50 }, (_, index) => ({ ID: `tour-${index}`, name: 'Tour' }));
const savedTours = () => manyTours.filter(tour => client.getQueryData(queryKeys.tourDetail('alice', tour.ID))).map(tour => tour.ID);

test('tour geometry preload bundles tours with bounded concurrency', async () => {
  (fetchTours as jest.Mock).mockResolvedValue(manyTours);
  let active = 0, maximum = 0;
  (fetchTourPaths as jest.Mock).mockImplementation(async (_token: string, ids: string[]) => {
    active++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active--;
    return new Map(ids.map(id => [id, [{ tour_ID: id, rank: 1 }]]));
  });
  await runCoreOfflineSync(params());
  expect(maximum).toBe(2);
  expect(requestedTours().map(ids => ids.length)).toEqual([15, 15, 15, 5]);
  for (const tour of manyTours) {
    expect(client.getQueryData(queryKeys.tourDetail('alice', tour.ID))).toEqual({ tour, path: [{ tour_ID: tour.ID, rank: 1 }] });
  }
});

test.each([
  ['a rejected tour', { status: 500 }],
  ['a truncated response', { name: 'TruncatedResponseError' }],
])('isolates %s without losing the other tours of its bundle', async (_label, reason) => {
  (fetchTours as jest.Mock).mockResolvedValue(manyTours);
  (fetchTourPaths as jest.Mock).mockImplementation(async (_token: string, ids: string[]) => {
    if (ids.includes('tour-20')) throw Object.assign(new Error('broken'), reason);
    return new Map(ids.map(id => [id, []]));
  });
  await expect(runCoreOfflineSync(params())).rejects.toThrow('broken');
  expect(savedTours()).toEqual(manyTours.map(tour => tour.ID).filter(id => id !== 'tour-20'));
  expect(await AsyncStorage.getItem(metadataKey)).toBeNull();
});

test('a retry within the sync only requests the tours still missing', async () => {
  client.setDefaultOptions({ queries: { retry: 1, retryDelay: 1 } });
  let broken = true;
  (fetchTourPaths as jest.Mock).mockImplementation(async (_token: string, ids: string[]) => {
    if (broken && ids.includes('tour-1')) {
      if (ids.length === 1) broken = false;
      throw Object.assign(new Error('broken'), { status: 500 });
    }
    return new Map(ids.map(id => [id, []]));
  });
  await runCoreOfflineSync(params());
  expect(requestedTours().at(-1)).toEqual(['tour-1']);
  expect(await AsyncStorage.getItem(metadataKey)).not.toBeNull();
});

test('tours retrying one after another share the bundle loaded by the first retry', async () => {
  let retries = 0;
  client.setDefaultOptions({ queries: { retry: 1, retryDelay: () => 10 * ++retries } });
  (fetchTourPaths as jest.Mock).mockRejectedValueOnce(new TypeError('Network request failed'));
  await runCoreOfflineSync(params());
  expect(requestedTours()).toEqual([tours.map(tour => tour.ID), tours.map(tour => tour.ID)]);
  expect(await AsyncStorage.getItem(metadataKey)).not.toBeNull();
});

test('gives up quickly when the server rejects every tour', async () => {
  (fetchTours as jest.Mock).mockResolvedValue(manyTours);
  (fetchTourPaths as jest.Mock).mockRejectedValue(Object.assign(new Error('down'), { status: 500 }));
  await expect(runCoreOfflineSync(params())).rejects.toThrow('down');
  expect((fetchTourPaths as jest.Mock).mock.calls.length).toBeLessThanOrEqual(16);
});

test('logout while a bundle is loading neither splits it nor stores its tours', async () => {
  (fetchTours as jest.Mock).mockResolvedValue(manyTours);
  let current = true;
  (fetchTourPaths as jest.Mock).mockImplementation(async () => {
    if (current) { current = false; await client.cancelQueries(); client.clear(); }
    throw Object.assign(new Error('broken'), { status: 500 });
  });
  await runCoreOfflineSync({ ...params(), isSessionCurrent: () => current });
  expect((fetchTourPaths as jest.Mock).mock.calls.length).toBeLessThanOrEqual(2);
  expect(client.getQueryCache().getAll()).toEqual([]);
  expect(await AsyncStorage.getItem(metadataKey)).toBeNull();
});

test('logout or account switch stops subsequent work and does not record a completed sync', async () => {
  let current = true;
  let release!: (value: typeof stamps) => void;
  (fetchStampboxes as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const pending = runCoreOfflineSync({ ...params(), isSessionCurrent: () => current });
  await new Promise(resolve => setImmediate(resolve));
  current = false;
  release(stamps);
  await pending;
  expect(fetchMapData).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem(metadataKey)).toBeNull();
  expect(client.getQueryData(queryKeys.mapData('bob'))).toBeUndefined();
});

test('does not start an anonymous sync while the user identity is unresolved', async () => {
  await runCoreOfflineSync({ ...params(), userId: undefined });
  expect(fetchStampboxes).not.toHaveBeenCalled();
});


test('a failed geometry refresh retains an already cached offline tour', async () => {
  const path = [{ rank: 1, travelTime: { positionString: '10;51;0;11;52;0;' } }];
  respondWithPath(path);
  await runCoreOfflineSync(params());
  const key = queryKeys.tourDetail('alice', tours[0].ID);
  const cached = client.getQueryData(key);
  client.setQueryData(key, cached, { updatedAt: Date.now() - 20 * 60 * 1000 });
  await AsyncStorage.removeItem(metadataKey);
  (fetchTourPaths as jest.Mock).mockRejectedValue(new TypeError('Network request failed'));
  await expect(runCoreOfflineSync(params())).rejects.toThrow('Network request failed');
  expect(client.getQueryData(key)).toEqual(cached);
  expect(await AsyncStorage.getItem(metadataKey)).toBeNull();
});


test('fills a missing offline tour even when the last sync marker is recent', async () => {
  await runCoreOfflineSync(params());
  client.removeQueries({ queryKey: queryKeys.tourDetail('alice', tours[0].ID), exact: true });
  await runCoreOfflineSync(params());
  expect(fetchTourPaths).toHaveBeenCalledTimes(2);
  expect(fetchStampboxes).toHaveBeenCalledTimes(1);
});

test('late offline sync completion does not overwrite refreshed POI picker after admin stamp save', async () => {
  let releaseTours!: (value: typeof tours) => void;
  let expiredName = 'Alter abgelaufener Stempel';
  (fetchInactiveStampPointsOfInterest as jest.Mock).mockImplementation(async () => [
    { ...inactiveStamps[0], name: expiredName },
  ]);
  (fetchTours as jest.Mock).mockImplementationOnce(
    () => new Promise<typeof tours>((resolve) => { releaseTours = resolve; })
  );

  const poiKey = queryKeys.pointsOfInterest('alice');
  const pendingSync = runCoreOfflineSync(params());
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  const poiObserver = new QueryObserver(client, {
    queryKey: poiKey,
    queryFn: async () => {
      const [overview, inactive, parking] = await Promise.all([
        fetchSharedStampsOverview(client, 'token', 'alice'),
        fetchSharedInactiveStampPois(client, 'token', 'alice'),
        fetchSharedParkingSpots(client, 'token', 'alice'),
      ]);
      return buildPointsOfInterestFromCatalog(overview.stamps, parking, inactive);
    },
  });
  const unsub = poiObserver.subscribe(() => {});
  await client.refetchQueries({ queryKey: poiKey });
  expect(poiObserver.getCurrentResult().data?.find((poi) => poi.ID === 'stamp-expired')?.name).toBe(
    'Alter abgelaufener Stempel'
  );

  // Admin renames the expired stamp while startup sync's tours request is still held.
  expiredName = 'Neuer abgelaufener Stempel';
  await invalidateStampCatalogQueries(client, 'alice', 'stamp-expired');
  expect(poiObserver.getCurrentResult().data?.find((poi) => poi.ID === 'stamp-expired')?.name).toBe(
    'Neuer abgelaufener Stempel'
  );

  // Releasing tours must not revert the POI picker to pre-save captured data.
  releaseTours(tours);
  await pendingSync;

  expect(poiObserver.getCurrentResult().data?.find((poi) => poi.ID === 'stamp-expired')?.name).toBe(
    'Neuer abgelaufener Stempel'
  );
  expect(client.getQueryState(poiKey)?.isInvalidated).toBe(false);
  expect(await AsyncStorage.getItem(metadataKey)).toBeNull();
  unsub();
});

test('forced offline sync map queryFn reads fresh post-save stamps after admin stamp save', async () => {
  let stampName = 'Alter Stempel';
  let releaseForcedMapFetch!: (value: { stamps: typeof stamps; parkingSpots: unknown[] }) => void;
  (fetchStampboxes as jest.Mock).mockImplementation(async () => [{ ...stamps[0], name: stampName }]);
  (fetchMapData as jest.Mock).mockImplementation(
    async (_token: string, _userId: string, passedStamps: typeof stamps, _lv: unknown, _m: unknown, _g: unknown, passedParking: typeof parkingSpots) => ({
      stamps: passedStamps,
      parkingSpots: (passedParking ?? parkingSpots).map((spot) => ({ ...spot, kind: 'parking' })),
    })
  );

  const mapKey = queryKeys.mapData('alice');
  const mapObserver = new QueryObserver(client, {
    queryKey: mapKey,
    queryFn: async () => {
      const [overview, parking] = await Promise.all([
        fetchSharedStampsOverview(client, 'token', 'alice'),
        fetchSharedParkingSpots(client, 'token', 'alice'),
      ]);
      return fetchMapData('token', 'alice', overview.stamps, overview.lastVisited, 'validToday', undefined, parking);
    },
  });
  const unsub = mapObserver.subscribe(() => {});
  await client.refetchQueries({ queryKey: mapKey });
  expect(mapObserver.getCurrentResult().data?.stamps[0]?.name).toBe('Alter Stempel');

  // Force offline sync and hold the map fetch it installs on the active map query.
  (fetchMapData as jest.Mock).mockImplementationOnce(
    () => new Promise((resolve) => { releaseForcedMapFetch = resolve; })
  );
  const pendingSync = runCoreOfflineSync({ ...params(), force: true });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  // Admin renames the stamp and invalidates while the forced sync's map fetch is held.
  stampName = 'Neuer Stempel';
  await invalidateStampCatalogQueries(client, 'alice', 'stamp');

  expect(mapObserver.getCurrentResult().status).toBe('success');
  expect(mapObserver.getCurrentResult().fetchStatus).toBe('idle');
  expect(mapObserver.getCurrentResult().data?.stamps[0]?.name).toBe('Neuer Stempel');
  expect(client.getQueryState(mapKey)?.isInvalidated).toBe(false);

  // Release the cancelled pre-save map fetch; sync should exit cleanly without regressing cache.
  releaseForcedMapFetch({
    stamps: [{ ...stamps[0], name: 'Alter Stempel' }],
    parkingSpots: parkingSpots.map((spot) => ({ ...spot, kind: 'parking' })),
  });
  await pendingSync;

  expect(mapObserver.getCurrentResult().data?.stamps[0]?.name).toBe('Neuer Stempel');
  expect(client.getQueryState(mapKey)?.isInvalidated).toBe(false);
  unsub();
});

test('sync resuming while catalog invalidation is underway cannot republish pre-save POI data', async () => {
  let stampName = 'Brocken';
  let releaseMetadata!: (value: string | null) => void;
  let releaseTours!: (value: typeof tours) => void;

  (fetchStampboxes as jest.Mock).mockImplementation(async () => [{ ...stamps[0], name: stampName }]);
  (fetchTours as jest.Mock).mockImplementationOnce(
    () => new Promise((resolve) => { releaseTours = resolve; })
  );

  // Seed cached overview and an active POI picker observer before sync starts.
  await fetchSharedStampsOverview(client, 'token', 'alice');
  const poiKey = queryKeys.pointsOfInterest('alice');
  const poiObserver = new QueryObserver(client, {
    queryKey: poiKey,
    queryFn: async () => {
      const [overview, inactive, parking] = await Promise.all([
        fetchSharedStampsOverview(client, 'token', 'alice'),
        fetchSharedInactiveStampPois(client, 'token', 'alice'),
        fetchSharedParkingSpots(client, 'token', 'alice'),
      ]);
      return buildPointsOfInterestFromCatalog(overview.stamps, parking, inactive);
    },
  });
  const unsub = poiObserver.subscribe(() => {});
  await client.refetchQueries({ queryKey: poiKey });
  expect(poiObserver.getCurrentResult().data?.find((poi) => poi.ID === 'stamp')?.name).toBe('Brocken');

  // Defer the startup metadata read, then resolve it and start catalog invalidation on the same turn.
  (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(
    () => new Promise((resolve) => { releaseMetadata = resolve; })
  );
  const pendingSync = runCoreOfflineSync(params());
  releaseMetadata(null);
  await Promise.resolve();

  stampName = 'Renamed';
  await invalidateStampCatalogQueries(client, 'alice', 'stamp');
  expect(poiObserver.getCurrentResult().data?.find((poi) => poi.ID === 'stamp')?.name).toBe('Renamed');

  if (releaseTours) {
    releaseTours(tours);
  }
  await pendingSync;

  expect(poiObserver.getCurrentResult().data?.find((poi) => poi.ID === 'stamp')?.name).toBe('Renamed');
  expect(client.getQueryState(poiKey)?.isInvalidated).toBe(false);
  unsub();
});

test('single lost requests neither stop the other offline data nor repeat it in the next run', async () => {
  (fetchFriendsOverview as jest.Mock).mockRejectedValueOnce(new TypeError('Network request failed'));
  (fetchTourPaths as jest.Mock).mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(runCoreOfflineSync(params())).rejects.toThrow('Network request failed');
  const saved = () => tours.filter(tour => client.getQueryData(queryKeys.tourDetail('alice', tour.ID)));
  expect(saved()).toHaveLength(0);
  expect(client.getQueryData(queryKeys.pointsOfInterest('alice'))).toBeDefined();
  expect(await AsyncStorage.getItem(metadataKey)).toBeNull();

  await runCoreOfflineSync(params());
  expect(saved()).toHaveLength(tours.length);
  expect(client.getQueryData(queryKeys.profileOverview('alice'))).toBeDefined();
  expect(fetchTourPaths).toHaveBeenCalledTimes(2);
  expect(fetchStampboxes).toHaveBeenCalledTimes(1);
  expect(await AsyncStorage.getItem(metadataKey)).not.toBeNull();
});

test('stops loading tours when the connection is gone', async () => {
  (fetchTours as jest.Mock).mockResolvedValue(manyTours);
  (fetchTourPaths as jest.Mock).mockRejectedValue(new TypeError('Network request failed'));
  await expect(runCoreOfflineSync(params())).rejects.toThrow('Network request failed');
  expect((fetchTourPaths as jest.Mock).mock.calls.length).toBeLessThanOrEqual(4);
});

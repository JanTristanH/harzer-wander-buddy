import { renderHook } from '@testing-library/react-native';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import {
  fetchAllPointsOfInterest,
  fetchInactiveStampPointsOfInterest,
  fetchLatestVisitedStamp,
  fetchMapData,
  fetchParkingSpots,
  fetchPublicStampboxes,
  fetchStampDetail,
  fetchStampboxes,
  fetchTourById,
  fetchTourPath,
  fetchUserProfileOverview,
  type FriendsOverviewData,
  type ParkingSpot,
  type Stampbox,
  type Tour,
} from '@/lib/api';
import {
  CORE_QUERY_STALE_TIME,
  fetchSharedGuestStampsOverview,
  queryKeys,
  useGuestMapDataQuery,
  useMapDataQuery,
  usePointsOfInterestQuery,
  useStampDetailQuery,
  useTourDetailQuery,
  useUserProfileOverviewQuery,
} from '@/lib/queries';

const mockQuery = jest.fn().mockReturnValue({ data: undefined });
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQuery: (options: unknown) => mockQuery(options),
  useQueryClient: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    accessToken: 'token',
    getValidAccessToken: async () => 'token',
    isAuthenticated: true,
    isLoading: false,
    logout: jest.fn(),
  }),
  useIdTokenClaims: () => ({ sub: 'alice', name: 'Alice' }),
}));
jest.mock('@/lib/api', () => ({
  ...Object.fromEntries(
    [
      'fetchAllPointsOfInterest',
      'fetchInactiveStampPointsOfInterest',
      'fetchLatestVisitedStamp',
      'fetchMapData',
      'fetchParkingSpots',
      'fetchPublicStampboxes',
      'fetchStampDetail',
      'fetchStampboxes',
      'fetchTourById',
      'fetchTourPath',
      'fetchUserProfileOverview',
    ].map((name) => [name, jest.fn()])
  ),
  fetchPublicMapData: jest.requireActual('@/lib/api').fetchPublicMapData,
  buildPointsOfInterestFromCatalog: jest.requireActual('@/lib/api').buildPointsOfInterestFromCatalog,
}));

const sampleStamps: Stampbox[] = [
  {
    ID: 'stamp-1',
    number: '009',
    orderBy: '009',
    name: 'Brocken',
    latitude: 51.799,
    longitude: 10.615,
    hasVisited: true,
  },
];
const sampleParking: ParkingSpot[] = [
  {
    ID: 'parking-1',
    name: 'Torfhaus',
    latitude: 51.802,
    longitude: 10.537,
  },
];
const sampleTour: Tour = {
  ID: 'tour-1',
  name: 'Brockenrunde',
  distance: 12000,
  duration: 10800,
  stampCount: 3,
  newStampCountForUser: 1,
  idListTravelTimes: 'tt-1',
  totalElevationGain: 450,
  totalElevationLoss: 450,
  averageGroupStampings: 1.5,
};
const sampleFriends: FriendsOverviewData = {
  currentUserId: 'alice',
  friendCount: 1,
  incomingRequestCount: 0,
  outgoingRequestCount: 0,
  friends: [
    {
      id: 'bob',
      name: 'Bob',
      friendshipId: 'fr-1',
      isAllowedToStampForMe: true,
      isAllowedToStampForFriend: false,
      visitedCount: 10,
      completionPercent: 5,
    },
  ],
  incomingRequests: [],
  outgoingRequests: [],
};

let client: QueryClient;

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } },
  });
  jest.mocked(useQueryClient).mockReturnValue(client);
  (fetchStampboxes as jest.Mock).mockResolvedValue(sampleStamps);
  (fetchInactiveStampPointsOfInterest as jest.Mock).mockResolvedValue([]);
  (fetchLatestVisitedStamp as jest.Mock).mockResolvedValue(null);
  (fetchParkingSpots as jest.Mock).mockResolvedValue(sampleParking);
  (fetchMapData as jest.Mock).mockResolvedValue({
    stamps: sampleStamps.map((stamp) => ({ ...stamp, kind: 'visited-stamp' })),
    parkingSpots: sampleParking.map((spot) => ({ ...spot, kind: 'parking' })),
  });
  (fetchPublicStampboxes as jest.Mock).mockResolvedValue(sampleStamps);
  (fetchTourById as jest.Mock).mockResolvedValue(sampleTour);
  (fetchTourPath as jest.Mock).mockResolvedValue([]);
  (fetchStampDetail as jest.Mock).mockResolvedValue({ stamp: sampleStamps[0] });
  (fetchUserProfileOverview as jest.Mock).mockResolvedValue({ userId: 'bob' });
});

afterEach(() => {
  jest.restoreAllMocks();
  client.clear();
});

test('usePointsOfInterestQuery derives POIs from cached stamps, inactive stamps, and parking without hitting AllPointsOfInterest', async () => {
  client.setQueryData(queryKeys.stampsOverviewByFilter('alice', 'validToday'), {
    stamps: sampleStamps,
    lastVisited: null,
  });
  client.setQueryData(queryKeys.inactiveStampPois('alice'), [
    {
      ID: 'stamp-old',
      number: '001',
      orderBy: '001',
      name: 'Alt',
      latitude: 51.75,
      longitude: 10.6,
    },
  ]);
  client.setQueryData(queryKeys.parkingSpots('alice'), sampleParking);

  await renderHook(() => usePointsOfInterestQuery());
  const points = await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchAllPointsOfInterest).not.toHaveBeenCalled();
  expect(fetchStampboxes).not.toHaveBeenCalled();
  expect(fetchInactiveStampPointsOfInterest).not.toHaveBeenCalled();
  expect(fetchParkingSpots).not.toHaveBeenCalled();
  expect(points).toEqual([
    expect.objectContaining({ ID: 'stamp-old', poiType: 'stamp', stampNumber: '001' }),
    expect.objectContaining({ ID: 'stamp-1', poiType: 'stamp', stampNumber: '009' }),
    expect.objectContaining({ ID: 'parking-1', poiType: 'parking', orderBy: '999' }),
  ]);
});

test('useTourDetailQuery reuses cached tour metadata from toursOverview and falls back when invalidated', async () => {
  client.setQueryData(queryKeys.toursOverview('alice'), [sampleTour]);

  await renderHook(() => useTourDetailQuery('tour-1'));
  const cachedResult = await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchTourById).not.toHaveBeenCalled();
  expect(fetchTourPath).toHaveBeenCalledWith('token', 'tour-1');
  expect(cachedResult).toEqual({ tour: sampleTour, path: [] });

  await client.invalidateQueries({ queryKey: queryKeys.toursOverview('alice'), refetchType: 'none' });
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchTourById).toHaveBeenCalledWith('token', 'tour-1', ['alice']);
});

test('useTourDetailQuery derives incomplete elevation from the path, whoever filled the cache', async () => {
  await renderHook(() => useTourDetailQuery('tour-1'));
  const { select } = mockQuery.mock.calls[0][0];
  const path = [{ travelTime: { travelMode: 'walk', elevationGain: null, elevationLoss: null } }];

  expect(select({ tour: sampleTour, path }).tour.elevationIncomplete).toBe(true);
  expect(select({ tour: { ...sampleTour, elevationIncomplete: false }, path }).tour.elevationIncomplete).toBe(false);
});

test('useMapDataQuery reuses cached ParkingSpots across group switches and non-forced refetches', async () => {
  await renderHook(() => useMapDataQuery());
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchParkingSpots).toHaveBeenCalledTimes(1);
  expect(fetchMapData).toHaveBeenLastCalledWith(
    'token',
    'alice',
    sampleStamps,
    null,
    'validToday',
    ['alice'],
    sampleParking
  );

  // Simulate stamp visit global invalidation followed by map refetch + hiking group switch
  await client.invalidateQueries({ refetchType: 'none' });
  await renderHook(() => useMapDataQuery({ groupUserIds: ['bob'] }));
  await mockQuery.mock.calls[1][0].queryFn();

  expect(fetchParkingSpots).toHaveBeenCalledTimes(1);
  expect(fetchMapData).toHaveBeenLastCalledWith(
    'token',
    'alice',
    sampleStamps,
    null,
    'validToday',
    ['alice', 'bob'],
    sampleParking
  );
});

function mockPublicParking() {
  return jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ value: sampleParking }),
  } as Response);
}

test('guest map starts parking while sharing the pending guest list request', async () => {
  const parking = mockPublicParking();
  let resolveStamps!: (stamps: Stampbox[]) => void;
  jest.mocked(fetchPublicStampboxes).mockReturnValueOnce(
    new Promise((resolve) => { resolveStamps = resolve; })
  );
  const list = fetchSharedGuestStampsOverview(client);
  await renderHook(() => useGuestMapDataQuery());
  const map = mockQuery.mock.calls[0][0].queryFn();

  const firstRequest = parking.mock.calls[0]?.[0];
  resolveStamps(sampleStamps);
  await list;
  await expect(map).resolves.toMatchObject({
    stamps: [{ ID: 'stamp-1', kind: 'open-stamp', hasVisited: false }],
    parkingSpots: [{ ID: 'parking-1', kind: 'parking' }],
  });
  expect(firstRequest).toContain('/public/ParkingSpots');
  expect(parking).toHaveBeenCalledTimes(1);
  expect(fetchPublicStampboxes).toHaveBeenCalledTimes(1);
});

test('useGuestMapDataQuery reuses cached public stamps from stampsOverviewByFilter', async () => {
  client.setQueryData(queryKeys.stampsOverviewByFilter(undefined, 'validToday'), {
    stamps: sampleStamps,
    lastVisited: null,
  });

  const parking = mockPublicParking();
  await renderHook(() => useGuestMapDataQuery());
  const map = await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchPublicStampboxes).not.toHaveBeenCalled();
  expect(parking).toHaveBeenCalledTimes(1);
  expect(map.stamps[0].ID).toBe(sampleStamps[0].ID);
});

test('useStampDetailQuery passes cached accepted friends from friendsOverview to fetchStampDetail', async () => {
  client.setQueryData(queryKeys.friendsOverview('alice'), sampleFriends);

  await renderHook(() => useStampDetailQuery('stamp-1'));
  await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchStampDetail).toHaveBeenCalledWith(
    'token',
    'stamp-1',
    'alice',
    ['alice'],
    [
      expect.objectContaining({
        ID: 'bob',
        name: 'Bob',
        FriendshipID: 'fr-1',
        status: 'accepted',
      }),
    ]
  );
});

test('useUserProfileOverviewQuery passes cached stamps and friends to fetchUserProfileOverview', async () => {
  client.setQueryData(queryKeys.stampsOverviewByFilter('alice', 'validToday'), {
    stamps: sampleStamps,
    lastVisited: null,
  });
  client.setQueryData(queryKeys.friendsOverview('alice'), sampleFriends);

  await renderHook(() => useUserProfileOverviewQuery('bob'));
  await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchUserProfileOverview).toHaveBeenCalledWith(
    'token',
    'bob',
    'alice',
    sampleStamps,
    sampleFriends
  );
});

test('detail queries reject stale persisted caches, refresh from network on explicit refetch, and support uncached deep links', async () => {
  const staleAt = Date.now() - CORE_QUERY_STALE_TIME - 60_000;

  // 1. Stale toursOverview (> 15 min) must NOT be reused by useTourDetailQuery
  client.setQueryData(queryKeys.toursOverview('alice'), [sampleTour], { updatedAt: staleAt });
  await renderHook(() => useTourDetailQuery('tour-1'));
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchTourById).toHaveBeenCalledTimes(1);

  // 2. Explicit refresh on an already-loaded tour detail bypasses fresh toursOverview
  jest.clearAllMocks();
  client.setQueryData(queryKeys.toursOverview('alice'), [sampleTour]);
  client.setQueryData(queryKeys.tourDetail('alice', 'tour-1'), { tour: sampleTour, path: [] });
  await renderHook(() => useTourDetailQuery('tour-1'));
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchTourById).toHaveBeenCalledTimes(1);

  // 3. Uncached tour deep link fetches tour metadata from network
  jest.clearAllMocks();
  client.clear();
  await renderHook(() => useTourDetailQuery('tour-deep'));
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchTourById).toHaveBeenCalledWith('token', 'tour-deep', ['alice']);

  // 4. Stale friendsOverview (> 15 min), explicit refresh, and uncached deep link on useStampDetailQuery
  jest.clearAllMocks();
  client.setQueryData(queryKeys.friendsOverview('alice'), sampleFriends, { updatedAt: staleAt });
  await renderHook(() => useStampDetailQuery('stamp-1'));
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchStampDetail).toHaveBeenLastCalledWith('token', 'stamp-1', 'alice', ['alice'], undefined);

  client.setQueryData(queryKeys.friendsOverview('alice'), sampleFriends);
  client.setQueryData(queryKeys.stampDetail('alice', 'stamp-1'), { stamp: sampleStamps[0] });
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchStampDetail).toHaveBeenLastCalledWith('token', 'stamp-1', 'alice', ['alice'], undefined);

  client.clear();
  await renderHook(() => useStampDetailQuery('stamp-deep'));
  await mockQuery.mock.calls[1][0].queryFn();
  expect(fetchStampDetail).toHaveBeenLastCalledWith('token', 'stamp-deep', 'alice', ['alice'], undefined);

  // 5. Stale caches and explicit refresh on useUserProfileOverviewQuery refresh relationships from network
  jest.clearAllMocks();
  client.setQueryData(
    queryKeys.stampsOverviewByFilter('alice', 'validToday'),
    { stamps: sampleStamps, lastVisited: null },
    { updatedAt: staleAt }
  );
  client.setQueryData(queryKeys.friendsOverview('alice'), sampleFriends, { updatedAt: staleAt });
  await renderHook(() => useUserProfileOverviewQuery('bob'));
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchUserProfileOverview).toHaveBeenLastCalledWith('token', 'bob', 'alice', undefined, undefined);

  client.setQueryData(queryKeys.stampsOverviewByFilter('alice', 'validToday'), {
    stamps: sampleStamps,
    lastVisited: null,
  });
  client.setQueryData(queryKeys.friendsOverview('alice'), sampleFriends);
  client.setQueryData(queryKeys.userProfileOverview('alice', 'bob'), { userId: 'bob' });
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchUserProfileOverview).toHaveBeenLastCalledWith('token', 'bob', 'alice', undefined, undefined);
});

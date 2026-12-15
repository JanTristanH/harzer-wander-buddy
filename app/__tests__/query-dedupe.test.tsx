import { renderHook } from '@testing-library/react-native';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import {
  fetchAllPointsOfInterest,
  fetchLatestVisitedStamp,
  fetchMapData,
  fetchParkingSpots,
  fetchPublicMapData,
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
      'fetchLatestVisitedStamp',
      'fetchMapData',
      'fetchParkingSpots',
      'fetchPublicMapData',
      'fetchPublicStampboxes',
      'fetchStampDetail',
      'fetchStampboxes',
      'fetchTourById',
      'fetchTourPath',
      'fetchUserProfileOverview',
    ].map((name) => [name, jest.fn()])
  ),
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
  (fetchLatestVisitedStamp as jest.Mock).mockResolvedValue(null);
  (fetchParkingSpots as jest.Mock).mockResolvedValue(sampleParking);
  (fetchMapData as jest.Mock).mockResolvedValue({
    stamps: sampleStamps.map((stamp) => ({ ...stamp, kind: 'visited-stamp' })),
    parkingSpots: sampleParking.map((spot) => ({ ...spot, kind: 'parking' })),
  });
  (fetchPublicStampboxes as jest.Mock).mockResolvedValue(sampleStamps);
  (fetchPublicMapData as jest.Mock).mockResolvedValue({
    stamps: sampleStamps.map((stamp) => ({ ...stamp, kind: 'open-stamp' })),
    parkingSpots: sampleParking.map((spot) => ({ ...spot, kind: 'parking' })),
  });
  (fetchTourById as jest.Mock).mockResolvedValue(sampleTour);
  (fetchTourPath as jest.Mock).mockResolvedValue([]);
  (fetchStampDetail as jest.Mock).mockResolvedValue({ stamp: sampleStamps[0] });
  (fetchUserProfileOverview as jest.Mock).mockResolvedValue({ userId: 'bob' });
});

afterEach(() => {
  client.clear();
});

test('usePointsOfInterestQuery derives POIs from cached stamps and parking without hitting AllPointsOfInterest', async () => {
  client.setQueryData(queryKeys.stampsOverviewByFilter('alice', 'validToday'), {
    stamps: sampleStamps,
    lastVisited: null,
  });
  client.setQueryData(queryKeys.parkingSpots('alice'), sampleParking);

  renderHook(() => usePointsOfInterestQuery());
  const points = await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchAllPointsOfInterest).not.toHaveBeenCalled();
  expect(fetchStampboxes).not.toHaveBeenCalled();
  expect(fetchParkingSpots).not.toHaveBeenCalled();
  expect(points).toEqual([
    expect.objectContaining({ ID: 'stamp-1', poiType: 'stamp', stampNumber: '009' }),
    expect.objectContaining({ ID: 'parking-1', poiType: 'parking', orderBy: '999' }),
  ]);
});

test('useTourDetailQuery reuses cached tour metadata from toursOverview and falls back when invalidated', async () => {
  client.setQueryData(queryKeys.toursOverview('alice'), [sampleTour]);

  renderHook(() => useTourDetailQuery('tour-1'));
  const cachedResult = await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchTourById).not.toHaveBeenCalled();
  expect(fetchTourPath).toHaveBeenCalledWith('token', 'tour-1');
  expect(cachedResult).toEqual({ tour: sampleTour, path: [] });

  await client.invalidateQueries({ queryKey: queryKeys.toursOverview('alice'), refetchType: 'none' });
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchTourById).toHaveBeenCalledWith('token', 'tour-1', ['alice']);
});

test('useMapDataQuery reuses cached ParkingSpots across group switches and non-forced refetches', async () => {
  renderHook(() => useMapDataQuery());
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
  renderHook(() => useMapDataQuery({ groupUserIds: ['bob'] }));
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

test('useGuestMapDataQuery reuses cached public stamps from stampsOverviewByFilter', async () => {
  client.setQueryData(queryKeys.stampsOverviewByFilter(undefined, 'validToday'), {
    stamps: sampleStamps,
    lastVisited: null,
  });

  renderHook(() => useGuestMapDataQuery());
  await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchPublicStampboxes).not.toHaveBeenCalled();
  expect(fetchPublicMapData).toHaveBeenCalledWith(sampleStamps, 'validToday');
});

test('useStampDetailQuery passes cached accepted friends from friendsOverview to fetchStampDetail', async () => {
  client.setQueryData(queryKeys.friendsOverview('alice'), sampleFriends);

  renderHook(() => useStampDetailQuery('stamp-1'));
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

  renderHook(() => useUserProfileOverviewQuery('bob'));
  await mockQuery.mock.calls[0][0].queryFn();

  expect(fetchUserProfileOverview).toHaveBeenCalledWith(
    'token',
    'bob',
    'alice',
    sampleStamps,
    sampleFriends
  );
});

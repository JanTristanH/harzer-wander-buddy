import { randomUUID } from 'expo-crypto';
import { useMemo, useRef } from 'react';
import { stampProgress } from '@/lib/stamp-progress';
import {
  hashKey,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useConnectivity } from '@/lib/connectivity';
import { Platform } from 'react-native';
import { nearbyFromCatalog, visitsFromProfile } from '@/lib/cached-details';
import { useOfflineVisitData } from '@/lib/offline-visit-overlay';

import {
  buildPointsOfInterestFromCatalog,
  createTourOnce,
  deleteTour,
  fetchInactiveStampPointsOfInterest,
  fetchPendingNoticeCount,
  fetchBookletVisits,
  fetchFriendBookletStamps,
  fetchGroupBooklets,
  fetchStampBooklets,
  fetchStampVisitsByBooklet,
  fetchThemeCatalog,
  fetchParkingDetail,
  fetchParkingSpots,
  fetchPublicParkingDetail,
  fetchFriendsOverview,
  fetchLatestVisitedStamp,
  fetchMapData,
  fetchPublicMapData,
  fetchPublicStampDetail,
  fetchPublicStampboxes,
  fetchStampDetail,
  fetchRouteToStampFromPosition,
  fetchTourById,
  HttpStatusError,
  fetchTourPath,
  fetchTours,
  fetchProfileOverview,
  fetchServerInfo,
  fetchUserProfileOverview,
  fetchStampboxes,
  updateTourByPOIList,
  updateTourName,
  type FriendsOverviewData,
  type LatestVisitedStamp,
  type MapData,
  type MyFriend,
  type ParkingDetailData,
  type ParkingSpot,
  type PointOfInterest,
  type ProfileOverviewData,
  type RouteToStampFromPositionData,
  type StampboxFetchMode,
  type StampDetailData,
  type GroupBooklet,
  type StampBooklet,
  type Stampbox,
  type Tour,
  type TourPathEntry,
  type TourUpdateResponse,
  type UserProfileOverviewData,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { isTourElevationIncomplete } from '@/lib/tour-elevation';

type AuthClaims = {
  sub?: string;
  name?: string;
  picture?: string;
};

const NOTICE_REFETCH_OPTIONS = {
  staleTime: 5 * 60 * 1000,
  refetchOnMount: true,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  refetchInterval: 5 * 60 * 1000,
} as const;
const MAP_AND_LIST_QUERY_GC_TIME = Platform.OS === 'web' ? 30 * 60 * 1000 : undefined;
const DETAIL_QUERY_GC_TIME = Platform.OS === 'web' ? 15 * 60 * 1000 : undefined;
const ROUTE_QUERY_GC_TIME = Platform.OS === 'web' ? 10 * 60 * 1000 : undefined;
export const REMOTE_VISIT_REFETCH_OPTIONS = {
  refetchOnReconnect: 'always',
  refetchOnWindowFocus: 'always',
} as const;

export function canonicalGroupUserIds(currentUserId?: string, groupUserIds?: readonly string[]) {
  return [
    ...new Set(
      [currentUserId, ...(groupUserIds ?? [])]
        .map((userId) => userId?.trim())
        .filter((userId): userId is string => Boolean(userId))
    ),
  ].sort((left, right) => left.localeCompare(right));
}

export function canonicalGroupSignature(currentUserId?: string, groupUserIds?: readonly string[]) {
  const userIds = canonicalGroupUserIds(currentUserId, groupUserIds);
  return userIds.length > 0 ? userIds.join(',') : 'none';
}

export type StampsOverviewData = {
  stamps: Stampbox[];
  lastVisited: LatestVisitedStamp | null;
};

export function getReusableQueryData<T>(
  queryClient: QueryClient,
  queryKeysByPriority: QueryKey[],
  maxAgeMs: number = CORE_QUERY_STALE_TIME
) {
  for (const queryKey of queryKeysByPriority) {
    const state = queryClient.getQueryState<T>(queryKey);
    if (!state) {
      continue;
    }

    if (state.isInvalidated || state.data === undefined) {
      return undefined;
    }

    const age = state.dataUpdatedAt > 0 ? Date.now() - state.dataUpdatedAt : Number.NaN;
    return age >= 0 && age < maxAgeMs ? state.data : undefined;
  }

  return undefined;
}

export type TourDetailData = {
  tour: Tour;
  path: TourPathEntry[];
};

export async function fetchStampsOverviewData(
  accessToken: string,
  userId?: string,
  stampboxFetchMode: StampboxFetchMode = 'validToday',
  groupUserIds?: string[],
  options?: { includeDetails?: boolean }
): Promise<StampsOverviewData> {
  const effectiveGroupUserIds = canonicalGroupUserIds(userId, groupUserIds);
  const [stamps, lastVisited] = await Promise.all([
    options?.includeDetails
      ? fetchStampboxes(accessToken, stampboxFetchMode, effectiveGroupUserIds, { includeDetails: true })
      : fetchStampboxes(accessToken, stampboxFetchMode, effectiveGroupUserIds),
    fetchLatestVisitedStamp(accessToken, userId),
  ]);

  return {
    stamps,
    lastVisited,
  };
}

// Imperative startup work and mounted screens must share the same queries.
export const CORE_QUERY_STALE_TIME = 15 * 60 * 1000;

export function fetchSharedStampsOverview(
  queryClient: QueryClient, token: string, userId?: string,
  groupUserIds?: readonly string[], refresh = false
) {
  const queryKey = queryKeys.stampsOverviewByFilter(userId, 'validToday', groupUserIds);
  return queryClient.fetchQuery({
    queryKey,
    staleTime: refresh || queryClient.getQueryState(queryKey)?.fetchStatus === 'fetching'
      ? 0 : CORE_QUERY_STALE_TIME,
    queryFn: () => fetchStampsOverviewData(token, userId, 'validToday', canonicalGroupUserIds(userId, groupUserIds)),
  });
}

export function fetchSharedFriendsOverview(
  queryClient: QueryClient, token: string, userId?: string, refresh = false
) {
  const queryKey = queryKeys.friendsOverview(userId);
  return queryClient.fetchQuery({
    queryKey,
    staleTime: refresh || queryClient.getQueryState(queryKey)?.fetchStatus === 'fetching'
      ? 0 : CORE_QUERY_STALE_TIME,
    queryFn: () => fetchFriendsOverview(token, userId, queryClient.getQueryData(queryKey) !== undefined),
  });
}

export function fetchSharedParkingSpots(
  queryClient: QueryClient,
  token: string,
  userId?: string,
  refresh = false
) {
  const queryKey = queryKeys.parkingSpots(userId);
  const state = queryClient.getQueryState<ParkingSpot[]>(queryKey);
  const age = state?.dataUpdatedAt ? Date.now() - state.dataUpdatedAt : Number.NaN;
  // Parking spots are near-static catalog data; avoid re-downloading on stamp visits or group switches.
  if (
    !refresh &&
    state?.data !== undefined &&
    state.fetchStatus !== 'fetching' &&
    age >= 0 &&
    age < CORE_QUERY_STALE_TIME
  ) {
    return Promise.resolve(state.data);
  }

  return queryClient.fetchQuery({
    queryKey,
    staleTime: refresh || state?.fetchStatus === 'fetching' ? 0 : CORE_QUERY_STALE_TIME,
    queryFn: () => fetchParkingSpots(token),
  });
}

type CatalogMutationState = {
  epoch: number;
  activeCount: number;
};

const catalogMutationStates = new WeakMap<QueryClient, Map<string, CatalogMutationState>>();

function getOrCreateCatalogMutationState(queryClient: QueryClient, userId?: string): CatalogMutationState {
  const userKey = userId ?? 'anonymous';
  let userStates = catalogMutationStates.get(queryClient);
  if (!userStates) {
    userStates = new Map();
    catalogMutationStates.set(queryClient, userStates);
  }
  let state = userStates.get(userKey);
  if (!state) {
    state = { epoch: 0, activeCount: 0 };
    userStates.set(userKey, state);
  }
  return state;
}

export function getCatalogMutationEpoch(queryClient: QueryClient, userId?: string) {
  return catalogMutationStates.get(queryClient)?.get(userId ?? 'anonymous')?.epoch ?? 0;
}

export function isCatalogMutationInProgress(queryClient: QueryClient, userId?: string) {
  return (catalogMutationStates.get(queryClient)?.get(userId ?? 'anonymous')?.activeCount ?? 0) > 0;
}

function beginCatalogMutation(queryClient: QueryClient, userId?: string) {
  const state = getOrCreateCatalogMutationState(queryClient, userId);
  state.activeCount += 1;
  state.epoch += 1;
}

function finishCatalogMutationClearing(queryClient: QueryClient, userId?: string) {
  const state = getOrCreateCatalogMutationState(queryClient, userId);
  state.epoch += 1;
  state.activeCount = Math.max(0, state.activeCount - 1);
}

export async function invalidateParkingCatalogQueries(
  queryClient: QueryClient,
  userId?: string,
  parkingId?: string
) {
  beginCatalogMutation(queryClient, userId);
  const userKey = userId ?? 'anonymous';
  const parkingKey = queryKeys.parkingSpots(userId);
  const consumerKeys: readonly (readonly unknown[])[] = [
    ['map-data', userKey],
    ['points-of-interest', userKey],
    ...(parkingId ? [queryKeys.parkingDetail(userId, parkingId)] : []),
  ];

  // Cancel matching consumer fetches (e.g. an initial map/POI fetch awaiting
  // fetchSharedParkingSpots) before evicting the shared parking query so no
  // active consumer stays stuck awaiting a cancelled promise.
  let consumerInvalidations: Promise<void>[] = [];
  try {
    await Promise.all([
      ...consumerKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
      queryClient.cancelQueries({ queryKey: parkingKey }),
    ]);
    queryClient.removeQueries({ queryKey: parkingKey });
    consumerInvalidations = consumerKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey })
    );
  } finally {
    finishCatalogMutationClearing(queryClient, userId);
  }
  await Promise.all(consumerInvalidations);
}

export async function invalidateStampCatalogQueries(
  queryClient: QueryClient,
  userId?: string,
  stampId?: string
) {
  beginCatalogMutation(queryClient, userId);
  const userKey = userId ?? 'anonymous';
  const inactiveStampKey = queryKeys.inactiveStampPois(userId);
  const sourceKeys: readonly (readonly unknown[])[] = [
    ['stamps-overview', userKey],
    ['stamps-overview-by-filter', userKey],
    queryKeys.adminStampsOverview(userId, 'validToday'),
    queryKeys.adminStampsOverview(userId, 'all'),
  ];
  const consumerKeys: readonly (readonly unknown[])[] = [
    ['map-data', userKey],
    ['points-of-interest', userKey],
    queryKeys.profileOverview(userId),
    ...(stampId ? [['stamp-detail', userKey, stampId]] : []),
  ];

  // Cancel active consumers and shared source fetches before invalidating so an
  // in-flight initial pre-save load cannot join or cache pre-save stamp data.
  let invalidations: Promise<void>[] = [];
  try {
    await Promise.all([
      ...consumerKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
      ...sourceKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
      queryClient.cancelQueries({ queryKey: inactiveStampKey }),
    ]);
    queryClient.removeQueries({ queryKey: inactiveStampKey });

    // Invalidate sources first so every shared cache is synchronously marked stale
    // before derived consumers (map, POI picker, profile) restart their fetches.
    const sourceInvalidations = sourceKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey })
    );
    const consumerInvalidations = consumerKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey })
    );
    invalidations = [...sourceInvalidations, ...consumerInvalidations];
  } finally {
    finishCatalogMutationClearing(queryClient, userId);
  }
  await Promise.all(invalidations);
}

export function fetchSharedInactiveStampPois(
  queryClient: QueryClient,
  token: string,
  userId?: string,
  refresh = false
) {
  const queryKey = queryKeys.inactiveStampPois(userId);
  const state = queryClient.getQueryState<Stampbox[]>(queryKey);
  const age = state?.dataUpdatedAt ? Date.now() - state.dataUpdatedAt : Number.NaN;
  if (
    !refresh &&
    state?.data !== undefined &&
    !state.isInvalidated &&
    state.fetchStatus !== 'fetching' &&
    age >= 0 &&
    age < CORE_QUERY_STALE_TIME
  ) {
    return Promise.resolve(state.data);
  }

  return queryClient.fetchQuery({
    queryKey,
    staleTime: refresh || state?.fetchStatus === 'fetching' ? 0 : CORE_QUERY_STALE_TIME,
    queryFn: () => fetchInactiveStampPointsOfInterest(token),
  });
}

export function fetchSharedGuestStampsOverview(
  queryClient: QueryClient,
  refresh = false
) {
  const queryKey = queryKeys.stampsOverviewByFilter(undefined, 'validToday');
  return queryClient.fetchQuery({
    queryKey,
    staleTime: refresh || queryClient.getQueryState(queryKey)?.fetchStatus === 'fetching'
      ? 0 : CORE_QUERY_STALE_TIME,
    queryFn: () => fetchGuestStampsOverviewData('validToday'),
  });
}

export async function fetchGuestStampsOverviewData(
  stampboxFetchMode: StampboxFetchMode = 'default'
): Promise<StampsOverviewData> {
  const stamps = await fetchPublicStampboxes(stampboxFetchMode);
  return {
    stamps,
    lastVisited: null,
  };
}

export const queryKeys = {
  stampsOverview: (userId?: string, groupUserIds?: readonly string[]) =>
    [
      'stamps-overview',
      userId ?? 'anonymous',
      canonicalGroupSignature(userId, groupUserIds),
    ] as const,
  stampsOverviewByFilter: (
    userId: string | undefined,
    filter: 'validToday' | 'all' | 'visited' | 'open' | 'relocated',
    groupUserIds?: readonly string[]
  ) =>
    [
      'stamps-overview-by-filter',
      userId ?? 'anonymous',
      filter,
      canonicalGroupSignature(userId, groupUserIds),
    ] as const,
  adminStampsOverview: (userId: string | undefined, filter: 'validToday' | 'all') =>
    ['admin-stamps-overview', userId ?? 'anonymous', filter] as const,
  mapData: (userId?: string, groupUserIds?: readonly string[]) =>
    ['map-data', userId ?? 'anonymous', canonicalGroupSignature(userId, groupUserIds)] as const,
  parkingSpots: (userId?: string) => ['parking-spots', userId ?? 'anonymous'] as const,
  inactiveStampPois: (userId?: string) => ['inactive-stamp-pois', userId ?? 'anonymous'] as const,
  toursOverview: (userId?: string, groupUserIds?: readonly string[]) =>
    [
      'tours-overview',
      userId ?? 'anonymous',
      canonicalGroupSignature(userId, groupUserIds),
    ] as const,
  tourDetail: (
    userId: string | undefined,
    tourId: string | undefined,
    groupUserIds?: readonly string[]
  ) =>
    [
      'tour-detail',
      userId ?? 'anonymous',
      tourId ?? 'unknown',
      canonicalGroupSignature(userId, groupUserIds),
    ] as const,
  pointsOfInterest: (userId?: string) => ['points-of-interest', userId ?? 'anonymous'] as const,
  friendsOverview: (userId?: string) => ['friends-overview', userId ?? 'anonymous'] as const,
  profileOverview: (userId?: string) => ['profile-overview', userId ?? 'anonymous'] as const,
  userProfileOverview: (userId: string | undefined, targetUserId: string | undefined) =>
    ['user-profile-overview', userId ?? 'anonymous', targetUserId ?? 'unknown'] as const,
  stampDetail: (
    userId: string | undefined,
    stampId: string | undefined,
    groupUserIds?: readonly string[]
  ) =>
    [
      'stamp-detail',
      userId ?? 'anonymous',
      stampId ?? 'unknown',
      canonicalGroupSignature(userId, groupUserIds),
    ] as const,
  stampBooklets: (userId?: string, ownerId?: string) =>
    ['stamp-booklets', userId ?? 'anonymous', ownerId ?? userId ?? 'anonymous'] as const,
  groupBooklets: (userId?: string) => ['stamp-booklets', userId ?? 'anonymous', 'hiking-group'] as const,
  bookletVisits: (userId?: string, bookletId?: string) =>
    ['booklet-visits', userId ?? 'anonymous', bookletId ?? 'unknown'] as const,
  friendBookletStamps: (userId?: string, friendId?: string, bookletId?: string) =>
    ['booklet-visits', userId ?? 'anonymous', bookletId ?? 'unknown', friendId ?? 'unknown'] as const,
  stampVisitsByBooklet: (userId?: string, stampId?: string) =>
    ['stamp-visits-by-booklet', userId ?? 'anonymous', stampId ?? 'unknown'] as const,
  parkingDetail: (userId: string | undefined, parkingId: string | undefined) =>
    ['parking-detail', userId ?? 'anonymous', parkingId ?? 'unknown'] as const,
  routeToStampFromPosition: (
    userId: string | undefined,
    stampId: string | undefined,
    latitude: number | undefined,
    longitude: number | undefined
  ) =>
    [
      'route-to-stamp-from-position',
      userId ?? 'anonymous',
      stampId ?? 'unknown',
      typeof latitude === 'number' ? latitude.toFixed(4) : 'unknown',
      typeof longitude === 'number' ? longitude.toFixed(4) : 'unknown',
    ] as const,
  routeToStampLastPosition: (userId: string | undefined) =>
    ['route-to-stamp-last-position', userId ?? 'anonymous'] as const,
};

function getCachedUserProfileSummary(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string | undefined,
  targetUserId: string
) {
  const friendsOverview = queryClient.getQueryData<FriendsOverviewData>(queryKeys.friendsOverview(userId));
  const acceptedFriend = friendsOverview?.friends.find((friend) => friend.id === targetUserId);
  if (acceptedFriend) {
    return {
      userId: targetUserId,
      name: acceptedFriend.name,
      picture: acceptedFriend.picture,
      relationship: 'friend' as const,
      visitedCount: acceptedFriend.visitedCount,
      completionPercent: acceptedFriend.completionPercent,
    };
  }

  const incomingRequest = friendsOverview?.incomingRequests.find((request) => request.userId === targetUserId);
  if (incomingRequest) {
    return {
      userId: targetUserId,
      name: incomingRequest.name,
      picture: incomingRequest.picture,
      relationship: 'incoming_request' as const,
      visitedCount: 0,
      completionPercent: 0,
    };
  }

  const outgoingRequest = friendsOverview?.outgoingRequests.find((request) => request.userId === targetUserId);
  if (outgoingRequest) {
    return {
      userId: targetUserId,
      name: outgoingRequest.name,
      picture: outgoingRequest.picture,
      relationship: 'outgoing_request' as const,
      visitedCount: 0,
      completionPercent: 0,
    };
  }

  const profileOverview = queryClient.getQueryData<ProfileOverviewData>(queryKeys.profileOverview(userId));
  const friendFromProfile = profileOverview?.friends.find((friend) => friend.id === targetUserId);
  if (friendFromProfile) {
    return {
      userId: targetUserId,
      name: friendFromProfile.name,
      picture: friendFromProfile.picture,
      relationship: 'friend' as const,
      visitedCount: friendFromProfile.visitedCount,
      completionPercent: friendFromProfile.completionPercent,
    };
  }

  return undefined;
}

function getCachedStamp(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string | undefined,
  stampId: string,
  groupUserIds?: readonly string[]
) {
  const stampsOverview = queryClient.getQueryData<StampsOverviewData>(
    queryKeys.stampsOverviewByFilter(userId, 'validToday', groupUserIds)
  ) ?? queryClient.getQueryData<StampsOverviewData>(queryKeys.stampsOverview(userId, groupUserIds));
  const fromOverview = stampsOverview?.stamps.find((stamp) => stamp.ID === stampId);
  if (fromOverview) {
    return fromOverview;
  }

  const mapData = queryClient.getQueryData<MapData>(queryKeys.mapData(userId, groupUserIds));
  const fromMap = mapData?.stamps.find((stamp) => stamp.ID === stampId);
  if (fromMap) {
    return fromMap;
  }

  const isSelfOnly =
    canonicalGroupSignature(userId, groupUserIds) === canonicalGroupSignature(userId);
  if (isSelfOnly) {
    const profileOverview = queryClient.getQueryData<ProfileOverviewData>(
      queryKeys.profileOverview(userId)
    );
    const fromProfile = profileOverview?.stamps.find((stamp) => stamp.ID === stampId);
    if (fromProfile) {
      return fromProfile;
    }
  }

  return undefined;
}

function getCachedParking(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string | undefined,
  parkingId: string
) {
  const mapData = queryClient.getQueryData<MapData>(queryKeys.mapData(userId));
  const fromMap = mapData?.parkingSpots.find((parking) => parking.ID === parkingId);
  if (fromMap) {
    return fromMap;
  }

  const parkingSpots = queryClient.getQueryData<ParkingSpot[]>(queryKeys.parkingSpots(userId));
  return parkingSpots?.find((parking) => parking.ID === parkingId);
}

function getCachedMapData(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string | undefined,
  groupUserIds?: readonly string[]
) {
  const existingMapData = queryClient.getQueryData<MapData>(
    queryKeys.mapData(userId, groupUserIds)
  );
  if (existingMapData) {
    return existingMapData;
  }

  const stampsOverview =
    queryClient.getQueryData<StampsOverviewData>(
      queryKeys.stampsOverviewByFilter(userId, 'validToday', groupUserIds)
    ) ??
    queryClient.getQueryData<StampsOverviewData>(
      queryKeys.stampsOverview(userId, groupUserIds)
    );
  if (!stampsOverview) {
    return undefined;
  }

  const cachedParkingSpots =
    queryClient.getQueryData<ParkingSpot[]>(queryKeys.parkingSpots(userId)) ?? [];

  return {
    stamps: stampsOverview.stamps.map((stamp) => ({
      ...stamp,
      visitedAt: stampsOverview.lastVisited?.stampId === stamp.ID ? stampsOverview.lastVisited.visitedAt : undefined,
      kind: stamp.hasVisited ? ('visited-stamp' as const) : ('open-stamp' as const),
    })),
    parkingSpots: cachedParkingSpots.map((parkingSpot) => ({
      ...parkingSpot,
      kind: 'parking' as const,
    })),
  } satisfies MapData;
}

function getCachedSelfProfileOverview(
  queryClient: ReturnType<typeof useQueryClient>,
  claims: AuthClaims | null,
  currentUserProfile?: {
    id: string;
    name: string;
    picture?: string;
  } | null
) {
  const matchingCurrentUserProfile =
    claims?.sub && currentUserProfile?.id === claims.sub ? currentUserProfile : null;
  const existingProfileOverview = queryClient.getQueryData<ProfileOverviewData>(
    queryKeys.profileOverview(claims?.sub)
  );
  if (existingProfileOverview) {
    return existingProfileOverview;
  }

  const stampsOverview = queryClient.getQueryData<StampsOverviewData>(
    queryKeys.stampsOverviewByFilter(claims?.sub, 'validToday')
  ) ?? queryClient.getQueryData<StampsOverviewData>(queryKeys.stampsOverview(claims?.sub));
  const friendsOverview = queryClient.getQueryData<FriendsOverviewData>(
    queryKeys.friendsOverview(claims?.sub)
  );

  if (!claims?.sub && !stampsOverview && !friendsOverview) {
    return undefined;
  }

  const stamps = stampsOverview?.stamps ?? [];
  const { visitedCount, totalCount, openCount, completionPercent } = stampProgress(stamps);

  return {
    name: matchingCurrentUserProfile?.name || claims?.name || claims?.sub || 'Profil',
    picture: matchingCurrentUserProfile?.picture || claims?.picture,
    visitedCount,
    totalCount,
    openCount,
    completionPercent,
    friendCount: friendsOverview?.friendCount ?? 0,
    collectorSinceYear: null,
    latestVisits: [],
    stampings: [],
    featuredFriend: null,
    friends: friendsOverview?.friends ?? [],
    stamps,
    achievements: [],
  } satisfies ProfileOverviewData;
}

export function useAuthorizedRequest() {
  const { getValidAccessToken, logout } = useAuth();

  return async function authorizedRequest<T>(request: (token: string) => Promise<T>) {
    const accessToken = await getValidAccessToken();
    if (!accessToken) {
      throw new Error('No access token available.');
    }

    try {
      return await request(accessToken);
    } catch (error) {
      if (error instanceof Error && error.name === 'UnauthorizedError') {
        await logout();
      }

      throw error;
    }
  };
}

export function usePendingNoticeBadge(active: boolean) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated, isOffline } = useAuth();
  const { isOnline } = useConnectivity();
  const authorizedRequest = useAuthorizedRequest();
  const enabled = active && isAuthenticated && !isOffline && isOnline && Boolean(accessToken && claims?.sub);
  const count = useQuery({
    queryKey: ['pendingNoticeCount', claims?.sub],
    queryFn: () => authorizedRequest(fetchPendingNoticeCount),
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: true,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
  if (!enabled || !count.isSuccess || count.data <= 0) return undefined;
  return count.data === 1 ? '1 offene Meldung' : `${count.data} offene Meldungen`;
}

export function useServerInfoQuery(enabled: boolean) {
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();

  return useQuery({
    queryKey: ['serverInfo'],
    enabled: enabled && Boolean(accessToken && isAuthenticated),
    queryFn: () => authorizedRequest(fetchServerInfo),
    staleTime: 0,
    retry: false,
  });
}

export function useStampsOverviewQuery() {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();

  const queryKey = queryKeys.stampsOverview(claims?.sub);
  const query = useQuery<StampsOverviewData>({
    ...NOTICE_REFETCH_OPTIONS,
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey,
    enabled: Boolean(accessToken && isAuthenticated && claims?.sub),
    queryFn: () => authorizedRequest((token) => fetchStampsOverviewData(token, claims?.sub)),
  });
  const data = useOfflineVisitData(query.data, 'stamps', { queryKey, userId: claims?.sub });
  return { ...query, data };
}

export function useAdminStampsOverviewQuery(filter: 'validToday' | 'all') {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();

  return useQuery<StampsOverviewData>({
    queryKey: queryKeys.adminStampsOverview(claims?.sub, filter),
    enabled: Boolean(accessToken && isAuthenticated && claims?.sub),
    queryFn: () =>
      authorizedRequest((token) =>
        fetchStampsOverviewData(token, claims?.sub, filter, undefined, { includeDetails: true })
      ),
  });
}

export function useFilteredStampsOverviewQuery(
  filter: 'validToday' | 'all' | 'visited' | 'open' | 'relocated',
  options?: {
    enabled?: boolean;
    groupUserIds?: string[];
  }
) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const stampboxFetchMode: StampboxFetchMode = filter;
  const groupUserIds = canonicalGroupUserIds(claims?.sub, options?.groupUserIds);

  const queryKey = queryKeys.stampsOverviewByFilter(claims?.sub, filter, groupUserIds);
  const query = useQuery<StampsOverviewData>({
    ...NOTICE_REFETCH_OPTIONS,
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey,
    enabled: (options?.enabled ?? true) && Boolean(accessToken && isAuthenticated && claims?.sub),
    gcTime: MAP_AND_LIST_QUERY_GC_TIME,
    placeholderData: () => filter === 'validToday'
      ? queryClient.getQueryData<StampsOverviewData>(queryKeys.stampsOverview(claims?.sub, groupUserIds))
      : undefined,
    queryFn: () =>
      authorizedRequest((token) =>
        fetchStampsOverviewData(token, claims?.sub, stampboxFetchMode, groupUserIds)
      ),
  });
  const data = useOfflineVisitData(query.data, 'stamps', { queryKey, userId: claims?.sub, filter });
  return { ...query, data };
}

export function useGuestFilteredStampsOverviewQuery(
  filter: 'validToday' | 'all' | 'visited' | 'open' | 'relocated',
  options?: {
    enabled?: boolean;
  }
) {
  const { isLoading } = useAuth();
  const stampboxFetchMode: StampboxFetchMode = filter;

  return useQuery<StampsOverviewData>({
    ...NOTICE_REFETCH_OPTIONS,
    queryKey: queryKeys.stampsOverviewByFilter(undefined, filter),
    enabled: (options?.enabled ?? true) && !isLoading,
    gcTime: MAP_AND_LIST_QUERY_GC_TIME,
    queryFn: () => fetchGuestStampsOverviewData(stampboxFetchMode),
  });
}

export function useMapDataQuery(options?: {
  enabled?: boolean;
  groupUserIds?: string[];
}) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const groupUserIds = canonicalGroupUserIds(claims?.sub, options?.groupUserIds);

  const queryKey = queryKeys.mapData(claims?.sub, groupUserIds);
  const query = useQuery<MapData>({
    ...NOTICE_REFETCH_OPTIONS,
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey,
    enabled: (options?.enabled ?? true) && Boolean(accessToken && isAuthenticated && claims?.sub),
    gcTime: MAP_AND_LIST_QUERY_GC_TIME,
    placeholderData: () => getCachedMapData(queryClient, claims?.sub, groupUserIds),
    queryFn: () => authorizedRequest(async (token) => {
      const refreshStamps = Boolean(
        queryClient.getQueryData(queryKeys.mapData(claims?.sub, groupUserIds))
      );
      const [overview, parkingSpots] = await Promise.all([
        fetchSharedStampsOverview(queryClient, token, claims?.sub, groupUserIds, refreshStamps),
        fetchSharedParkingSpots(queryClient, token, claims?.sub, false),
      ]);
      return fetchMapData(
        token,
        claims?.sub,
        overview.stamps,
        overview.lastVisited,
        'validToday',
        groupUserIds,
        parkingSpots
      );
    }),
  });
  const data = useOfflineVisitData(query.data, 'map', { queryKey, userId: claims?.sub });
  return { ...query, data };
}

export function useGuestMapDataQuery(options?: {
  enabled?: boolean;
}) {
  const { isLoading } = useAuth();
  const queryClient = useQueryClient();

  return useQuery<MapData>({
    ...NOTICE_REFETCH_OPTIONS,
    queryKey: queryKeys.mapData(undefined),
    enabled: (options?.enabled ?? true) && !isLoading,
    gcTime: MAP_AND_LIST_QUERY_GC_TIME,
    placeholderData: () => getCachedMapData(queryClient, undefined),
    queryFn: () => {
      const stamps = fetchSharedGuestStampsOverview(
        queryClient,
        Boolean(queryClient.getQueryData(queryKeys.mapData(undefined)))
      ).then((overview) => overview.stamps);
      return fetchPublicMapData(stamps, 'validToday');
    },
  });
}

export function useFriendsOverviewQuery() {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.friendsOverview(claims?.sub);

  return useQuery<FriendsOverviewData>({
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey,
    enabled: Boolean(accessToken && isAuthenticated && claims?.sub),
    queryFn: () => authorizedRequest((token) => fetchFriendsOverview(token, claims?.sub, queryClient.getQueryData(queryKey) !== undefined)),
  });
}

export function useProfileOverviewQuery() {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, currentUserProfile, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const matchingCurrentUserProfile =
    claims?.sub && currentUserProfile?.id === claims.sub ? currentUserProfile : null;

  const query = useQuery<ProfileOverviewData>({
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey: queryKeys.profileOverview(claims?.sub),
    enabled: Boolean(accessToken && isAuthenticated && claims?.sub),
    placeholderData: () =>
      getCachedSelfProfileOverview(queryClient, claims, matchingCurrentUserProfile),
    queryFn: () =>
      authorizedRequest(async (token) => {
        const refresh = Boolean(queryClient.getQueryData(queryKeys.profileOverview(claims?.sub)));
        const [cachedStampsOverview, friendsOverview] = await Promise.all([
          fetchSharedStampsOverview(queryClient, token, claims?.sub, undefined, refresh),
          fetchSharedFriendsOverview(queryClient, token, claims?.sub, refresh),
        ]);
        const prefetchedCurrentUser = matchingCurrentUserProfile
          ? {
              id: matchingCurrentUserProfile.id,
              name: matchingCurrentUserProfile.name,
              picture: matchingCurrentUserProfile.picture,
            }
          : claims?.sub
            ? {
                id: claims.sub,
                name: claims.name,
                picture: claims.picture,
              }
            : null;

        // Refresh visit flags with history; a cached list may predate a visit or removal.
        return fetchProfileOverview(
          token,
          claims?.sub,
          prefetchedCurrentUser,
          cachedStampsOverview.stamps,
          friendsOverview
        );
      }),
  });
  const data = useOfflineVisitData(query.data, 'profile', { userId: claims?.sub });
  return { ...query, data };
}

// A request that fails without an answer must not hide what is saved on the device.
// An answer such as "not found" still counts. Web keeps the error: without the native outbox
// a note written on an incomplete page would overwrite the one on the server.
function useCachedDetailOnFailure<T>(query: { data: T | undefined; error: Error | null }, getCached: () => T | undefined, key: string) {
  const status = (query.error as Partial<HttpStatusError> | null)?.status;
  const unanswered = Platform.OS !== 'web' && query.data === undefined && Boolean(query.error)
    && !(status !== undefined && status < 500);
  // Screens reset drafts when the data changes, so keep one object per place.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (unanswered ? getCached() : undefined), [unanswered, key]);
}

export function useStampDetailQuery(
  stampId?: string,
  options?: {
    groupUserIds?: string[];
  }
) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const groupUserIds = canonicalGroupUserIds(claims?.sub, options?.groupUserIds);

  const queryKey = queryKeys.stampDetail(claims?.sub, stampId, groupUserIds);
  const getCachedDetail = () => {
    const stamp = stampId ? getCachedStamp(queryClient, claims?.sub, stampId, groupUserIds) : undefined;
    if (!stamp) return undefined;
    return {
      stamp,
      ...nearbyFromCatalog(stamp, getCachedMapData(queryClient, claims?.sub, groupUserIds)
        ?? getCachedMapData(queryClient, claims?.sub)),
      friendVisits: [],
      myVisits: visitsFromProfile(stamp.ID, claims?.sub,
        queryClient.getQueryData<ProfileOverviewData>(queryKeys.profileOverview(claims?.sub))),
      myNote: null,
    } satisfies StampDetailData;
  };
  const query = useQuery<StampDetailData>({
    ...NOTICE_REFETCH_OPTIONS,
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey,
    enabled: Boolean(stampId && (isAuthenticated ? accessToken && claims?.sub : true)),
    gcTime: DETAIL_QUERY_GC_TIME,
    placeholderData: getCachedDetail,
    queryFn: () =>
      isAuthenticated
        ? authorizedRequest((token) => {
            const detailQueryKey = queryKeys.stampDetail(claims?.sub, stampId, groupUserIds);
            const isRefresh = queryClient.getQueryData(detailQueryKey) !== undefined;
            const cachedFriendsOverview = isRefresh
              ? undefined
              : getReusableQueryData<FriendsOverviewData>(queryClient, [
                  queryKeys.friendsOverview(claims?.sub),
                ]);
            const prefetchedFriends: MyFriend[] | undefined =
              cachedFriendsOverview && cachedFriendsOverview.currentUserId === claims?.sub
                ? cachedFriendsOverview.friends.map((friend) => ({
                    ID: friend.id,
                    name: friend.name,
                    picture: friend.picture,
                    FriendshipID: friend.friendshipId,
                    status: 'accepted' as const,
                    isAllowedToStampForMe: friend.isAllowedToStampForMe,
                    isAllowedToStampForFriend: friend.isAllowedToStampForFriend,
                  }))
                : undefined;
            return fetchStampDetail(token, stampId!, claims?.sub, groupUserIds, prefetchedFriends);
          })
        : fetchPublicStampDetail(stampId!),
  });
  const cached = useCachedDetailOnFailure(query, getCachedDetail, hashKey(queryKey));
  const data = useOfflineVisitData(query.data ?? cached, 'detail', { userId: isAuthenticated ? claims?.sub : undefined });
  return { ...query, data, isPlaceholderData: query.isPlaceholderData || Boolean(cached) };
}

export function useParkingDetailQuery(parkingId?: string) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();

  const queryKey = queryKeys.parkingDetail(claims?.sub, parkingId);
  const getCachedDetail = (): ParkingDetailData | undefined => {
    const parking = parkingId ? getCachedParking(queryClient, claims?.sub, parkingId) : undefined;
    return parking
      ? { parking, ...nearbyFromCatalog(parking, getCachedMapData(queryClient, claims?.sub)) } satisfies ParkingDetailData
      : undefined;
  };
  const query = useQuery<ParkingDetailData>({
    queryKey,
    enabled: Boolean(parkingId && (isAuthenticated ? accessToken && claims?.sub : true)),
    gcTime: DETAIL_QUERY_GC_TIME,
    placeholderData: getCachedDetail,
    queryFn: () =>
      isAuthenticated
        ? authorizedRequest((token) => fetchParkingDetail(token, parkingId!))
        : fetchPublicParkingDetail(parkingId!),
  });
  const cached = useCachedDetailOnFailure(query, getCachedDetail, hashKey(queryKey));
  return { ...query, data: query.data ?? cached, isPlaceholderData: query.isPlaceholderData || Boolean(cached) };
}

export function useRouteToStampFromPositionQuery(
  stampId?: string,
  latitude?: number,
  longitude?: number
) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();

  return useQuery<RouteToStampFromPositionData>({
    queryKey: queryKeys.routeToStampFromPosition(claims?.sub, stampId, latitude, longitude),
    gcTime: ROUTE_QUERY_GC_TIME,
    enabled:
      Boolean(accessToken && isAuthenticated && claims?.sub && stampId) &&
      typeof latitude === 'number' &&
      Number.isFinite(latitude) &&
      typeof longitude === 'number' &&
      Number.isFinite(longitude),
    placeholderData: keepPreviousData,
    queryFn: () =>
      authorizedRequest((token) =>
        fetchRouteToStampFromPosition(token, {
          stampId: stampId!,
          latitude: latitude!,
          longitude: longitude!,
        })
      ),
  });
}

export function useUserProfileOverviewQuery(targetUserId?: string) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();

  const query = useQuery<UserProfileOverviewData>({
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey: queryKeys.userProfileOverview(claims?.sub, targetUserId),
    enabled: Boolean(accessToken && isAuthenticated && claims?.sub && targetUserId),
    placeholderData: () => {
      if (!targetUserId) {
        return undefined;
      }

      const cachedSummary = getCachedUserProfileSummary(queryClient, claims?.sub, targetUserId);
      if (!cachedSummary) {
        return undefined;
      }

      return {
        userId: cachedSummary.userId,
        name: cachedSummary.name,
        picture: cachedSummary.picture,
        relationship: cachedSummary.relationship,
        friendshipId: null,
        pendingRequestId: null,
        isAllowedToStampForMe: false,
        visitedCount: cachedSummary.visitedCount,
        completionPercent: cachedSummary.completionPercent,
        sharedVisitedCount: 0,
        collectorSinceYear: null,
        latestVisits: [],
        stampings: [],
        friends: [],
        achievements: [],
        stampBuckets: {
          shared: 0,
          friendOnly: 0,
          meOnly: 0,
          neither: 0,
        },
        stampComparisons: [],
      } satisfies UserProfileOverviewData;
    },
    queryFn: () =>
      authorizedRequest((token) => {
        const profileQueryKey = queryKeys.userProfileOverview(claims?.sub, targetUserId);
        const isRefresh = queryClient.getQueryData(profileQueryKey) !== undefined;
        const prefetchedStamps = isRefresh
          ? undefined
          : getReusableQueryData<StampsOverviewData>(queryClient, [
              queryKeys.stampsOverviewByFilter(claims?.sub, 'validToday'),
              queryKeys.stampsOverview(claims?.sub),
            ])?.stamps;
        const prefetchedFriends = isRefresh
          ? undefined
          : getReusableQueryData<FriendsOverviewData>(queryClient, [
              queryKeys.friendsOverview(claims?.sub),
            ]);
        return fetchUserProfileOverview(
          token,
          targetUserId!,
          claims?.sub,
          prefetchedStamps,
          prefetchedFriends
        );
      }),
  });
  const data = useOfflineVisitData(query.data, 'user-profile', { userId: claims?.sub });
  return { ...query, data };
}

export function useToursOverviewQuery(options?: {
  groupUserIds?: string[];
}) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const groupUserIds = canonicalGroupUserIds(claims?.sub, options?.groupUserIds);

  return useQuery<Tour[]>({
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    placeholderData: keepPreviousData,
    queryKey: queryKeys.toursOverview(claims?.sub, groupUserIds),
    enabled: Boolean(accessToken && isAuthenticated && claims?.sub),
    queryFn: () =>
      authorizedRequest((token) =>
        fetchTours(token, groupUserIds)
      ),
  });
}

// Older backends do not report incomplete elevation, but the path shows it. Applied on read,
// because the offline sync and persisted caches fill the same entries.
function withElevationState(data: TourDetailData): TourDetailData {
  const { tour, path } = data;
  if (tour.elevationIncomplete !== undefined || !path.length) return data;
  return { tour: { ...tour, elevationIncomplete: isTourElevationIncomplete(tour, path) }, path };
}

export function useTourDetailQuery(
  tourId?: string,
  options?: {
    groupUserIds?: string[];
  }
) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const groupUserIds = canonicalGroupUserIds(claims?.sub, options?.groupUserIds);

  return useQuery<TourDetailData>({
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey: queryKeys.tourDetail(claims?.sub, tourId, groupUserIds),
    select: withElevationState,
    enabled: Boolean(accessToken && isAuthenticated && claims?.sub && tourId),
    placeholderData: () => {
      if (!tourId) {
        return undefined;
      }

      const cachedTours =
        queryClient.getQueryData<Tour[]>(
          queryKeys.toursOverview(claims?.sub, groupUserIds)
        ) ?? [];
      const cachedTour = cachedTours.find((tour) => tour.ID === tourId);
      if (!cachedTour) {
        return undefined;
      }

      return {
        tour: cachedTour,
        path: [],
      } satisfies TourDetailData;
    },
    queryFn: () =>
      authorizedRequest(async (token) => {
        const tourDetailKey = queryKeys.tourDetail(claims?.sub, tourId, groupUserIds);
        const isRefresh = queryClient.getQueryData(tourDetailKey) !== undefined;
        const cachedTours = isRefresh
          ? undefined
          : getReusableQueryData<Tour[]>(queryClient, [
              queryKeys.toursOverview(claims?.sub, groupUserIds),
            ]);
        const cachedTour = cachedTours?.find((tour) => tour.ID === tourId);
        const [tour, path] = await Promise.all([
          cachedTour ? Promise.resolve(cachedTour) : fetchTourById(token, tourId!, groupUserIds),
          fetchTourPath(token, tourId!),
        ]);

        return { tour, path } satisfies TourDetailData;
      }),
  });
}

export function usePointsOfInterestQuery() {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();

  const { isLoading } = useAuth();
  // Guests planning their first round in the onboarding use the public catalogue.
  const guest = !isAuthenticated && !isLoading;
  return useQuery<PointOfInterest[]>({
    queryKey: guest ? ['points-of-interest-guest'] : queryKeys.pointsOfInterest(claims?.sub),
    enabled: guest || Boolean(accessToken && isAuthenticated && claims?.sub),
    queryFn: guest
      ? async () => {
          const { stamps, parkingSpots } = await fetchPublicMapData(undefined, 'validToday');
          return buildPointsOfInterestFromCatalog(stamps, parkingSpots);
        }
      : () =>
      authorizedRequest(async (token) => {
        const [overview, inactiveStamps, parkingSpots] = await Promise.all([
          fetchSharedStampsOverview(queryClient, token, claims?.sub),
          fetchSharedInactiveStampPois(queryClient, token, claims?.sub),
          fetchSharedParkingSpots(queryClient, token, claims?.sub),
        ]);
        return buildPointsOfInterestFromCatalog(overview.stamps, parkingSpots, inactiveStamps);
      }),
  });
}

const CREATE_TOUR_TIMEOUT_MS = 15_000;
const CREATE_TOUR_CONNECTION_MESSAGE =
  'Die Verbindung ist unterbrochen oder zu langsam. Bitte versuche es gleich noch einmal.';

export function useCreateTourMutation(options?: { groupUserIds?: string[] }) {
  const claims = useIdTokenClaims<AuthClaims>();
  const queryClient = useQueryClient();
  const authorizedRequest = useAuthorizedRequest();
  // Kept after a failure, so that trying again cannot create the same tour twice.
  const unconfirmed = useRef<{ key: string; ID: string } | null>(null);

  return useMutation<
    Tour,
    Error,
    {
      name: string;
      idListTravelTimes?: string;
    }
  >({
    // Otherwise React Query pauses the mutation while offline and keeps it pending without a limit.
    networkMode: 'always',
    mutationFn: async (variables) => {
      const payload = {
        name: variables.name,
        idListTravelTimes: variables.idListTravelTimes ?? '',
        groupFilterStampings: claims?.sub ?? undefined,
      };
      const key = JSON.stringify([claims?.sub, payload]);
      if (unconfirmed.current?.key !== key) unconfirmed.current = { key, ID: randomUUID() };
      const attempt = unconfirmed.current;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      // Covers waiting for the access token too, which cannot be aborted.
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(CREATE_TOUR_CONNECTION_MESSAGE));
        }, CREATE_TOUR_TIMEOUT_MS);
      });
      try {
        const tour = await Promise.race([
          authorizedRequest((token) => createTourOnce(token, claims?.sub, payload, attempt, controller.signal)),
          deadline,
        ]);
        if (unconfirmed.current === attempt) unconfirmed.current = null;
        return tour;
      } catch (error) {
        if (error instanceof HttpStatusError || (error instanceof Error && error.name === 'UnauthorizedError')) throw error;
        throw new Error(CREATE_TOUR_CONNECTION_MESSAGE);
      } finally {
        clearTimeout(timer);
      }
    },
    onSuccess: (tour) => {
      if (!tour.idListTravelTimes) {
        // Nothing left to load without a route, so the new tour opens even if the network drops again.
        queryClient.setQueryData<TourDetailData>(
          queryKeys.tourDetail(claims?.sub, tour.ID, canonicalGroupUserIds(claims?.sub, options?.groupUserIds)),
          { tour, path: [] }
        );
      }
      // Not awaited: a slow list must not keep the new tour from opening.
      void queryClient.invalidateQueries({
        queryKey: ['tours-overview', claims?.sub ?? 'anonymous'],
      });
    },
  });
}

export function useUpdateTourByPOIListMutation(tourId?: string) {
  const claims = useIdTokenClaims<AuthClaims>();
  const queryClient = useQueryClient();
  const authorizedRequest = useAuthorizedRequest();

  return useMutation<
    TourUpdateResponse,
    Error,
    {
      poiIds: string[];
    }
  >({
    mutationFn: (variables) => {
      if (!tourId) {
        throw new Error('Tour ID is required');
      }

      return authorizedRequest((token) =>
        updateTourByPOIList(token, {
          TourID: tourId,
          POIList: variables.poiIds.join(';'),
        })
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['tours-overview', claims?.sub ?? 'anonymous'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['tour-detail', claims?.sub ?? 'anonymous', tourId ?? 'unknown'],
        }),
      ]);
    },
  });
}

export function useDeleteTourMutation(tourId?: string) {
  const claims = useIdTokenClaims<AuthClaims>();
  const queryClient = useQueryClient();
  const authorizedRequest = useAuthorizedRequest();

  return useMutation<null, Error, void>({
    mutationFn: () => {
      if (!tourId) {
        throw new Error('Tour ID is required');
      }

      return authorizedRequest((token) => deleteTour(token, tourId));
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['tours-overview', claims?.sub ?? 'anonymous'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['tour-detail', claims?.sub ?? 'anonymous', tourId ?? 'unknown'],
        }),
      ]);
    },
  });
}

export function useUpdateTourNameMutation(tourId?: string) {
  const claims = useIdTokenClaims<AuthClaims>();
  const queryClient = useQueryClient();
  const authorizedRequest = useAuthorizedRequest();

  return useMutation<null, Error, { name: string }>({
    mutationFn: (variables) => {
      if (!tourId) {
        throw new Error('Tour ID is required');
      }

      return authorizedRequest((token) =>
        updateTourName(token, {
          tourId,
          name: variables.name,
        })
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['tours-overview', claims?.sub ?? 'anonymous'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['tour-detail', claims?.sub ?? 'anonymous', tourId ?? 'unknown'],
        }),
      ]);
    },
  });
}




export function useThemeCatalogQuery() {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  return useQuery({
    ...REMOTE_VISIT_REFETCH_OPTIONS,
    queryKey: ['themeCatalog', claims?.sub],
    enabled: Boolean(accessToken && isAuthenticated),
    queryFn: () => authorizedRequest(fetchThemeCatalog),
  });
}

const BOOKLET_REFETCH_OPTIONS = { ...REMOTE_VISIT_REFETCH_OPTIONS, staleTime: 5 * 60 * 1000 } as const;

/** Own booklets, or those of a friend when an ID is given. */
export function useStampBookletsQuery(friendId?: string, enabled = true) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  return useQuery<StampBooklet[]>({
    ...BOOKLET_REFETCH_OPTIONS,
    queryKey: queryKeys.stampBooklets(claims?.sub, friendId),
    enabled: enabled && Boolean(accessToken && isAuthenticated && claims?.sub),
    queryFn: () => authorizedRequest((token) => fetchStampBooklets(token, friendId)),
  });
}

/** Further booklets, own and of friends, that can join the hiking group. */
export function useGroupBookletsQuery(enabled: boolean) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  return useQuery<GroupBooklet[]>({
    ...BOOKLET_REFETCH_OPTIONS,
    queryKey: queryKeys.groupBooklets(claims?.sub),
    enabled: enabled && Boolean(accessToken && isAuthenticated && claims?.sub),
    queryFn: () => authorizedRequest(fetchGroupBooklets),
  });
}

export function useBookletVisitsQuery(bookletId?: string) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  return useQuery({
    ...BOOKLET_REFETCH_OPTIONS,
    queryKey: queryKeys.bookletVisits(claims?.sub, bookletId),
    enabled: Boolean(bookletId && accessToken && isAuthenticated && claims?.sub),
    queryFn: () => authorizedRequest((token) => fetchBookletVisits(token, bookletId!)),
  });
}

/** IDs of the stamps in a friend's booklet. */
export function useFriendBookletStampsQuery(friendId?: string, bookletId?: string) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  return useQuery<string[]>({
    ...BOOKLET_REFETCH_OPTIONS,
    queryKey: queryKeys.friendBookletStamps(claims?.sub, friendId, bookletId),
    enabled: Boolean(friendId && bookletId && accessToken && isAuthenticated && claims?.sub),
    queryFn: () => authorizedRequest((token) => fetchFriendBookletStamps(token, friendId!, bookletId!)),
  });
}

/** Latest visit to a stamp per booklet ID. Only needed by people with several booklets. */
export function useStampVisitsByBookletQuery(stampId?: string, enabled = true) {
  const claims = useIdTokenClaims<AuthClaims>();
  const { accessToken, isAuthenticated } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  return useQuery({
    ...BOOKLET_REFETCH_OPTIONS,
    queryKey: queryKeys.stampVisitsByBooklet(claims?.sub, stampId),
    enabled: enabled && Boolean(stampId && accessToken && isAuthenticated && claims?.sub),
    queryFn: () => authorizedRequest((token) => fetchStampVisitsByBooklet(token, stampId!, claims!.sub!)),
  });
}

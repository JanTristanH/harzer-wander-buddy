import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { isSpecialStamp } from '@/lib/stamp-catalog';
import type { MapData, Stampbox, StampDetailData } from '@/lib/api';

/** Maximum number of own visits the stamp detail loads and shows. */
export const MAX_DETAIL_VISITS = 200;

/** Skeleton rows to reserve for the visit list: one per visit, capped like the detail data. */
export function getVisitSkeletonCount(myVisitCount?: number) {
  return Math.min(MAX_DETAIL_VISITS, Math.max(1, myVisitCount ?? 1));
}

// Every cache holding a stamp list for the current user, across all filters and groups.
const STAMP_LIST_QUERY_PREFIXES = [
  'map-data',
  'stamps-overview',
  'stamps-overview-by-filter',
  'profile-overview',
] as const;

type StampListData = { stamps: Stampbox[] };

function hasStampList(data: unknown): data is StampListData {
  return Array.isArray((data as Partial<StampListData> | undefined)?.stamps);
}

function stampListFilters(userId: string | undefined) {
  return STAMP_LIST_QUERY_PREFIXES.map((prefix) => ({ queryKey: [prefix, userId ?? 'anonymous'] }));
}

/** Stop in-flight stamp list fetches so they cannot overwrite an optimistic visit change. */
export async function cancelStampListQueries(queryClient: QueryClient, userId: string | undefined) {
  await Promise.all(stampListFilters(userId).map((filters) => queryClient.cancelQueries(filters)));
}

/**
 * Next own visit count, or undefined to leave the entry alone.
 * An unknown count stays unknown, except a first visit of an unvisited stamp.
 */
function nextVisitCount(stamp: Stampbox, delta: number) {
  if (typeof stamp.myVisitCount === 'number') {
    return Math.max(0, stamp.myVisitCount + delta);
  }

  return !stamp.hasVisited && delta > 0 ? delta : undefined;
}

type ProgressCounters = { visitedCount: number; totalCount: number; openCount?: number; completionPercent?: number };

function hasProgressCounters(data: object): data is ProgressCounters {
  const counters = data as Partial<ProgressCounters>;
  return typeof counters.visitedCount === 'number' && typeof counters.totalCount === 'number';
}

/** Move profile progress by one stamp when its visited flag flips. */
function shiftProgress<T extends ProgressCounters>(data: T, visitedDelta: number): T {
  const visitedCount = Math.min(data.totalCount, Math.max(0, data.visitedCount + visitedDelta));
  return {
    ...data,
    visitedCount,
    openCount: Math.max(0, data.totalCount - visitedCount),
    completionPercent: data.totalCount > 0 ? Math.round((visitedCount / data.totalCount) * 100) : 0,
  };
}

function applyVisitCountDelta(queryClient: QueryClient, queryKey: QueryKey, stampId: string, delta: number) {
  queryClient.setQueryData<unknown>(queryKey, (data: unknown) => {
    if (!hasStampList(data)) {
      return data;
    }

    let visitedDelta = 0;
    const next = {
      ...data,
      stamps: data.stamps.map((stamp) => {
        if (stamp.ID !== stampId) {
          return stamp;
        }

        const myVisitCount = nextVisitCount(stamp, delta);
        if (myVisitCount === undefined) {
          return stamp;
        }

        // Keep the visited flag in step with the count so every list agrees.
        const hasVisited = myVisitCount > 0;
        visitedDelta = isSpecialStamp(stamp) ? 0 : Number(hasVisited) - Number(Boolean(stamp.hasVisited));
        return { ...stamp, myVisitCount, hasVisited };
      }),
    };

    // The flag flips here, so later "was it visited?" checks see the new state:
    // update the profile progress in the same step to count the change exactly once.
    return visitedDelta !== 0 && hasProgressCounters(next) ? shiftProgress(next, visitedDelta) : next;
  });
}

/**
 * Shift the user's visit count (and visited flag) for one stamp in every cached stamp list.
 * Returns a rollback that shifts back by the same amount, so changes that succeeded in the
 * meantime (e.g. a removed visit) are kept. Callers should refetch the lists afterwards.
 */
export function shiftCachedVisitCount(
  queryClient: QueryClient,
  userId: string | undefined,
  stampId: string,
  delta: number
) {
  const shiftedKeys: QueryKey[] = [];

  for (const filters of stampListFilters(userId)) {
    for (const [queryKey, data] of queryClient.getQueriesData<unknown>(filters)) {
      if (hasStampList(data) && data.stamps.some((stamp) => stamp.ID === stampId)) {
        shiftedKeys.push(queryKey);
        applyVisitCountDelta(queryClient, queryKey, stampId, delta);
      }
    }
  }

  return () => {
    for (const queryKey of shiftedKeys) {
      applyVisitCountDelta(queryClient, queryKey, stampId, -delta);
    }
  };
}

/** Show a visit the server has confirmed at once, until the following refetch brings the full data. */
export function showConfirmedVisit(queryClient: QueryClient, userId: string, stampId: string) {
  shiftCachedVisitCount(queryClient, userId, stampId, 1);
  queryClient.setQueriesData<MapData>({ queryKey: ['map-data', userId] }, (data) => data && ({
    ...data,
    stamps: data.stamps.map((stamp) => (stamp.ID === stampId ? { ...stamp, kind: 'visited-stamp' as const } : stamp)),
  }));
  queryClient.setQueriesData<StampDetailData>({ queryKey: ['stamp-detail', userId, stampId] }, (data) => data && ({
    ...data,
    stamp: { ...data.stamp, hasVisited: true },
  }));
}

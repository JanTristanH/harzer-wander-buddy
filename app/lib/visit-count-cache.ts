import type { QueryClient, QueryKey } from '@tanstack/react-query';

import type { Stampbox } from '@/lib/api';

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

function setCachedVisitCount(
  queryClient: QueryClient,
  queryKey: QueryKey,
  stampId: string,
  nextCount: (stamp: Stampbox) => number | undefined
) {
  queryClient.setQueryData<unknown>(queryKey, (data: unknown) => {
    if (!hasStampList(data)) {
      return data;
    }

    return {
      ...data,
      stamps: data.stamps.map((stamp) =>
        stamp.ID === stampId ? { ...stamp, myVisitCount: nextCount(stamp) } : stamp
      ),
    };
  });
}

/**
 * Shift the user's visit count for one stamp in every cached stamp list.
 * Returns a rollback that restores only the previous counts, so it composes with other rollbacks.
 */
export function shiftCachedVisitCount(
  queryClient: QueryClient,
  userId: string | undefined,
  stampId: string,
  delta: number
) {
  const previousCounts: { queryKey: QueryKey; count: number | undefined }[] = [];

  for (const prefix of STAMP_LIST_QUERY_PREFIXES) {
    const entries = queryClient.getQueriesData<unknown>({ queryKey: [prefix, userId ?? 'anonymous'] });
    for (const [queryKey, data] of entries) {
      const stamp = hasStampList(data) ? data.stamps.find((entry) => entry.ID === stampId) : undefined;
      if (!stamp) {
        continue;
      }

      previousCounts.push({ queryKey, count: stamp.myVisitCount });
      setCachedVisitCount(queryClient, queryKey, stampId, (entry) =>
        Math.max(0, (entry.myVisitCount ?? (entry.hasVisited ? 1 : 0)) + delta)
      );
    }
  }

  return () => {
    for (const { queryKey, count } of previousCounts) {
      setCachedVisitCount(queryClient, queryKey, stampId, () => count);
    }
  };
}

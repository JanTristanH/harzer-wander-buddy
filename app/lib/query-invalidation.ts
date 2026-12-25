import type { Query, QueryClient } from '@tanstack/react-query';

/**
 * Query key roots whose data depends on stamping/visit state.
 * Static/reference queries (`parking-detail`, `points-of-interest`,
 * `route-to-stamp-*`, `tour-suggestions`, `serverInfo`, `app-announcement`,
 * `pendingNoticeCount`, `admin-notices`, `current-user-profile`)
 * are intentionally excluded so stamping does not needlessly refetch them.
 */
export const VISIT_AFFECTED_QUERY_ROOTS = new Set<string>([
  'stamps-overview',
  'stamps-overview-by-filter',
  'admin-stamps-overview',
  'map-data',
  'stamp-detail',
  'profile-overview',
  'user-profile-overview',
  'friends-overview',
  'tours-overview',
  'tour-detail',
  'badgeAlbum',
  'badge-stamps',
  'themeCatalog',
  'stamp-booklets',
  'booklet-visits',
  'stamp-visits-by-booklet',
]);

/** Marks a booklet among the user IDs of a hiking group; the server knows the same prefix. */
export const GROUP_BOOKLET_PREFIX = 'booklet:';

export function isVisitAffectedQuery(query: Pick<Query, 'queryKey'>): boolean {
  const root = query.queryKey[0];
  return typeof root === 'string' && VISIT_AFFECTED_QUERY_ROOTS.has(root);
}

export function invalidateVisitQueries(queryClient: QueryClient): Promise<void> {
  // Mark inactive visit-dependent queries stale without evicting cached data:
  // offline reopens keep their cached snapshot, while online reopens refetch
  // via the client's `refetchOnMount: true` default (fresh queries still skip
  // mount refetches under `staleTime: Infinity`).
  return queryClient.invalidateQueries({
    predicate: isVisitAffectedQuery,
    refetchType: 'active',
  });
}

/** Marks the same data stale without reloading it, for example between several uploads. */
export function markVisitQueriesStale(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ predicate: isVisitAffectedQuery, refetchType: 'none' });
}

/** For stamps outside the primary booklet: only views of a hiking group with such a booklet change besides the booklets. */
export function invalidateBookletQueries(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) =>
      ['stamp-booklets', 'booklet-visits', 'stamp-visits-by-booklet', 'badgeAlbum'].includes(String(query.queryKey[0])) ||
      (isVisitAffectedQuery(query) && query.queryKey.some((part) => String(part).includes(GROUP_BOOKLET_PREFIX))),
    refetchType: 'active',
  });
}

export function invalidateStampNoteQueries(
  queryClient: QueryClient,
  owner: string,
  stampId: string
): Promise<void> {
  const predicate = (query: Query) =>
    query.queryKey[0] === 'stamp-detail' &&
    query.queryKey[1] === owner &&
    query.queryKey[2] === stampId;
  return queryClient.invalidateQueries({
    predicate,
    refetchType: 'active',
  });
}

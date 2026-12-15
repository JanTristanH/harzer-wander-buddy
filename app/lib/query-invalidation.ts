import type { Query, QueryClient } from '@tanstack/react-query';

/**
 * Query key roots whose data depends on stamping/visit state.
 * Static/reference queries (`parking-detail`, `points-of-interest`,
 * `route-to-stamp-*`, `tour-suggestions`, `serverInfo`, `app-announcement`,
 * `themeCatalog`, `pendingNoticeCount`, `admin-notices`, `current-user-profile`)
 * are intentionally excluded so stamping does not needlessly refetch or evict them.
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
]);

export function isVisitAffectedQuery(query: Pick<Query, 'queryKey'>): boolean {
  const root = query.queryKey[0];
  return typeof root === 'string' && VISIT_AFFECTED_QUERY_ROOTS.has(root);
}

export function invalidateVisitQueries(queryClient: QueryClient): Promise<void> {
  // Evict inactive visit-dependent queries so cached screens remounting under
  // the app's `refetchOnMount: false` default fetch fresh post-stamp data
  // without sending immediate background requests while offscreen.
  if (typeof queryClient.removeQueries === 'function') {
    queryClient.removeQueries({
      predicate: isVisitAffectedQuery,
      type: 'inactive',
    });
  }
  return queryClient.invalidateQueries({
    predicate: isVisitAffectedQuery,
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
  if (typeof queryClient.removeQueries === 'function') {
    queryClient.removeQueries({
      predicate,
      type: 'inactive',
    });
  }
  return queryClient.invalidateQueries({
    predicate,
    refetchType: 'active',
  });
}

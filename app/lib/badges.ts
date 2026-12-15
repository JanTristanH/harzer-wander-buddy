import { useQuery } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { fetchBadgeAlbum } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useAuthorizedRequest } from '@/lib/queries';

export function useBadgeAlbum(targetUserId?: string, enabled = true) {
  const { isAuthenticated } = useAuth();
  const claims = useIdTokenClaims<{ sub?: string }>();
  const request = useAuthorizedRequest();
  const isActive = isAuthenticated && enabled;
  const query = useQuery({
    queryKey: ['badgeAlbum', claims?.sub, targetUserId || claims?.sub],
    enabled: isActive,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnReconnect: true,
    queryFn: () => request((token) => fetchBadgeAlbum(token, targetUserId)),
  });
  const { refetch } = query;
  const isFetchingRef = useRef(query.fetchStatus === 'fetching');
  isFetchingRef.current = query.fetchStatus === 'fetching';

  useFocusEffect(
    useCallback(() => {
      // useQuery (staleTime: 0, refetchOnMount: true) already starts a fetch on
      // mount/activation; skip triggering a duplicate refetch while one is in flight.
      if (isActive && !isFetchingRef.current) {
        void refetch();
      }
    }, [isActive, refetch])
  );
  return query;
}

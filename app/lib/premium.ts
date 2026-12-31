import { useQuery } from '@tanstack/react-query';

import { fetchPremiumStatus } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useAuthorizedRequest } from '@/lib/queries';

export const PREMIUM_STATUS_KEY = 'premium-status';

/**
 * Premium of the account as the server sees it. `data.enabled` is false while Premium is switched
 * off: nothing in the app may mention it then.
 */
export function usePremiumStatus() {
  const { sub: userId } = useIdTokenClaims<{ sub?: string }>() ?? {};
  const { isAuthenticated, isOffline } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  return useQuery({
    queryKey: [PREMIUM_STATUS_KEY, userId],
    queryFn: () => authorizedRequest(fetchPremiumStatus),
    enabled: Boolean(isAuthenticated && userId && !isOffline),
    staleTime: 0,
    retry: false,
    // An open page notices the end of the pass.
    refetchInterval: ({ state }) => {
      const end = state.data?.passExpiresAt;
      return end && !state.error ? Math.max(60_000, Date.parse(end) - Date.now() + 1000) : false;
    },
  });
}

export function formatPassEnd(passExpiresAt: string) {
  return `${new Date(passExpiresAt).toLocaleString('de-DE', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })} Uhr`;
}

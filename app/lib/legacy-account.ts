import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { fetchLegacyAccountCandidate, type LegacyAccountCandidate } from '@/lib/api';
import { useAuth } from '@/lib/auth';

// Pre-Supabase profiles with the same verified e-mail address can be taken over once.
export const legacyAccountCandidateKey = ['legacy-account-candidate'] as const;
export const legacyAccountDismissedKey = ['legacy-account-dismissed'] as const;
const dismissedStorageKey = (profileId: string) => `hwb-legacy-account-dismissed:${profileId}`;

export function useLegacyAccountOffer({ active }: { active: boolean }) {
  const { currentUserProfile, getValidAccessToken, isAuthenticated, isOffline } = useAuth();
  const queryClient = useQueryClient();
  const profileId = currentUserProfile?.id ?? null;
  const enabled = active && isAuthenticated && !!profileId && !isOffline;
  const candidate = useQuery<LegacyAccountCandidate>({
    queryKey: [...legacyAccountCandidateKey, profileId],
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte melde dich erneut an.');
      return fetchLegacyAccountCandidate(token);
    },
  });
  const dismissed = useQuery({
    queryKey: [...legacyAccountDismissedKey, profileId],
    enabled: active && !!profileId,
    staleTime: Infinity,
    queryFn: async () => {
      try { return (await AsyncStorage.getItem(dismissedStorageKey(profileId!))) === '1'; } catch { return false; }
    },
  });
  const dismiss = useCallback(async () => {
    if (!profileId) return;
    queryClient.setQueryData([...legacyAccountDismissedKey, profileId], true);
    await AsyncStorage.setItem(dismissedStorageKey(profileId), '1').catch(() => undefined);
  }, [profileId, queryClient]);

  const offer = candidate.data?.found ? candidate.data : null;
  return {
    offer,
    dismissed: dismissed.data === true,
    // Settled once both the server check and the local dismissal flag are known.
    isResolved: !enabled || (candidate.isFetched && dismissed.isFetched),
    dismiss,
  };
}

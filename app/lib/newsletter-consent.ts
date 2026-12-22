import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  fetchNewsletterConsent,
  grantNewsletterConsent,
  withdrawNewsletterConsent,
  type NewsletterConsent,
  type NewsletterConsentPlace,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useAuthorizedRequest } from '@/lib/queries';

// Never persisted (see query-persistence.ts): only a state the server confirmed is shown.
export const newsletterConsentKey = ['newsletter-consent'] as const;

export function useNewsletterConsent(place: NewsletterConsentPlace) {
  const { isAuthenticated, isOffline } = useAuth();
  const userId = useIdTokenClaims<{ sub?: string }>()?.sub;
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const queryKey = [...newsletterConsentKey, userId];
  const available = isAuthenticated && !isOffline && !!userId;

  const query = useQuery<NewsletterConsent>({
    queryKey,
    enabled: available,
    queryFn: () => authorizedRequest(fetchNewsletterConsent),
    staleTime: 0,
    gcTime: 0,
  });
  const save = useMutation<NewsletterConsent, Error, { granted: boolean; shown: NewsletterConsent }>({
    // Fail right away instead of sending a consent later, once the connection returns.
    networkMode: 'always',
    mutationFn: ({ granted, shown }) => authorizedRequest((token) =>
      granted ? grantNewsletterConsent(token, shown, place) : withdrawNewsletterConsent(token, place)),
    onSuccess: async (consent) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, consent);
    },
    // The server may have saved the change although the response got lost.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });

  const consent = available && query.isSuccess && !query.isFetching ? query.data : null;
  return {
    consent,
    isOffline: !available,
    loadFailed: available && query.isError && !query.isFetching,
    reload: () => void query.refetch(),
    isSaving: save.isPending,
    change: (granted: boolean) => { if (consent) save.mutate({ granted, shown: consent }); },
    saveError: save.isError && consent?.granted !== save.variables.granted ? save.error : null,
    justWithdrawn: !!consent && save.isSuccess && !save.variables.granted,
  };
}

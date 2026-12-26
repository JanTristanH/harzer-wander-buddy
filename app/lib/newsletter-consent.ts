import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  fetchNewsletterConsent,
  grantNewsletterConsent,
  HttpStatusError,
  withdrawNewsletterConsent,
  type NewsletterConsent,
  type NewsletterConsentPlace,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useAuthorizedRequest } from '@/lib/queries';

// Persisted per account and cleared on logout with the other queries. A stored state is only for
// display until the server confirmed it again; it never enables a change.
export const newsletterConsentKey = ['newsletter-consent'] as const;
const sessionStartedAt = Date.now();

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
  });
  const save = useMutation<NewsletterConsent, Error, { granted: boolean; shown: NewsletterConsent }>({
    // Fail right away instead of sending a consent later, once the connection returns.
    networkMode: 'always',
    mutationFn: ({ granted, shown }) => authorizedRequest((token) =>
      granted ? grantNewsletterConsent(token, shown, place) : withdrawNewsletterConsent(token, place)),
    onSuccess: async (consent) => {
      await queryClient.cancelQueries({ queryKey });
      // A logout during the request already cleared this account's state; do not store it again.
      if (queryClient.getQueryState(queryKey)) queryClient.setQueryData(queryKey, consent);
    },
    // The server may have saved the change although the response got lost.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });

  const consent = available && query.isSuccess && query.fetchStatus === 'idle'
    && query.dataUpdatedAt >= sessionStartedAt ? query.data : null;
  const failure = save.isError && consent?.granted !== save.variables.granted ? save.error : null;
  return {
    consent,
    /** Last known state, possibly from an earlier session. Only for display. */
    lastKnown: available ? query.data ?? null : null,
    /** Last loaded wording; stays readable while the state is checked again. */
    text: available ? query.data?.text ?? null : null,
    isOffline: !available,
    loadFailed: available && query.isError && !query.isFetching,
    reload: () => void query.refetch(),
    isSaving: save.isPending,
    /** Resolves to true once the server confirmed the change. */
    change: async (granted: boolean) => {
      if (!consent) return false;
      return save.mutateAsync({ granted, shown: consent }).then(() => true, () => false);
    },
    saveError: !failure ? null
      : failure instanceof HttpStatusError && failure.status === 409 ? failure.message
      : consent ? 'Deine Änderung wurde nicht gespeichert. Bitte versuche es noch einmal.'
      : 'Deine Änderung wurde nicht bestätigt. Bitte prüfe die Einstellung noch einmal.',
    justWithdrawn: !!consent && save.isSuccess && !save.variables.granted,
  };
}

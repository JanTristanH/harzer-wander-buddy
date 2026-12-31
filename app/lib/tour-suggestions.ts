import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  calculateGuestHikingRoute,
  calculateHikingRoute,
  createTour,
  type HikingRouteParameters,
  type HikingRouteRelaxation,
  type HikingRouteResult,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { saveGuestTourSuggestions, tourSuggestionsKey } from '@/lib/guest-tour-suggestions';
import { requireOnlineForWrite } from '@/lib/offline-write';
import { PREMIUM_STATUS_KEY } from '@/lib/premium';
import { useAuthorizedRequest } from '@/lib/queries';

export type TourSuggestions = {
  sessionId: string;
  generatedAt: string;
  parameters: HikingRouteParameters;
  searchLimited: boolean;
  startParkingDistance?: number | null;
  // What the search had to relax, kept so the hint survives the sign-in.
  relaxation?: HikingRouteRelaxation | null;
  approachRequiresPremium?: boolean;
  results: HikingRouteResult[];
  savedTourIds: Record<string, string>;
  // The proposal a guest chose before signing in to save it.
  resumeIndex?: number;
};

export function useTourSuggestions() {
  const { sub: userId } = useIdTokenClaims<{ sub?: string }>() ?? {};
  const { canPerformWrites, isAuthenticated, isOffline } = useAuth();
  const client = useQueryClient();
  const authorizedRequest = useAuthorizedRequest();
  // User-scoped, persisted by the existing query persister. Reopening a detail
  // never recalculates, creates a Tour, or consumes another suggestion.
  const key = tourSuggestionsKey(userId);
  const isGuest = !isAuthenticated;
  const query = useQuery<TourSuggestions | null>({
    queryKey: key,
    queryFn: async () => null,
    enabled: false,
    gcTime: Infinity,
  });
  const generation = useMutation({
    mutationKey: ['generate-tour', userId],
    // The search may have used a free calculation.
    onSettled: () => { void client.invalidateQueries({ queryKey: [PREMIUM_STATUS_KEY, userId] }); },
    mutationFn: async (parameters: HikingRouteParameters) => {
      requireOnlineForWrite(isGuest ? !isOffline : canPerformWrites);
      const response = isGuest
        ? await calculateGuestHikingRoute({
            maxDuration: parameters.maxDuration,
            maxDistance: parameters.maxDistance,
            minStampCount: parameters.minStampCount,
            latitudeStart: parameters.latitudeStart,
            longitudeStart: parameters.longitudeStart,
            ensureResult: parameters.ensureResult,
          })
        : await authorizedRequest((token) =>
            calculateHikingRoute(token, parameters)
          );
      const data: TourSuggestions = {
        ...response,
        sessionId: Date.now().toString(36),
        generatedAt: new Date().toISOString(),
        parameters,
        savedTourIds: {},
      };
      client.setQueryData(key, data);
      // Survives the sign-in that is needed to save the round.
      if (isGuest) await saveGuestTourSuggestions(data).catch(() => {});
      return data;
    },
  });
  const save = useMutation({
    mutationKey: ['save-tour-suggestion', userId],
    mutationFn: async ({
      route,
      name,
      sessionId,
    }: {
      route: HikingRouteResult;
      name: string;
      sessionId: string;
    }) => {
      requireOnlineForWrite(canPerformWrites);
      const current = client.getQueryData<TourSuggestions>(key);
      const savedId =
        current?.sessionId === sessionId
          ? current.savedTourIds[route.id]
          : undefined;
      if (savedId) return savedId;
      const tour = await authorizedRequest((token) =>
        createTour(token, {
          name,
          idListTravelTimes: route.idListTravelTimes,
        })
      );
      client.setQueryData<TourSuggestions | null>(key, (previous) =>
        previous?.sessionId === sessionId
          ? {
              ...previous,
              savedTourIds: { ...previous.savedTourIds, [route.id]: tour.ID },
            }
          : previous
      );
      // Updating the suggestions before awaiting refresh prevents duplicate saves
      // when a refresh is slow or its network request fails.
      void client.invalidateQueries({
        queryKey: ['tours-overview', userId ?? 'anonymous'],
      });
      return tour.ID;
    },
  });
  return {
    suggestions: isAuthenticated ? (userId ? query.data : null) : query.data,
    generation,
    save,
  };
}

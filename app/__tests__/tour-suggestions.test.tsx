import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  QueryClient,
  QueryClientProvider,
  dehydrate,
  hydrate,
} from '@tanstack/react-query';
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  calculateGuestHikingRoute,
  calculateHikingRoute,
  createTour,
  type HikingRouteParameters,
} from '@/lib/api';
import {
  adoptGuestTourSuggestions,
  readGuestTourSuggestions,
  rememberGuestTourSelection,
} from '@/lib/guest-tour-suggestions';
import { useTourSuggestions } from '@/lib/tour-suggestions';

let mockUserId: string | undefined = 'alice';
let mockAuthenticated = true;
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ isAuthenticated: mockAuthenticated, canPerformWrites: mockAuthenticated, isOffline: false }),
  useIdTokenClaims: () => (mockUserId ? { sub: mockUserId } : null),
}));
jest.mock('@/lib/queries', () => ({
  useAuthorizedRequest: () => (request: (token: string) => unknown) =>
    request('token'),
}));
jest.mock('@/lib/api', () => ({
  calculateGuestHikingRoute: jest.fn(),
  calculateHikingRoute: jest.fn(),
  createTour: jest.fn(),
}));

beforeEach(async () => {
  mockUserId = 'alice';
  mockAuthenticated = true;
  await AsyncStorage.clear();
});

test('guests plan through the public service and the next account adopts the round once', async () => {
  mockUserId = undefined;
  mockAuthenticated = false;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { gcTime: 0 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  jest.mocked(calculateGuestHikingRoute).mockResolvedValue({
    results: [{ id: 'edge-1' }], searchLimited: false,
    relaxation: {
      stage: 3, reasons: ['moreParking', 'fartherStart'], maxDuration: 3600,
      minStampCount: 1, startDistanceMeters: 45000,
    },
  } as Awaited<ReturnType<typeof calculateGuestHikingRoute>>);
  const { result } = await renderHook(() => useTourSuggestions(), { wrapper });
  await act(async () => {
    await result.current.generation.mutateAsync({
      maxDepth: 16, maxDuration: 3600, maxDistance: 20000, minStampCount: 1, allowDriveInRoute: false,
      latitudeStart: '51.8', longitudeStart: '10.6', groupFilterStampings: '', groupMode: 'missing_any',
      ensureResult: true,
    });
  });
  expect(calculateGuestHikingRoute).toHaveBeenCalledWith({
    maxDuration: 3600, maxDistance: 20000, minStampCount: 1, latitudeStart: '51.8', longitudeStart: '10.6',
    ensureResult: true,
  });
  expect(calculateHikingRoute).not.toHaveBeenCalled();
  await waitFor(() => expect(result.current.suggestions?.results).toEqual([{ id: 'edge-1' }]));
  // Signing in clears the query cache; the round survives in storage.
  client.clear();
  expect(await readGuestTourSuggestions()).toMatchObject({
    results: [{ id: 'edge-1' }],
    resumeIndex: 0,
    // The relaxed search hint survives the sign-in with the round.
    relaxation: { stage: 3, reasons: ['moreParking', 'fartherStart'] },
  });
  await rememberGuestTourSelection(0, 'Runde · Wolfswarte · 4,2 km');
  expect(await adoptGuestTourSuggestions(client, 'carol')).toBe(true);
  expect(client.getQueryData(['tour-suggestions', 'carol'])).toMatchObject({
    results: [{ id: 'edge-1', suggestedName: 'Runde · Wolfswarte · 4,2 km' }], savedTourIds: {}, resumeIndex: 0,
    relaxation: { stage: 3 },
  });
  expect(await adoptGuestTourSuggestions(client, 'dave')).toBe(false);
  client.clear();
});

test('retains all proposals and saved IDs, prevents repeated saves, persists and isolates accounts', async () => {
  mockUserId = 'alice';
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { gcTime: 0 },
    },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const route = { id: 'edge-1', idListTravelTimes: 'edge-1' };
  jest
    .mocked(calculateHikingRoute)
    .mockResolvedValue({
      results: [route, { id: 'edge-2' }],
      searchLimited: false,
    } as Awaited<ReturnType<typeof calculateHikingRoute>>);
  jest
    .mocked(createTour)
    .mockResolvedValue({ ID: 'saved-tour' } as Awaited<
      ReturnType<typeof createTour>
    >);
  const { result, rerender } = await renderHook(() => useTourSuggestions(), {
    wrapper,
  });
  const parameters = { maxDuration: 7200 } as HikingRouteParameters;
  let sessionId = '';
  await act(async () => {
    sessionId = (await result.current.generation.mutateAsync(parameters))
      .sessionId;
  });
  await act(async () => {
    await result.current.save.mutateAsync({
      route: route as never,
      name: 'Meine Runde',
      sessionId,
    });
  });
  await act(async () => {
    await result.current.save.mutateAsync({
      route: route as never,
      name: 'Meine Runde',
      sessionId,
    });
  });
  expect(createTour).toHaveBeenCalledTimes(1);
  expect(client.getQueryData(['tour-suggestions', 'alice'])).toMatchObject({
    savedTourIds: { 'edge-1': 'saved-tour' },
    results: [route, { id: 'edge-2' }],
  });
  const restored = new QueryClient();
  hydrate(restored, JSON.parse(JSON.stringify(dehydrate(client))));
  expect(restored.getQueryData(['tour-suggestions', 'alice'])).toMatchObject({
    sessionId,
    savedTourIds: { 'edge-1': 'saved-tour' },
  });
  mockUserId = 'bob';
  await rerender({});
  expect(result.current.suggestions).toBeUndefined();
  client.clear();
  restored.clear();
});

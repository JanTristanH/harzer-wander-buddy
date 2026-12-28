import { renderHook, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

import { fetchStampDetail, HttpStatusError } from '@/lib/api';
import { queryKeys, useStampDetailQuery } from '@/lib/queries';

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: 'token', isAuthenticated: true, getValidAccessToken: async () => 'token', logout: jest.fn() }),
  useIdTokenClaims: () => ({ sub: 'alice' }),
}));
jest.mock('@/lib/api', () => ({ ...jest.requireActual('@/lib/api'), fetchStampDetail: jest.fn() }));

const at = (ID: string, latitude: number) => ({ ID, number: ID, name: `Stelle ${ID}`, latitude, longitude: 10.6, hasVisited: ID === '1' });
const stamps = [at('1', 51.8), at('5', 51.9), at('3', 51.82), at('2', 51.81), at('4', 51.83)];
let client: QueryClient;
const wrapper = ({ children }: React.PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(queryKeys.stampsOverviewByFilter('alice', 'validToday'), { stamps, lastVisited: null });
  client.setQueryData(queryKeys.parkingSpots('alice'), [{ ID: 'p', name: 'Torfhaus', latitude: 51.8, longitude: 10.61 }, { ID: 'unknown-position' }]);
  client.setQueryData(queryKeys.profileOverview('alice'), { stampings: [
    { id: 'visit', stampId: '1', stampName: 'Stelle 1', visitedAt: '2026-05-01T10:00:00.000Z' },
    { id: 'other', stampId: '2', stampName: 'Stelle 2', visitedAt: '2026-05-02T10:00:00.000Z' },
  ] });
});
afterEach(() => { onlineManager.setOnline(true); client.clear(); });

function expectSavedDetail(data: ReturnType<typeof useStampDetailQuery>['data']) {
  expect(data?.nearbyStamps.map((stamp) => stamp.ID)).toEqual(['2', '3', '4']);
  expect(data?.nearbyStamps[0]).toMatchObject({ isStraightLine: true, durationMinutes: null });
  expect(data?.nearbyStamps[0].distanceKm).toBeCloseTo(1.11, 1);
  expect(data?.nearbyParking.map((parking) => parking.ID)).toEqual(['p']);
  expect(data?.myVisits.map((visit) => visit.ID)).toEqual(['visit']);
}

it('shows neighbours and own visits offline for a stamp that was never opened', async () => {
  onlineManager.setOnline(false);
  const { result } = await renderHook(() => useStampDetailQuery('1'), { wrapper });
  expectSavedDetail(result.current.data);
  expect(fetchStampDetail).not.toHaveBeenCalled();
});

it('keeps the saved details when the request is lost, but not when the server answers', async () => {
  jest.mocked(fetchStampDetail).mockRejectedValueOnce(new TypeError('Network request failed'));
  const lost = await renderHook(() => useStampDetailQuery('1'), { wrapper });
  await waitFor(() => expect(lost.result.current.isError).toBe(true));
  expectSavedDetail(lost.result.current.data);
  expect(lost.result.current.isPlaceholderData).toBe(true);
  // Screens reset drafts when the data changes.
  const { data } = lost.result.current;
  await lost.rerender({});
  expect(lost.result.current.data).toBe(data);

  jest.mocked(fetchStampDetail).mockRejectedValueOnce(new HttpStatusError(404, 'gone'));
  const gone = await renderHook(() => useStampDetailQuery('2'), { wrapper });
  await waitFor(() => expect(gone.result.current.isError).toBe(true));
  expect(gone.result.current.data).toBeUndefined();
});

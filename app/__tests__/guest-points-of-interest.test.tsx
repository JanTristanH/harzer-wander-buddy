import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { fetchPublicMapData } from '@/lib/api';
import { usePointsOfInterestQuery } from '@/lib/queries';

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: null, isAuthenticated: false, isLoading: false }),
  useIdTokenClaims: () => null,
}));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  fetchPublicMapData: jest.fn(),
}));

test('guests planning in the onboarding get stamps and parking from the public catalogue', async () => {
  jest.mocked(fetchPublicMapData).mockResolvedValue({
    stamps: [{ ID: 's1', number: '1', name: 'Brocken', latitude: '51.8', longitude: '10.6' }],
    parkingSpots: [{ ID: 'p1', name: 'Torfhaus', latitude: '51.79', longitude: '10.53' }],
  } as unknown as Awaited<ReturnType<typeof fetchPublicMapData>>);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = await renderHook(() => usePointsOfInterestQuery(), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(fetchPublicMapData).toHaveBeenCalledWith(undefined, 'validToday');
  expect(result.current.data?.map((point) => [point.name, point.poiType])).toEqual(
    expect.arrayContaining([['Torfhaus', 'parking'], ['Brocken', 'stamp']])
  );
  client.clear();
});

import { renderHook } from '@testing-library/react-native';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { fetchProfileOverview, fetchStampboxes } from '@/lib/api';
import { queryKeys, useProfileOverviewQuery } from '@/lib/queries';

const mockQuery = jest.fn().mockReturnValue({ data: undefined });
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQuery: (options: unknown) => mockQuery(options),
  useQueryClient: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: 'token', getValidAccessToken: async () => 'token', isAuthenticated: true, logout: jest.fn() }),
  useIdTokenClaims: () => ({ sub: 'user', name: 'Alex' }),
}));
jest.mock('@/lib/api', () => ({
  fetchProfileOverview: jest.fn().mockResolvedValue({ visitedCount: 1 }),
  fetchStampboxes: jest.fn().mockResolvedValue([{ ID: 'stamp', hasVisited: true }]),
  fetchLatestVisitedStamp: jest.fn().mockResolvedValue(null),
  fetchFriendsOverview: jest.fn().mockResolvedValue({ currentUserId: 'user', friends: [] }),
}));

test('profile refresh fetches current stamp progress instead of reusing a stale list cache', async () => {
  const client = new QueryClient();
  jest.mocked(useQueryClient).mockReturnValue(client);
  client.setQueryData(queryKeys.profileOverview('user'), { visitedCount: 0 });
  client.setQueryData(queryKeys.stampsOverviewByFilter('user', 'validToday'), {
    stamps: [{ ID: 'stamp', hasVisited: false }], lastVisited: null,
  });
  await renderHook(() => useProfileOverviewQuery());
  await mockQuery.mock.calls[0][0].queryFn();
  expect(fetchStampboxes).toHaveBeenCalledWith('token', 'validToday', ['user']);
  expect(fetchProfileOverview).toHaveBeenCalledWith(
    'token', 'user', { id: 'user', name: 'Alex', picture: undefined },
    [{ ID: 'stamp', hasVisited: true }], { currentUserId: 'user', friends: [] },
  );
  client.clear();
});

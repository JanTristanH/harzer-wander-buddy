import { fetchProfileOverview, type FriendsOverviewData } from '@/lib/api';
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test' } }));
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

test('profile reuses matching list, account and friend-progress data', async () => {
  const fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ value: [] }) }));
  global.fetch = fetchMock as unknown as typeof fetch;
  const friends: FriendsOverviewData = {
    currentUserId: 'alice', friendCount: 1, incomingRequestCount: 0, outgoingRequestCount: 0,
    incomingRequests: [], outgoingRequests: [], friends: [{ id: 'bob', name: 'Bob', friendshipId: 'friend',
      isAllowedToStampForMe: false, isAllowedToStampForFriend: false, visitedCount: 5, completionPercent: 50 }],
  };
  const result = await fetchProfileOverview('token', 'alice', { id: 'alice', name: 'Alice' }, [], friends);
  expect(result.friendCount).toBe(1);
  expect(result.friends[0].visitedCount).toBe(5);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(String((fetchMock.mock.calls as unknown as [string][])[0][0])).toContain('/Stampings?');
});

test('the first hiking year can predate the latest 250 visits', async () => {
  const recent = Array.from({ length: 250 }, (_, index) => ({
    ID: String(index), visitedAt: '2026-01-01T12:00:00Z',
  }));
  global.fetch = jest.fn(async (url: string) => {
    const query = new URL(url).searchParams;
    const value = query.get('$orderby')?.startsWith('visitedAt asc')
      ? [{ ID: 'first', visitedAt: '2018-02-01T12:00:00Z' }]
      : recent;
    return { ok: true, status: 200, json: async () => ({ value }) };
  }) as unknown as typeof fetch;
  const result = await fetchProfileOverview('token', 'alice', { id: 'alice' }, [], {
    currentUserId: 'alice', friendCount: 0, incomingRequestCount: 0, outgoingRequestCount: 0,
    incomingRequests: [], outgoingRequests: [], friends: [],
  });
  expect(result.collectorSinceYear).toBe(2018);
  expect(result.stampings).toHaveLength(250);
});

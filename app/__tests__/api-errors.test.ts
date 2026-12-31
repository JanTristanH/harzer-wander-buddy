import { fetchCurrentUserProfile, fetchFriendsOverview, fetchParkingDetail, fetchStampDetail, fetchTourById, searchUsers } from '@/lib/api';

jest.mock('@/lib/auth', () => ({}));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test' } }));

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

/** Answers with rows per entity set, or with an HTTP status when a number is given. */
function mockBackend(answers: Record<string, unknown[] | number | string>) {
  const requests: string[] = [];
  global.fetch = jest.fn(async (input: unknown) => {
    const path = new URL(String(input)).pathname.split('/').at(-1)!;
    requests.push(path);
    const answer = answers[path] ?? [];
    const status = typeof answer === 'number' ? answer : 200;
    return { ok: status === 200, status, text: async () => '', json: async () => ({ value: answer }) } as Response;
  }) as typeof fetch;
  return requests;
}
const friends = [{ ID: 'bob', name: 'Bob', status: 'accepted', FriendshipID: 'f' }];

test('a tour is only "not found" when the server has none', async () => {
  mockBackend({ Tours: 503 });
  await expect(fetchTourById('token', 'tour')).rejects.toMatchObject({ status: 503 });
  mockBackend({ Tours: 401 });
  await expect(fetchTourById('token', 'tour')).rejects.toMatchObject({ name: 'UnauthorizedError' });
  mockBackend({});
  await expect(fetchTourById('token', 'tour')).rejects.toMatchObject({ status: 404 });
});

test('a parking spot reports an outage instead of "not found"', async () => {
  mockBackend({ ParkingSpots: 503 });
  await expect(fetchParkingDetail('token', 'parking')).rejects.toMatchObject({ status: 503 });
});

test('missing neighbours are marked and do not hide the place, an invalid session still ends the request', async () => {
  mockBackend({ Stampboxes: [{ ID: 'stamp', name: 'Brocken' }], NeighborsStampStamp: 503, NeighborsStampParking: 503, getStampFriendVisits: '[]' });
  expect(await fetchStampDetail('token', 'stamp', 'me')).toMatchObject({
    stamp: { name: 'Brocken' }, nearbyStamps: [], nearbyParking: [], unavailable: ['nearbyStamps', 'nearbyParking'],
  });
  mockBackend({ Stampboxes: [{ ID: 'stamp', name: 'Brocken' }], NeighborsStampStamp: 401 });
  await expect(fetchStampDetail('token', 'stamp', 'me')).rejects.toMatchObject({ name: 'UnauthorizedError' });
});

test('a note that failed to load is not presented as "no note" and triggers no second round', async () => {
  const requests = mockBackend({ Stampboxes: [{ ID: 'stamp', name: 'Brocken' }], StampNotes: 503 });
  await expect(fetchStampDetail('token', 'stamp', 'me')).rejects.toMatchObject({ status: 503 });
  expect(requests.filter(path => path === 'StampNotes')).toHaveLength(1);
});

test.each([[503], ['{broken']])('failed friend progress (%s) keeps the people and causes no extra requests', async (answer) => {
  const requests = mockBackend({ MyFriends: friends, Users: friends, getUsersProgress: answer });
  expect((await fetchFriendsOverview('token', 'me')).friends).toMatchObject([{ id: 'bob', progressUnavailable: true }]);
  expect(await searchUsers('token', 'bob')).toMatchObject([{ id: 'bob', progressUnavailable: true }]);
  // A saved overview with progress must not be replaced by one without.
  await expect(fetchFriendsOverview('token', 'me', true)).rejects.toThrow();
  expect(requests).not.toContain('Stampboxes');
});

test('an older backend without the progress action is still read per user', async () => {
  mockBackend({ MyFriends: friends, getUsersProgress: 404,
    Stampboxes: [{ ID: 'stamp', number: '1', totalGroupStampings: 1 }] });
  expect((await fetchFriendsOverview('token', 'me')).friends).toMatchObject([{ id: 'bob', visitedCount: 1 }]);
});

test('an expired token does not count as an ended session, a rejected valid one does', async () => {
  const token = (exp: number) => `e30.${btoa(JSON.stringify({ exp }))}.signature`;
  mockBackend({ Tours: 401 });
  await expect(fetchTourById(token(1), 'tour')).rejects.toMatchObject({ name: 'ExpiredTokenError' });
  await expect(fetchTourById(token(Date.now() / 1000 + 60), 'tour')).rejects.toMatchObject({ name: 'UnauthorizedError' });
});

test('the start gives up on a profile request that never gets an answer', async () => {
  jest.useFakeTimers();
  try {
    global.fetch = jest.fn((_url, init?: RequestInit) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
    })) as typeof fetch;
    const result = expect(fetchCurrentUserProfile('token')).rejects.toMatchObject({ name: 'TimeoutError' });
    await jest.advanceTimersByTimeAsync(15_000);
    await result;
  } finally { jest.useRealTimers(); }
});

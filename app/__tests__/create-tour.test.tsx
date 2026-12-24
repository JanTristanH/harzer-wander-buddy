import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, QueryObserver, onlineManager } from '@tanstack/react-query';
import React from 'react';
import { useCreateTourMutation, useTourDetailQuery } from '@/lib/queries';

const mockGetToken = jest.fn<Promise<string | null>, []>();
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test', authMode: 'basic' } }));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: 'token', isAuthenticated: true, getValidAccessToken: mockGetToken, logout: jest.fn() }),
  useIdTokenClaims: () => ({ sub: 'alice' }),
}));
jest.mock('expo-crypto', () => {
  let count = 0;
  return { randomUUID: () => `id-${++count}` };
});

type Row = { ID: string; name: string; idListTravelTimes: string; createdBy: string };
const rows = new Map<string, Row>();
/** What happens to the next POST: the request or its answer gets lost, or it works. */
let network: 'request-lost' | 'response-lost' | 'ok' = 'ok';
let duplicateStatus = 400;
const originalFetch = global.fetch;
const hang = (signal?: AbortSignal | null) => new Promise<never>((_, reject) => {
  signal?.addEventListener('abort', () => reject(new Error('Aborted')));
});
const answer = (status: number, body: unknown) => ({
  ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body),
});

beforeEach(() => {
  jest.useFakeTimers();
  rows.clear();
  network = 'ok';
  duplicateStatus = 400;
  mockGetToken.mockResolvedValue('token');
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.method !== 'POST') {
      const row = rows.get(/Tours\((.+)\)/.exec(String(url))?.[1] ?? '');
      return row ? answer(200, row) : answer(404, {});
    }
    if (network === 'request-lost') return hang(init.signal);
    const body = JSON.parse(String(init.body));
    if (rows.has(body.ID)) return answer(duplicateStatus, { error: { message: 'ENTITY_ALREADY_EXISTS' } });
    if (body.name === 'verboten') return answer(400, { error: { message: 'Name nicht erlaubt' } });
    rows.set(body.ID, { ...body, createdBy: 'alice' });
    return network === 'response-lost' ? hang(init.signal) : answer(201, rows.get(body.ID));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  jest.useRealTimers();
  global.fetch = originalFetch;
  onlineManager.setOnline(true);
});

async function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { gcTime: 0 } } });
  const wrapper = ({ children }: React.PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = await renderHook(() => useCreateTourMutation({ groupUserIds: ['bob'] }), { wrapper });
  const create = async (waitMs = 0, name = 'Neue Tour') => {
    let outcome: unknown = 'pending';
    await act(async () => {
      result.current.mutateAsync({ name, idListTravelTimes: '' })
        .then((tour) => { outcome = tour.ID; }, (error: Error) => { outcome = error.message; });
      await jest.advanceTimersByTimeAsync(waitMs);
    });
    return outcome;
  };
  return { client, create, result, wrapper };
}

const connectionMessage = expect.stringContaining('Verbindung ist unterbrochen oder zu langsam');

it('releases the button after 15 seconds and creates the tour on the next try', async () => {
  const { create, result } = await setup();
  network = 'request-lost';
  expect(await create(14_000)).toBe('pending');
  expect(result.current.isPending).toBe(true);
  await act(async () => { await jest.advanceTimersByTimeAsync(1_100); });
  expect(result.current.isPending).toBe(false);
  expect(result.current.error?.message).toEqual(connectionMessage);
  network = 'ok';
  const ID = await create();
  expect([...rows.keys()]).toEqual([ID]);
});

it.each([400, 409, 500])('opens the tour whose answer was lost instead of a second one (%i)', async (status) => {
  const { create } = await setup();
  network = 'response-lost';
  duplicateStatus = status;
  expect(await create(15_000)).toEqual(connectionMessage);
  const [ID] = rows.keys();
  network = 'ok';
  expect(await create()).toBe(ID);
  expect(rows.size).toBe(1);
  // The next tour is a new one again.
  expect(await create()).not.toBe(ID);
  expect(rows.size).toBe(2);
});

it('leaves a tour alone that was edited after its answer was lost', async () => {
  const { create } = await setup();
  network = 'response-lost';
  await create(15_000);
  const [row] = rows.values();
  row.idListTravelTimes = 'leg';
  network = 'ok';
  expect(await create()).not.toBe(row.ID);
  expect(rows.size).toBe(2);
});

it('also limits waiting for the access token and sends nothing afterwards', async () => {
  const { create } = await setup();
  let resolveToken!: (token: string) => void;
  mockGetToken.mockReturnValueOnce(new Promise((resolve) => { resolveToken = resolve; }));
  expect(await create(15_000)).toEqual(connectionMessage);
  await act(async () => { resolveToken('token'); });
  expect(global.fetch).not.toHaveBeenCalled();
});

it('does not wait for the connection to return', async () => {
  const { create } = await setup();
  onlineManager.setOnline(false);
  network = 'request-lost';
  expect(await create(15_000)).toEqual(connectionMessage);
});

it('opens the tour while the list is still loading', async () => {
  const { client, create, wrapper } = await setup();
  const queryKey = ['tours-overview', 'alice'];
  let loads = 0;
  await act(async () => { await client.prefetchQuery({ queryKey, queryFn: async () => [] }); });
  const stop = new QueryObserver(client, {
    queryKey, staleTime: Infinity, queryFn: () => { loads += 1; return new Promise(() => {}); },
  }).subscribe(() => {});
  const ID = await create();
  expect(ID).toBe([...rows.keys()][0]);
  expect(loads).toBe(1);
  // The tour screen needs no request of its own either.
  client.setDefaultOptions({ queries: { staleTime: Infinity } });
  const requests = jest.mocked(global.fetch).mock.calls.length;
  const detail = await renderHook(() => useTourDetailQuery(String(ID), { groupUserIds: ['bob'] }), { wrapper });
  expect(detail.result.current).toMatchObject({ isFetching: false, data: { tour: { ID }, path: [] } });
  expect(global.fetch).toHaveBeenCalledTimes(requests);
  stop();
  client.clear();
});

it('keeps the reason when the server rejects the tour', async () => {
  const { create } = await setup();
  expect(await create(0, 'verboten')).toContain('Name nicht erlaubt');
});

import { subscribeStampingSuccess } from '@/lib/stamping-feedback';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { Platform } from 'react-native';

import { fetchMapData, fetchStampboxes, HttpStatusError, syncOfflineStamping, type MapData, type Stampbox } from '@/lib/api';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { NativeOfflineVisitsProvider } from '@/lib/native-offline-visits';
import { useOfflineVisits } from '@/lib/offline-visits';
import { queryKeys, useFilteredStampsOverviewQuery, useMapDataQuery } from '@/lib/queries';
import { invalidateVisitQueries } from '@/lib/query-invalidation';

let mockUser = 'alice'; let mockOnline = false; let mockNumber = 0;
let client: QueryClient;
const mockToken = jest.fn(async () => `token-for-${mockUser}`);
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: 'token', isAuthenticated: Boolean(mockUser), getValidAccessToken: mockToken }),
  useIdTokenClaims: () => ({ sub: mockUser }),
}));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn() }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOnline: mockOnline }) }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://backend.test' } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `11111111-1111-4111-8111-${String(++mockNumber).padStart(12, '0')}` }));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  syncOfflineStamping: jest.fn(async () => undefined),
  fetchStampboxes: jest.fn(), fetchLatestVisitedStamp: async () => null,
  fetchParkingSpots: async () => [], fetchMapData: jest.fn(),
}));
const mockSync = syncOfflineStamping as jest.MockedFunction<typeof syncOfflineStamping>;
const stamp = { ID: 'stamp', number: '1', name: 'Brocken', hasVisited: false } as Stampbox;
const originalPlatform = Platform.OS;
function wrapper({ children }: React.PropsWithChildren) {
  return <QueryClientProvider client={client}>
    <NativeOfflineVisitsProvider>{children}</NativeOfflineVisitsProvider>
  </QueryClientProvider>;
}
beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  jest.mocked(fetchStampboxes).mockResolvedValue([stamp]);
  jest.mocked(fetchMapData).mockResolvedValue({ stamps: [{ ...stamp, hasVisited: false, kind: 'open-stamp', visitedAt: undefined }], parkingSpots: [] });
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  mockUser = 'alice'; mockOnline = false; mockNumber = 0; jest.clearAllMocks(); await AsyncStorage.clear();
});
afterEach(() => { client.clear(); Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform }); });

it('records offline, restores on remount and uploads with the same visit time on reconnect', async () => {
  const confirmation = jest.fn();
  const unsubscribe = subscribeStampingSuccess(confirmation);
  const first = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(first.result.current.canRecord).toBe(true));
  await act(async () => { await first.result.current.record(stamp); });
  const original = first.result.current.entries[0]; expect(mockSync).not.toHaveBeenCalled();
  expect(confirmation).not.toHaveBeenCalled(); await first.unmount();
  const second = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(second.result.current.entries).toHaveLength(1));
  mockOnline = true; await second.rerender({});
  await waitFor(() => expect(second.result.current.entries).toHaveLength(0));
  expect(second.result.current.confirmedByQuery?.size).toBe(0);
  expect(mockSync).toHaveBeenCalledWith('token-for-alice', 'alice', original);
  await waitFor(() => expect(confirmation).toHaveBeenCalledWith({ owner: 'alice', visitIds: [original.id] }));
  expect(confirmation).toHaveBeenCalledTimes(1);
  // A sync in the background stays silent.
  expect(triggerHaptic).not.toHaveBeenCalled();
  unsubscribe();
});

it('hides pending visits on logout/account switch and reloads them only for their owner', async () => {
  const view = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  await act(async () => { await view.result.current.record(stamp); });
  mockUser = 'bob'; await view.rerender({});
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  expect(view.result.current.entries).toEqual([]);
  mockUser = ''; await view.rerender({}); expect(view.result.current.canRecord).toBe(false); expect(view.result.current.entries).toEqual([]);
  mockUser = 'alice'; await view.rerender({});
  await waitFor(() => expect(view.result.current.entries).toHaveLength(1));
  expect(mockSync).not.toHaveBeenCalled();
});

it('keeps a new visit if an old upload completes after switching away and back', async () => {
  let finish!: () => void;
  mockSync.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const view = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  await act(async () => { await view.result.current.record(stamp); });
  mockOnline = true;
  await view.rerender({});
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));
  mockOnline = false;
  mockUser = 'bob';
  await view.rerender({});
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  mockUser = 'alice';
  await view.rerender({});
  await waitFor(() => expect(view.result.current.entries).toHaveLength(1));
  await act(async () => { await view.result.current.record({ ...stamp, ID: 'second' }); });
  const saved = view.result.current.entries;
  await act(async () => { finish(); });
  await view.unmount();
  const restarted = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(restarted.result.current.entries).toEqual(saved));
});

it('never enables the native outbox on web', async () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  const view = await renderHook(useOfflineVisits, { wrapper });
  expect(view.result.current.canRecord).toBe(false);
  await expect(view.result.current.record(stamp)).rejects.toThrow();
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});

it('does not publish a saved visit when device storage rejects the write', async () => {
  const view = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
  await act(async () => { await expect(view.result.current.record(stamp)).rejects.toThrow('nicht sicher'); });
  expect(view.result.current.entries).toHaveLength(0);
  expect(view.result.current.canRecord).toBe(false);
  expect(view.result.current.storageError).toContain('nicht sicher');
});

it('never sends pending visits under the next account when switching online', async () => {
  const view = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  await act(async () => { await view.result.current.record(stamp); });
  const original = view.result.current.entries[0];
  mockUser = 'bob';
  mockOnline = true;
  await view.rerender({});
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  expect(mockSync).not.toHaveBeenCalled();
  mockUser = 'alice';
  await view.rerender({});
  await waitFor(() => expect(mockSync).toHaveBeenCalledWith('token-for-alice', 'alice', original));
  expect(mockSync).toHaveBeenCalledTimes(1);
});

async function recordWithActiveViews() {
  const view = await renderHook(() => ({
    visits: useOfflineVisits(),
    list: useFilteredStampsOverviewQuery('validToday'),
    map: useMapDataQuery(),
  }), { wrapper });
  await waitFor(() => {
    expect(view.result.current.visits.canRecord).toBe(true);
    expect(view.result.current.list.data?.stamps[0].hasVisited).toBe(false);
    expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(false);
  });
  await act(async () => { await view.result.current.visits.record(stamp); });
  expect(view.result.current.list.data?.stamps[0].hasVisited).toBe(true);
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(true);
  return view;
}

async function acknowledgeWithStaleMap() {
  const view = await recordWithActiveViews();
  jest.mocked(fetchStampboxes).mockResolvedValue([{ ...stamp, hasVisited: true }]);
  jest.mocked(fetchMapData).mockRejectedValueOnce(new HttpStatusError(503, 'unavailable'));
  mockOnline = true;
  await view.rerender({});
  await waitFor(() => {
    expect(view.result.current.visits.entries).toHaveLength(0);
    expect(view.result.current.map.isRefetchError).toBe(true);
    expect(view.result.current.list.isSuccess).toBe(true);
  });
  expect(view.result.current.list.data?.stamps[0].hasVisited).toBe(true);
  expect(view.result.current.map.data?.stamps[0].kind).toBe('visited-stamp');
  expect(view.result.current.visits.confirmedByQuery?.size).toBe(1);
  return view;
}

it('keeps an acknowledged visit across another stamp’s update and rollback until a real refetch', async () => {
  const view = await acknowledgeWithStaleMap();
  const key = queryKeys.mapData('alice');
  const before = client.getQueryData<MapData>(key)!;
  const other = { ...before.stamps[0], ID: 'other', hasVisited: true, kind: 'visited-stamp' as const };
  await act(() => { client.setQueryData(key, { ...before, stamps: [{ ...before.stamps[0] }, other] }); });
  await waitFor(() => expect(view.result.current.map.data?.stamps[1]?.hasVisited).toBe(true));
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(true);
  // Rolling back the other stamp must also leave the confirmation intact.
  await act(() => { client.setQueryData(key, before); });
  await waitFor(() => expect(view.result.current.map.data?.stamps).toHaveLength(1));
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(true);
  // A later removal on the server must win, even with structurally identical data.
  jest.mocked(fetchStampboxes).mockResolvedValue([stamp]);
  await act(async () => { await view.result.current.map.refetch(); });
  await waitFor(() => expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(false));
  expect(view.result.current.visits.confirmedByQuery?.size).toBe(0);
  expect(mockSync).toHaveBeenCalledTimes(1);
});

it('lets a manual change to the confirmed stamp supersede the overlay', async () => {
  const view = await acknowledgeWithStaleMap();
  const key = queryKeys.mapData('alice');
  const before = client.getQueryData<MapData>(key)!;
  await act(() => { client.setQueryData(key, { ...before, stamps: [{ ...before.stamps[0], hasVisited: true }] }); });
  expect(view.result.current.visits.confirmedByQuery?.size).toBe(0);
  await act(() => { client.setQueryData(key, before); });
  await waitFor(() => expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(false));
});

it('clears only the deleted visit even when the stale cache already says open', async () => {
  const view = await acknowledgeWithStaleMap();
  const visit = mockSync.mock.calls[0][2];
  await act(() => { view.result.current.visits.clearConfirmation?.('other'); });
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(true);
  await act(() => { view.result.current.visits.clearConfirmation?.(visit.id); });
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(false);
  expect(view.result.current.visits.confirmedByQuery?.size).toBe(0);
});

it.each(['list', 'detail'])('keeps the older visit until the last deletion from %s while map requests fail', async (source) => {
  const view = await recordWithActiveViews();
  await act(async () => { await view.result.current.visits.record(stamp); });
  const [older, newer] = view.result.current.visits.entries;
  jest.mocked(fetchStampboxes).mockResolvedValue([{ ...stamp, hasVisited: true }]);
  jest.mocked(fetchMapData).mockRejectedValue(new HttpStatusError(503, 'unavailable'));
  mockOnline = true;
  await view.rerender({});
  await waitFor(() => expect(view.result.current.visits.entries).toHaveLength(0));
  expect(view.result.current.map.isRefetchError).toBe(true);
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(true);

  async function afterDeletion(id: string, remainingTime?: string) {
    const requests = jest.mocked(fetchMapData).mock.calls.length;
    const hasVisited = Boolean(remainingTime);
    jest.mocked(fetchStampboxes).mockResolvedValue([{ ...stamp, hasVisited }]);
    await act(async () => {
      view.result.current.visits.clearConfirmation?.(id);
      // Only the detail screen also writes the remaining visits into the map cache.
      if (source === 'detail') {
        client.setQueryData<MapData>(queryKeys.mapData('alice'), (data) => data && ({
          ...data, stamps: data.stamps.map((item) => ({
            ...item, hasVisited, visitedAt: remainingTime, kind: hasVisited ? 'visited-stamp' : 'open-stamp',
          })),
        }));
      }
      await invalidateVisitQueries(client);
    });
    expect(fetchMapData).toHaveBeenCalledTimes(requests + 1);
    await waitFor(() => expect(view.result.current.map.isRefetchError).toBe(true));
  }

  await afterDeletion(newer.id, older.visitedAt);
  await waitFor(() => expect(view.result.current.map.data?.stamps[0]).toMatchObject({
    hasVisited: true, kind: 'visited-stamp', visitedAt: older.visitedAt,
  }));
  await afterDeletion(older.id);
  await waitFor(() => expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(false));
  expect(view.result.current.visits.confirmedByQuery?.size).toBe(0);
  expect(mockSync).toHaveBeenCalledTimes(2);
});

it('drops stale map confirmations on account changes without resending the visit', async () => {
  const view = await recordWithActiveViews();
  jest.mocked(fetchMapData).mockRejectedValueOnce(new HttpStatusError(503, 'unavailable'));
  mockOnline = true;
  await view.rerender({});
  await waitFor(() => {
    expect(view.result.current.visits.entries).toHaveLength(0);
    expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(true);
  });
  for (const user of ['bob', 'alice']) {
    mockUser = user;
    await view.rerender({});
    await waitFor(() => {
      expect(view.result.current.visits.canRecord).toBe(true);
      expect(view.result.current.visits.confirmedByQuery?.size).toBe(0);
      expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(false);
    });
  }
  expect(mockSync).toHaveBeenCalledTimes(1);
});

it('keeps a rejected visit available for retry without marking either view visited', async () => {
  const view = await recordWithActiveViews();
  mockSync.mockRejectedValueOnce(new HttpStatusError(400, 'rejected'));
  mockOnline = true;
  await view.rerender({});
  await waitFor(() => expect(view.result.current.visits.entries[0]?.status).toBe('failed'));
  await waitFor(() => expect(jest.mocked(triggerHaptic).mock.calls).toEqual([['error']]));
  expect(view.result.current.list.data?.stamps[0].hasVisited).toBe(false);
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(false);
  expect(mockSync).toHaveBeenCalledTimes(1);
});

it('keeps the booklet chosen offline and confirms only stamps of the primary booklet', async () => {
  const confirmation = jest.fn();
  const unsubscribe = subscribeStampingSuccess(confirmation);
  client.setQueryData(queryKeys.stampBooklets('alice'), [{ ID: 'first', isPrimary: true }, { ID: 'second', isPrimary: false }]);
  const view = await renderHook(useOfflineVisits, { wrapper });
  await waitFor(() => expect(view.result.current.canRecord).toBe(true));
  await act(async () => {
    await view.result.current.record(stamp, 'second');
    await view.result.current.record(stamp);
  });
  const [other, primary] = view.result.current.entries;
  expect(other).toMatchObject({ bookletId: 'second', otherBooklet: true });
  expect(primary).toMatchObject({ bookletId: 'first' });
  expect(primary.otherBooklet).toBeUndefined();
  // Another device may change the primary booklet before the upload.
  client.setQueryData(queryKeys.stampBooklets('alice'), [{ ID: 'second', isPrimary: true }, { ID: 'first', isPrimary: false }]);
  mockOnline = true; await view.rerender({});
  await waitFor(() => expect(view.result.current.entries).toHaveLength(0));
  expect(mockSync.mock.calls.map(([, , entry]) => entry.bookletId)).toEqual(['second', 'first']);
  await waitFor(() => expect(confirmation).toHaveBeenCalledWith({ owner: 'alice', visitIds: [primary.id] }));
  unsubscribe();
});

it('uploads all visits before reloading once and keeps them visible while the reload hangs', async () => {
  const view = await recordWithActiveViews();
  await act(async () => { await view.result.current.visits.record({ ...stamp, ID: 'second' }); });
  jest.mocked(fetchStampboxes).mockClear();
  let finish!: (stamps: Stampbox[]) => void;
  jest.mocked(fetchStampboxes).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  mockOnline = true;
  await view.rerender({});
  await waitFor(() => expect(view.result.current.visits.entries).toHaveLength(0));
  expect(mockSync).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(fetchStampboxes).toHaveBeenCalledTimes(1));
  expect(view.result.current.list.data?.stamps[0].hasVisited).toBe(true);
  expect(view.result.current.map.data?.stamps[0].hasVisited).toBe(true);
  // Afterwards the server decides again.
  await act(async () => { finish([stamp]); });
  await waitFor(() => expect(view.result.current.visits.uploaded).toHaveLength(0));
  expect(view.result.current.list.data?.stamps[0].hasVisited).toBe(false);
});

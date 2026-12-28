import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { AppState } from 'react-native';

import { createStampings, deleteStampings, HttpStatusError, syncOfflineStamping, type StampBooklet, type Stampbox, type VisitStamping } from '@/lib/api';
import { NativeOfflineVisitsProvider } from '@/lib/native-offline-visits';
import { useBookletVisitsQuery } from '@/lib/queries';
import { useOfflineVisits } from '@/lib/offline-visits';
import { quickVisitTime, REMOVAL_DELAY_MS, useQuickBookletStamps } from '@/lib/quick-booklet-stamps';
import { subscribeStampingSuccess } from '@/lib/stamping-feedback';

let mockOnline = true; let mockNumber = 0;
/** What the server has stored, by visit ID. */
const mockServer = new Map<string, VisitStamping & { booklet_ID?: string }>();
const mockFetchVisits = jest.fn(async () => [...mockServer.values()]);
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: 'token', isAuthenticated: true, canPerformWrites: mockOnline, getValidAccessToken: async () => 'token', logout: jest.fn() }),
  useIdTokenClaims: () => ({ sub: 'alice' }),
}));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn() }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOnline: mockOnline }) }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://backend.test' } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `11111111-1111-4111-8111-${String(++mockNumber).padStart(12, '0')}` }));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  createStampings: jest.fn(), deleteStampings: jest.fn(), syncOfflineStamping: jest.fn(), fetchBookletVisits: () => mockFetchVisits(),
}));

const stamp = (n: number) => ({ ID: `stamp-${n}`, number: String(n), name: `Stelle ${n}` }) as Stampbox;
const booklet = { ID: 'second', name: 'Zweites', isPrimary: false, visitedCount: 0, totalCount: 222 } as StampBooklet;
const old = { ID: 'old-visit', stamp_ID: 'stamp-5', visitedAt: '2021-05-03T08:15:00.000Z', booklet_ID: 'second' };
const notify = jest.fn();
let client: QueryClient;
/** False once the booklet is left. The provider belongs to the app and stays. */
let onScreen = true;

function wrapper({ children }: React.PropsWithChildren) {
  return <QueryClientProvider client={client}><NativeOfflineVisitsProvider>{onScreen ? children : null}</NativeOfflineVisitsProvider></QueryClientProvider>;
}
async function open(target = booklet) {
  const view = await renderHook(({ shown }: { shown: boolean }) => {
    const visits = useBookletVisitsQuery(target.ID).data;
    return { overview: useQuickBookletStamps(shown ? target : undefined, visits, notify), queue: useOfflineVisits() };
  }, { wrapper, initialProps: { shown: true } });
  await act(async () => { await jest.advanceTimersByTimeAsync(10); });
  expect(view.result.current.overview.ready).toBe(true);
  mockFetchVisits.mockClear();
  const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
  const tap = (n: number, day: Date | null = null) => view.result.current.overview.toggle([stamp(n)], day);
  const shown = () => view.result.current.overview.visits!.map((visit) => visit.stamp_ID).sort();
  const leave = async () => { onScreen = false; await view.rerender({ shown: true }); };
  return { view, wait, tap, shown, leave };
}
const saved = () => [...mockServer.values()].map((visit) => visit.stamp_ID).sort();

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
  jest.setSystemTime(new Date('2026-12-28T10:00:00.000Z'));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  mockOnline = true; onScreen = true; mockNumber = 0; mockServer.clear(); jest.clearAllMocks(); await AsyncStorage.clear();
  jest.mocked(createStampings).mockImplementation(async (_, visits) => {
    if (visits.some((visit) => mockServer.has(visit.id))) throw new HttpStatusError(400, 'exists');
    for (const visit of visits) mockServer.set(visit.id, { ID: visit.id, stamp_ID: visit.stampId, visitedAt: visit.visitedAt, booklet_ID: visit.bookletId });
  });
  // Like the server: a repeated ID is recognized and not saved twice.
  jest.mocked(syncOfflineStamping).mockImplementation(async (_, __, visit) => {
    mockServer.set(visit.id, { ID: visit.id, stamp_ID: visit.stamp.ID, visitedAt: visit.visitedAt, booklet_ID: visit.bookletId });
  });
  jest.mocked(deleteStampings).mockImplementation(async (_, ids) => { ids.forEach((id) => mockServer.delete(id)); return []; });
});
afterEach(() => { client.clear(); jest.useRealTimers(); });

it('shows many quick taps at once, saves them in one request and reloads once', async () => {
  const { tap, wait, shown } = await open();
  await act(async () => { for (let n = 1; n <= 12; n++) tap(n); });
  expect(shown()).toHaveLength(12);
  await wait(1500);
  expect(createStampings).toHaveBeenCalledTimes(1);
  expect(syncOfflineStamping).not.toHaveBeenCalled();
  expect(mockFetchVisits).not.toHaveBeenCalled();
  expect(shown()).toHaveLength(12);
  await wait(3500);
  expect(mockFetchVisits).toHaveBeenCalledTimes(1);
  expect(saved()).toHaveLength(12);
  expect(shown()).toHaveLength(12);
  expect([...mockServer.values()].every((visit) => visit.booklet_ID === 'second')).toBe(true);
});

it('sends nothing for a stamp taken back before the upload, and never two for a double tap', async () => {
  const { tap, wait, shown } = await open();
  await act(async () => { tap(1); tap(1); tap(2); tap(2); tap(2); });
  expect(shown()).toEqual(['stamp-2']);
  await wait(10_000);
  expect(saved()).toEqual(['stamp-2']);
  expect(deleteStampings).not.toHaveBeenCalled();
});

it('deletes a stamp that is taken back while its upload is running', async () => {
  const { tap, wait, shown } = await open();
  let finish!: () => void;
  jest.mocked(syncOfflineStamping).mockImplementationOnce(async (_, __, visit) => {
    await new Promise<void>((resolve) => { finish = resolve; });
    mockServer.set(visit.id, { ID: visit.id, stamp_ID: visit.stamp.ID, visitedAt: visit.visitedAt });
  });
  await act(async () => { tap(1); });
  await wait(1300);
  await act(async () => { tap(1); tap(3); });
  expect(shown()).toEqual(['stamp-3']);
  await act(async () => { finish(); });
  await wait(REMOVAL_DELAY_MS + 5000);
  expect(saved()).toEqual(['stamp-3']);
  expect(shown()).toEqual(['stamp-3']);
});

it('leaves an older visit untouched on the server when the removal is undone in time', async () => {
  mockServer.set(old.ID, old);
  const { view, tap, wait, shown } = await open();
  await act(async () => { tap(5); });
  expect(shown()).toEqual([]);
  expect(view.result.current.overview.undoable).toHaveLength(1);
  await wait(REMOVAL_DELAY_MS - 1000);
  await act(async () => { view.result.current.overview.restore(view.result.current.overview.undoable[0]); });
  expect(shown()).toEqual(['stamp-5']);
  await wait(20_000);
  expect(deleteStampings).not.toHaveBeenCalled();
  expect(createStampings).not.toHaveBeenCalled();
  expect(mockServer.get(old.ID)).toEqual(old);
});

it('restores the old date after the visit was deleted, also by tapping the field again', async () => {
  mockServer.set(old.ID, old);
  const { tap, wait, shown } = await open();
  await act(async () => { tap(5); });
  await wait(REMOVAL_DELAY_MS + 5000);
  expect(saved()).toEqual([]);
  await act(async () => { tap(5, new Date(2024, 0, 1)); });
  expect(shown()).toEqual(['stamp-5']);
  await wait(6000);
  expect([...mockServer.values()]).toEqual([old]);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('3. Mai 2021'));
});

it('brings the stamp back and says so when the server cannot delete it', async () => {
  mockServer.set(old.ID, old);
  jest.mocked(deleteStampings).mockResolvedValueOnce([old.ID]);
  const { tap, wait, shown } = await open();
  await act(async () => { tap(5); });
  expect(shown()).toEqual([]);
  await wait(REMOVAL_DELAY_MS + 100);
  expect(shown()).toEqual(['stamp-5']);
  expect(notify).toHaveBeenCalledWith('Nr. 5 konnte nicht entfernt werden.');
});

it('brings back only the stamps the server refuses to delete', async () => {
  const other = { ...old, ID: 'other-visit', stamp_ID: 'stamp-6' };
  mockServer.set(old.ID, old); mockServer.set(other.ID, other);
  jest.mocked(deleteStampings).mockImplementationOnce(async () => { mockServer.delete(old.ID); return [other.ID]; });
  const { tap, wait, shown } = await open();
  await act(async () => { tap(5); tap(6); });
  await wait(REMOVAL_DELAY_MS + 5000);
  expect(shown()).toEqual(['stamp-6']);
  expect(notify).toHaveBeenCalledWith('Nr. 6 konnte nicht entfernt werden.');
});

it('repeats a removal whose answer got lost instead of claiming the stamp is still there', async () => {
  mockServer.set(old.ID, old);
  jest.mocked(deleteStampings).mockRejectedValueOnce(new TypeError('Network request failed'));
  const { tap, wait, shown } = await open();
  await act(async () => { tap(5); });
  await wait(REMOVAL_DELAY_MS + 100);
  expect(shown()).toEqual([]);
  await wait(20_000);
  expect(deleteStampings).toHaveBeenCalledTimes(2);
  expect(saved()).toEqual([]);
  expect(shown()).toEqual([]);
  expect(notify).not.toHaveBeenCalled();
});

it('still knows a saved stamp when reloading fails, so the next tap removes it', async () => {
  const { tap, wait, shown } = await open();
  mockFetchVisits.mockRejectedValue(new TypeError('Network request failed'));
  await act(async () => { tap(1); });
  await wait(6000);
  expect(shown()).toEqual(['stamp-1']);
  await act(async () => { tap(1); });
  await wait(REMOVAL_DELAY_MS + 1000);
  expect(saved()).toEqual([]);
  expect(createStampings).not.toHaveBeenCalled();
  expect(syncOfflineStamping).toHaveBeenCalledTimes(1);
  mockFetchVisits.mockImplementation(async () => [...mockServer.values()]);
});

it('finds the visit of a moved number at either place and restores it there', async () => {
  mockServer.set(old.ID, old);
  const { view, wait, shown } = await open();
  const places = [stamp(99), stamp(5)];
  await act(async () => { view.result.current.overview.toggle(places, null); });
  expect(shown()).toEqual([]);
  await wait(REMOVAL_DELAY_MS + 5000);
  await act(async () => { view.result.current.overview.toggle(places, null); });
  await wait(6000);
  expect([...mockServer.values()]).toEqual([old]);
});

it('uses the same visit when a stamp is taken back and set again before the deletion', async () => {
  const { tap, wait, shown } = await open();
  await act(async () => { tap(1); });
  await wait(6000);
  const [visit] = mockServer.values();
  await act(async () => { tap(1); });
  await wait(1000);
  await act(async () => { tap(1); });
  await wait(10_000);
  expect([...mockServer.values()]).toEqual([visit]);
  expect(shown()).toEqual(['stamp-1']);
  expect(deleteStampings).not.toHaveBeenCalled();
  // Another chosen day means a new visit.
  await act(async () => { tap(1); tap(1, new Date(2020, 4, 1)); });
  await wait(10_000);
  expect([...mockServer.values()].map((item) => item.visitedAt?.slice(0, 10))).toEqual(['2020-05-01']);
});

it('takes back a possibly saved stamp after a restart only online, one never sent also offline', async () => {
  jest.mocked(syncOfflineStamping).mockImplementationOnce(async (_, __, visit) => {
    mockServer.set(visit.id, { ID: visit.id, stamp_ID: visit.stamp.ID, visitedAt: visit.visitedAt });
    await new Promise(() => undefined);
  });
  const first = await open();
  await act(async () => { first.tap(1); });
  await first.wait(1300);
  await first.view.unmount();
  expect(saved()).toEqual(['stamp-1']);
  mockOnline = false;
  const second = await open();
  await act(async () => { second.tap(1); second.tap(2); });
  await second.wait(100);
  expect(second.shown()).toEqual(['stamp-1', 'stamp-2']);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('Internetverbindung'));
  await second.view.unmount();
  const { view, tap, wait, shown } = await open();
  await act(async () => { tap(2); });
  await wait(100);
  expect(shown()).toEqual(['stamp-1']);
  mockOnline = true;
  await view.rerender({ shown: true });
  await act(async () => { tap(1); });
  await wait(REMOVAL_DELAY_MS + 5000);
  expect(saved()).toEqual([]);
  expect(shown()).toEqual([]);
});

it.each(['left', 'put into the background'])('deletes a stamp taken back during its upload when the booklet is %s', async (way) => {
  let finish!: () => void;
  jest.mocked(syncOfflineStamping).mockImplementationOnce(async (_, __, visit) => {
    await new Promise<void>((resolve) => { finish = resolve; });
    mockServer.set(visit.id, { ID: visit.id, stamp_ID: visit.stamp.ID, visitedAt: visit.visitedAt });
  });
  const events: unknown[] = [];
  const unsubscribe = subscribeStampingSuccess((event) => events.push(event));
  const { tap, wait, leave } = await open({ ...booklet, isPrimary: true });
  await act(async () => { tap(1); });
  await wait(1300);
  await act(async () => { tap(1); });
  if (way === 'left') await leave();
  else await act(async () => { jest.mocked(AppState.addEventListener).mock.calls.forEach(([type, listener]) => { if (type === 'change') listener('background'); }); });
  await act(async () => { finish(); });
  await wait(100);
  expect(saved()).toEqual([]);
  expect(events).toEqual([]);
  unsubscribe();
});

it('rolls back only the stamp the server rejects', async () => {
  jest.mocked(createStampings).mockRejectedValueOnce(new HttpStatusError(404, 'unknown stamp'));
  jest.mocked(syncOfflineStamping).mockRejectedValueOnce(new HttpStatusError(404, 'unknown stamp'));
  const { tap, wait, shown } = await open();
  await act(async () => { tap(1); tap(2); });
  expect(shown()).toEqual(['stamp-1', 'stamp-2']);
  await wait(6000);
  expect(shown()).toEqual(['stamp-2']);
  expect(saved()).toEqual(['stamp-2']);
  expect(notify).toHaveBeenCalledWith('Nr. 1 konnte nicht gestempelt werden.');
});

it('neither loses nor doubles stamps when the answer gets lost', async () => {
  jest.mocked(createStampings).mockImplementationOnce(async (_, visits) => {
    for (const visit of visits) mockServer.set(visit.id, { ID: visit.id, stamp_ID: visit.stampId, visitedAt: visit.visitedAt });
    throw new TypeError('Network request failed');
  });
  const { tap, wait, shown } = await open();
  await act(async () => { tap(1); tap(2); });
  await wait(2000);
  expect(shown()).toEqual(['stamp-1', 'stamp-2']);
  await wait(35_000);
  expect(saved()).toEqual(['stamp-1', 'stamp-2']);
  expect(shown()).toEqual(['stamp-1', 'stamp-2']);
});

it('never removes one of several visits', async () => {
  mockServer.set(old.ID, old);
  mockServer.set('second-visit', { ...old, ID: 'second-visit', visitedAt: '2023-05-03T08:15:00.000Z' });
  const { tap, wait, shown } = await open();
  await act(async () => { expect(tap(5)).toBe('repeated'); });
  await wait(20_000);
  expect(shown()).toEqual(['stamp-5', 'stamp-5']);
  expect(deleteStampings).not.toHaveBeenCalled();
});

it('keeps stamps set offline and uploads them later, but removes saved ones only online', async () => {
  mockServer.set(old.ID, old);
  const { view, tap, wait, shown } = await open();
  mockOnline = false;
  await view.rerender({ shown: true });
  await act(async () => { tap(1); tap(2); tap(5); });
  await act(async () => { tap(2); });
  expect(shown()).toEqual(['stamp-1', 'stamp-5']);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('Internetverbindung'));
  await wait(60_000);
  expect(saved()).toEqual(['stamp-5']);
  mockOnline = true;
  await view.rerender({ shown: true });
  await wait(6000);
  expect(saved()).toEqual(['stamp-1', 'stamp-5']);
});

it('finishes at once when the booklet is left and reports badges in a single message', async () => {
  const events: unknown[] = [];
  const unsubscribe = subscribeStampingSuccess((event) => events.push(event));
  mockServer.set(old.ID, old);
  const { tap, wait, leave } = await open({ ...booklet, isPrimary: true });
  await act(async () => { tap(1); });
  await wait(6000);
  await act(async () => { tap(2); tap(5); });
  expect(events).toEqual([]);
  await leave();
  await wait(100);
  expect(saved()).toEqual(['stamp-1', 'stamp-2']);
  expect(deleteStampings).toHaveBeenCalledWith('token', [old.ID]);
  expect(events).toEqual([{ owner: 'alice', visitIds: [expect.any(String), expect.any(String)], badgesOnly: true }]);
  unsubscribe();
});

it('keeps the time of day on a chosen day and never lies in the future', () => {
  const now = new Date(2026, 11, 28, 15, 30);
  expect(new Date(quickVisitTime(new Date(2019, 6, 4), now))).toEqual(new Date(2019, 6, 4, 15, 30));
  expect(quickVisitTime(null, now)).toBe(now.toISOString());
  expect(quickVisitTime(new Date(2027, 0, 1), now)).toBe(now.toISOString());
});

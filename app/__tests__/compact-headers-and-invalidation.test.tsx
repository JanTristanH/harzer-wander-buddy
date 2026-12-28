import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import { fetchAppAnnouncement, fetchServerInfo, syncOfflineStamping } from '@/lib/api';
import { useBadgeAlbum } from '@/lib/badges';
import { odataEtagCache } from '@/lib/odata-etag-cache';
import { queryClient as appQueryClient, TAB_QUERY_STALE_TIME } from '@/lib/query-client';
import {
  invalidateStampNoteQueries,
  invalidateVisitQueries,
  VISIT_AFFECTED_QUERY_ROOTS,
} from '@/lib/query-invalidation';

jest.mock('@/lib/config', () => ({
  appConfig: {
    backendUrl: 'https://example.test',
    authMode: 'sso',
  },
}));

const mockFocusCallbacks: (() => void)[] = [];
jest.mock('expo-router', () => {
  const ReactActual = require('react') as typeof import('react');
  return {
    useFocusEffect: (callback: () => void) => {
      ReactActual.useEffect(() => {
        mockFocusCallbacks.push(callback);
        callback();
        return () => {
          const index = mockFocusCallbacks.indexOf(callback);
          if (index >= 0) {
            mockFocusCallbacks.splice(index, 1);
          }
        };
      }, [callback]);
    },
  };
});

const mockAuthState = {
  isAuthenticated: true,
  accessToken: 'badge-token',
};
jest.mock('@/lib/auth', () => ({
  useAuth: () => mockAuthState,
  useIdTokenClaims: () => ({ sub: 'user-1' }),
}));

jest.mock('@/lib/queries', () => ({
  useAuthorizedRequest: () => (run: (token: string) => Promise<unknown>) => run('badge-token'),
}));

function mockJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: jest.fn(async () => body),
    text: jest.fn(async () => (body === undefined ? '' : JSON.stringify(body))),
  } as unknown as Response;
}

describe('Compact OData headers', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    odataEtagCache.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    odataEtagCache.clear();
    jest.restoreAllMocks();
  });

  it('sends odata.metadata=none and omit-values=nulls on authenticated and public OData reads', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse({ version: '2.9.0', serverTime: 't1' }))
      .mockResolvedValueOnce(mockJsonResponse({ value: [] }));
    global.fetch = fetchMock as typeof fetch;

    await fetchServerInfo('token-1');
    await fetchAppAnnouncement();

    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      Accept: 'application/json;odata.metadata=none',
      Prefer: 'omit-values=nulls',
      Authorization: 'Bearer token-1',
    });
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({
      Accept: 'application/json;odata.metadata=none',
      Prefer: 'omit-values=nulls',
    });
  });

  it('requests Prefer: return=minimal on offline stamping sync and handles 204', async () => {
    const fetchMock = jest.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      mockJsonResponse(undefined, 204)
    );
    global.fetch = fetchMock as typeof fetch;

    await syncOfflineStamping('token-1', 'user-1', {
      id: '11111111-1111-4111-8111-111111111111',
      stamp: { ID: 'stamp-1' },
      visitedAt: '2026-10-20T08:00:00.000Z',
    });

    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      Prefer: 'return=minimal',
    });
  });
});

describe('Scoped query invalidation helpers', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  function createAppDefaultQueryClient() {
    return new QueryClient({
      defaultOptions: {
        queries: {
          ...appQueryClient.getDefaultOptions().queries,
          retry: false,
        },
      },
    });
  }

  it('invalidateVisitQueries marks inactive visit-affected queries (including themeCatalog) stale without evicting cached data, refetches active ones, and preserves static caches', async () => {
    const queryClient = createAppDefaultQueryClient();
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
    const removeSpy = jest.spyOn(queryClient, 'removeQueries');

    const visitKeys: readonly (readonly unknown[])[] = [
      ['stamps-overview', 'alice', 'alice'],
      ['stamps-overview-by-filter', 'alice', 'validToday', 'alice'],
      ['admin-stamps-overview', 'alice', 'all'],
      ['map-data', 'alice', 'alice'],
      ['stamp-detail', 'alice', 'stamp-1', 'alice'],
      ['profile-overview', 'alice'],
      ['user-profile-overview', 'alice', 'bob'],
      ['friends-overview', 'alice'],
      ['tours-overview', 'alice', 'alice'],
      ['tour-detail', 'alice', 'tour-1', 'alice'],
      ['badgeAlbum', 'alice', 'alice'],
      ['badge-stamps', 'alice', 's1,s2'],
      ['themeCatalog', 'alice'],
      ['stamp-booklets', 'alice', 'alice'],
      ['booklet-visits', 'alice', 'booklet-1'],
      ['stamp-visits-by-booklet', 'alice', 'stamp-1'],
    ];

    const preservedKeys: readonly (readonly unknown[])[] = [
      ['parking-detail', 'alice', 'park-1'],
      ['points-of-interest', 'alice'],
      ['route-to-stamp-from-position', 'alice', 'stamp-1', '51.80,10.61'],
      ['route-to-stamp-last-position', 'alice', 'stamp-1'],
      ['tour-suggestions', 'alice'],
      ['app-announcement'],
      ['serverInfo'],
      ['pendingNoticeCount', 'alice'],
      ['admin-notices'],
      ['current-user-profile', 'alice'],
    ];

    for (const key of [...visitKeys, ...preservedKeys]) {
      queryClient.setQueryData(key, { ok: true });
    }

    // Keep overview and an open theme booklet active while the rest remain inactive.
    const activeVisitKey = visitKeys[0];
    const activeThemeKey = visitKeys[visitKeys.length - 1];
    const activeFetch = jest.fn(async () => ({ ok: 'fresh' }));
    const activeThemeFetch = jest.fn(async () => ({ ok: 'fresh-booklet' }));
    const activeObserver = new QueryObserver(queryClient, {
      queryKey: activeVisitKey,
      queryFn: activeFetch,
    });
    const activeThemeObserver = new QueryObserver(queryClient, {
      queryKey: activeThemeKey,
      queryFn: activeThemeFetch,
    });
    const unsubscribeActive = activeObserver.subscribe(() => {});
    const unsubscribeTheme = activeThemeObserver.subscribe(() => {});

    await invalidateVisitQueries(queryClient);

    expect(removeSpy).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(VISIT_AFFECTED_QUERY_ROOTS.size).toBe(visitKeys.length);

    // Active visit queries (including open theme booklet) refetched in place.
    expect(activeFetch).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(activeVisitKey)).toEqual({ ok: 'fresh' });
    expect(activeThemeFetch).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(activeThemeKey)).toEqual({ ok: 'fresh-booklet' });

    // Inactive visit queries retain cached snapshots (for offline use) while marked stale.
    for (const key of visitKeys.slice(1, -1)) {
      expect(queryClient.getQueryData(key)).toEqual({ ok: true });
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }

    // Static/reference queries were neither evicted nor invalidated.
    for (const key of preservedKeys) {
      expect(queryClient.getQueryData(key)).toEqual({ ok: true });
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }

    unsubscribeActive();
    unsubscribeTheme();
    queryClient.clear();
  });

  it('refetches inactive tour-detail, user-profile-overview, admin-stamps-overview, and themeCatalog on online remount while preserving offline cached data on discard/upload', async () => {
    const queryClient = createAppDefaultQueryClient();
    queryClient.mount();
    expect(queryClient.getDefaultOptions().queries?.staleTime).toBe(TAB_QUERY_STALE_TIME);
    expect(queryClient.getDefaultOptions().queries?.refetchOnMount).toBe(true);

    const cases: { key: readonly unknown[]; fetchFn: jest.Mock }[] = [
      { key: ['tour-detail', 'alice', 'tour-1', 'alice'], fetchFn: jest.fn() },
      { key: ['user-profile-overview', 'alice', 'bob'], fetchFn: jest.fn() },
      { key: ['admin-stamps-overview', 'alice', 'all'], fetchFn: jest.fn() },
      { key: ['themeCatalog', 'alice'], fetchFn: jest.fn() },
    ];
    const staticFetch = jest.fn(async () => ({ version: 1 }));
    const staticKey = ['parking-detail', 'alice', 'park-1'] as const;

    try {
      // 1. Mount each screen to populate the cache, then leave (inactive).
      for (const entry of cases) {
        entry.fetchFn.mockResolvedValueOnce({ version: 1 }).mockResolvedValueOnce({ version: 2 });
        const observer = new QueryObserver(queryClient, {
          queryKey: entry.key,
          queryFn: entry.fetchFn,
        });
        const unsub = observer.subscribe(() => {});
        await waitFor(() => {
          expect(queryClient.getQueryData(entry.key)).toEqual({ version: 1 });
        });
        unsub();
      }
      const staticObs = new QueryObserver(queryClient, {
        queryKey: staticKey,
        queryFn: staticFetch,
      });
      const unsubStatic = staticObs.subscribe(() => {});
      await waitFor(() => {
        expect(queryClient.getQueryData(staticKey)).toEqual({ version: 1 });
      });
      unsubStatic();

      // 2. Stamp / discard / upload while those queries are inactive.
      await invalidateVisitQueries(queryClient);

      // Zero background wire fetches should occur while those screens are still offscreen.
      for (const entry of cases) {
        expect(entry.fetchFn).toHaveBeenCalledTimes(1);
      }

      // 3. Reopening an inactive screen while OFFLINE must preserve cached data with a paused fetch.
      onlineManager.setOnline(false);
      const offlineTourObserver = new QueryObserver(queryClient, {
        queryKey: cases[0].key,
        queryFn: cases[0].fetchFn,
      });
      const unsubOffline = offlineTourObserver.subscribe(() => {});
      expect(offlineTourObserver.getCurrentResult().data).toEqual({ version: 1 });
      expect(offlineTourObserver.getCurrentResult().fetchStatus).toBe('paused');
      expect(cases[0].fetchFn).toHaveBeenCalledTimes(1);
      unsubOffline();

      // 4. Reopening each screen while ONLINE fetches version 2.
      onlineManager.setOnline(true);
      for (const entry of cases) {
        const remountObserver = new QueryObserver(queryClient, {
          queryKey: entry.key,
          queryFn: entry.fetchFn,
        });
        const unsub = remountObserver.subscribe(() => {});
        await waitFor(() => {
          expect(queryClient.getQueryData(entry.key)).toEqual({ version: 2 });
        });
        expect(entry.fetchFn).toHaveBeenCalledTimes(2);
        unsub();
      }

      // 5. Static query stays cached and makes zero extra requests on remount under staleTime: Infinity.
      const remountStatic = new QueryObserver(queryClient, {
        queryKey: staticKey,
        queryFn: staticFetch,
      });
      const unsubStatic2 = remountStatic.subscribe(() => {});
      expect(queryClient.getQueryData(staticKey)).toEqual({ version: 1 });
      expect(staticFetch).toHaveBeenCalledTimes(1);
      unsubStatic2();
    } finally {
      queryClient.unmount();
      queryClient.clear();
    }
  });

  it('invalidateStampNoteQueries preserves inactive stamp-detail cache with acknowledged offline note for offline reopen', async () => {
    const queryClient = createAppDefaultQueryClient();
    const matchingActive = ['stamp-detail', 'alice', 'stamp-1', 'alice'];
    const matchingInactive = ['stamp-detail', 'alice', 'stamp-1', 'alice,bob'];
    const otherStamp = ['stamp-detail', 'alice', 'stamp-2', 'alice'];
    const otherOwner = ['stamp-detail', 'bob', 'stamp-1', 'bob'];
    const overview = ['stamps-overview', 'alice', 'alice'];

    queryClient.setQueryData(matchingActive, { stamp: { ID: 'stamp-1' }, myNote: { note: 'old' } });
    queryClient.setQueryData(matchingInactive, { stamp: { ID: 'stamp-1' }, myNote: { note: 'old' } });
    queryClient.setQueryData(otherStamp, { stamp: { ID: 'stamp-2' }, myNote: null });
    queryClient.setQueryData(otherOwner, { stamp: { ID: 'stamp-1' }, myNote: null });
    queryClient.setQueryData(overview, { ok: true });

    const acknowledgedNote = { ID: 'note-1', stamp_ID: 'stamp-1', note: 'synced offline note' };
    const activeFetch = jest.fn(async () => ({
      stamp: { ID: 'stamp-1' },
      myNote: acknowledgedNote,
    }));
    const activeObserver = new QueryObserver(queryClient, {
      queryKey: matchingActive,
      queryFn: activeFetch,
    });
    const unsub = activeObserver.subscribe(() => {});

    // Mirrors offline-notes.tsx: apply server acknowledgement before invalidating.
    queryClient.setQueriesData<{ stamp: { ID: string }; myNote: unknown }>(
      {
        predicate: (q) =>
          q.queryKey[0] === 'stamp-detail' && q.queryKey[1] === 'alice' && q.queryKey[2] === 'stamp-1',
      },
      (detail) => (detail ? { ...detail, myNote: acknowledgedNote } : detail)
    );
    await invalidateStampNoteQueries(queryClient, 'alice', 'stamp-1');

    expect(activeFetch).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(matchingActive)).toEqual({
      stamp: { ID: 'stamp-1' },
      myNote: acknowledgedNote,
    });
    expect(queryClient.getQueryData(matchingInactive)).toEqual({
      stamp: { ID: 'stamp-1' },
      myNote: acknowledgedNote,
    });
    expect(queryClient.getQueryState(matchingInactive)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(otherStamp)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(otherOwner)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(overview)?.isInvalidated).toBe(false);

    // Reopening the closed stamp detail while offline still shows the acknowledged note.
    onlineManager.setOnline(false);
    const inactiveFetch = jest.fn(async () => ({ stamp: { ID: 'stamp-1' }, myNote: acknowledgedNote }));
    const offlineObserver = new QueryObserver(queryClient, {
      queryKey: matchingInactive,
      queryFn: inactiveFetch,
    });
    const unsubOffline = offlineObserver.subscribe(() => {});
    expect(offlineObserver.getCurrentResult().data).toEqual({
      stamp: { ID: 'stamp-1' },
      myNote: acknowledgedNote,
    });
    expect(offlineObserver.getCurrentResult().fetchStatus).toBe('paused');
    expect(inactiveFetch).not.toHaveBeenCalled();

    unsubOffline();
    unsub();
    await queryClient.cancelQueries();
    onlineManager.setOnline(true);
    queryClient.clear();
  });
});

describe('useBadgeAlbum mount/focus deduplication', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockFocusCallbacks.length = 0;
    odataEtagCache.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    odataEtagCache.clear();
    jest.restoreAllMocks();
  });

  it('does not trigger a duplicate focus refetch while a mount fetch is in flight with cached data', async () => {
    let resolveFirstFetch!: (res: Response) => void;
    const firstFetchPromise = new Promise<Response>((resolve) => {
      resolveFirstFetch = resolve;
    });

    const fetchMock = jest
      .fn()
      .mockReturnValueOnce(firstFetchPromise)
      .mockResolvedValueOnce(
        mockJsonResponse({ value: JSON.stringify({ entries: [], progress: [] }) })
      );
    global.fetch = fetchMock as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    // Seed an existing cached album so the previous unconditional focus refetch
    // would cancel/duplicate the in-flight mount refetch.
    queryClient.setQueryData(['badgeAlbum', 'user-1', 'user-1'], { entries: [], progress: [] });

    let latestStatus = '';
    function Probe() {
      const q = useBadgeAlbum();
      latestStatus = `${q.status}:${q.fetchStatus}`;
      return null;
    }

    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>
    );

    // Mount fetch is still in flight when useFocusEffect runs on mount;
    // must still be exactly ONE request.
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(latestStatus).toBe('success:fetching');
    });

    // Even an extra focus callback while the mount fetch is still in flight is deduped.
    expect(mockFocusCallbacks.length).toBeGreaterThan(0);
    await act(async () => {
      mockFocusCallbacks[mockFocusCallbacks.length - 1]();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Resolve the in-flight mount fetch.
    await act(async () => {
      resolveFirstFetch(
        mockJsonResponse({ value: JSON.stringify({ entries: [], progress: [] }) })
      );
      await firstFetchPromise;
    });

    await waitFor(() => {
      expect(latestStatus).toBe('success:idle');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Subsequent screen re-focus after idle triggers a fresh fetch.
    await act(async () => {
      mockFocusCallbacks[mockFocusCallbacks.length - 1]();
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    await await screen.unmount();
    queryClient.clear();
  });

  it('reuses an in-flight invalidation fetch when focus fires before React re-renders', async () => {
    let resolveInvalidatedFetch!: (res: Response) => void;
    const invalidatedFetchPromise = new Promise<Response>((resolve) => {
      resolveInvalidatedFetch = resolve;
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse({ value: JSON.stringify({ entries: [], progress: [] }) })
      )
      .mockReturnValueOnce(invalidatedFetchPromise);
    global.fetch = fetchMock as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    let latestStatus = '';
    function Probe() {
      const q = useBadgeAlbum();
      latestStatus = `${q.status}:${q.fetchStatus}`;
      return null;
    }

    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>
    );

    // Wait for initial load to settle to idle.
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(latestStatus).toBe('success:idle');
    });

    // Invalidate badgeAlbum and fire focus immediately in the same act before
    // React can observe and publish the fetching state.
    await act(async () => {
      const invalidatePromise = queryClient.invalidateQueries({ queryKey: ['badgeAlbum'] });
      mockFocusCallbacks[mockFocusCallbacks.length - 1]();
      resolveInvalidatedFetch(
        mockJsonResponse({ value: JSON.stringify({ entries: [], progress: [] }) })
      );
      await invalidatePromise;
    });

    await waitFor(() => {
      expect(latestStatus).toBe('success:idle');
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await await screen.unmount();
    queryClient.clear();
  });
});

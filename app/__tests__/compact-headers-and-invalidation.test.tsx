import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import { fetchAppAnnouncement, fetchServerInfo, syncOfflineStamping } from '@/lib/api';
import { useBadgeAlbum } from '@/lib/badges';
import { odataEtagCache } from '@/lib/odata-etag-cache';
import { TAB_QUERY_STALE_TIME } from '@/lib/query-client';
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
  it('invalidateVisitQueries evicts inactive visit-affected queries, invalidates active ones, and preserves static caches', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: TAB_QUERY_STALE_TIME, refetchOnMount: false } },
    });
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
      ['themeCatalog', 'alice'],
      ['current-user-profile', 'alice'],
    ];

    for (const key of [...visitKeys, ...preservedKeys]) {
      queryClient.setQueryData(key, { ok: true });
    }

    // Keep one visit query active (mounted) while the rest remain inactive.
    const activeVisitKey = visitKeys[0];
    const activeFetch = jest.fn(async () => ({ ok: 'fresh' }));
    const activeObserver = new QueryObserver(queryClient, {
      queryKey: activeVisitKey,
      queryFn: activeFetch,
    });
    const unsubscribeActive = activeObserver.subscribe(() => {});

    await invalidateVisitQueries(queryClient);

    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(VISIT_AFFECTED_QUERY_ROOTS.size).toBe(visitKeys.length);

    // Active visit query stayed mounted and refetched in place.
    expect(activeFetch).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(activeVisitKey)).toEqual({ ok: 'fresh' });

    // Inactive visit queries were evicted so remount fetches fresh data under refetchOnMount: false.
    for (const key of visitKeys.slice(1)) {
      expect(queryClient.getQueryState(key)).toBeUndefined();
    }

    // Static/reference queries were neither evicted nor invalidated.
    for (const key of preservedKeys) {
      expect(queryClient.getQueryData(key)).toEqual({ ok: true });
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }

    unsubscribeActive();
    queryClient.clear();
  });

  it('refetches inactive tour-detail, user-profile-overview, and admin-stamps-overview on remount after stamping under app defaults', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: TAB_QUERY_STALE_TIME,
          retry: false,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
        },
      },
    });

    const cases: { key: readonly unknown[]; fetchFn: jest.Mock }[] = [
      { key: ['tour-detail', 'alice', 'tour-1', 'alice'], fetchFn: jest.fn() },
      { key: ['user-profile-overview', 'alice', 'bob'], fetchFn: jest.fn() },
      { key: ['admin-stamps-overview', 'alice', 'all'], fetchFn: jest.fn() },
    ];
    const staticFetch = jest.fn(async () => ({ version: 1 }));
    const staticKey = ['parking-detail', 'alice', 'park-1'] as const;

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

    // 2. Stamp from another screen (e.g., map) while those queries are inactive.
    await invalidateVisitQueries(queryClient);

    // Zero background wire fetches should occur while those screens are still offscreen.
    for (const entry of cases) {
      expect(entry.fetchFn).toHaveBeenCalledTimes(1);
    }

    // 3. Reopen each screen under refetchOnMount: false -> must fetch version 2.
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

    // Static query stays cached and makes zero extra requests on remount.
    const remountStatic = new QueryObserver(queryClient, {
      queryKey: staticKey,
      queryFn: staticFetch,
    });
    const unsubStatic2 = remountStatic.subscribe(() => {});
    expect(queryClient.getQueryData(staticKey)).toEqual({ version: 1 });
    expect(staticFetch).toHaveBeenCalledTimes(1);
    unsubStatic2();
    queryClient.clear();
  });

  it('invalidateStampNoteQueries evicts inactive and invalidates active matching owner+stampId detail queries only', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: TAB_QUERY_STALE_TIME, refetchOnMount: false } },
    });
    const matchingActive = ['stamp-detail', 'alice', 'stamp-1', 'alice'];
    const matchingInactive = ['stamp-detail', 'alice', 'stamp-1', 'alice,bob'];
    const otherStamp = ['stamp-detail', 'alice', 'stamp-2', 'alice'];
    const otherOwner = ['stamp-detail', 'bob', 'stamp-1', 'bob'];
    const overview = ['stamps-overview', 'alice', 'alice'];

    for (const key of [matchingActive, matchingInactive, otherStamp, otherOwner, overview]) {
      queryClient.setQueryData(key, { ok: true });
    }

    const activeFetch = jest.fn(async () => ({ ok: 'updated-note' }));
    const activeObserver = new QueryObserver(queryClient, {
      queryKey: matchingActive,
      queryFn: activeFetch,
    });
    const unsub = activeObserver.subscribe(() => {});

    await invalidateStampNoteQueries(queryClient, 'alice', 'stamp-1');

    expect(activeFetch).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(matchingActive)).toEqual({ ok: 'updated-note' });
    expect(queryClient.getQueryState(matchingInactive)).toBeUndefined();
    expect(queryClient.getQueryState(otherStamp)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(otherOwner)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(overview)?.isInvalidated).toBe(false);

    unsub();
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

    const screen = render(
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

    screen.unmount();
    queryClient.clear();
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchAppAnnouncement, fetchServerInfo } from '@/lib/api';
import {
  clearPersistedODataEtagCache,
  getAuthScopeKey,
  hydrateODataEtagCache,
  ODATA_ETAG_CACHE_STORAGE_KEY,
  ODataEtagCache,
  odataEtagCache,
  PUBLIC_ETAG_SCOPE,
} from '@/lib/odata-etag-cache';
import { clearPersistedQueryCache, queryPersister } from '@/lib/query-persistence';

jest.mock('@/lib/config', () => ({
  appConfig: {
    backendUrl: 'https://example.test',
    authMode: 'sso',
  },
}));

function toBase64Url(value: string): string {
  return Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function makeJwt(payload: Record<string, unknown>, signature = 'sig-default'): string {
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = toBase64Url(JSON.stringify(payload));
  return `${header}.${body}.${signature}`;
}

function mockResponse(options: {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}): Response {
  const status = options.status ?? 200;
  const normalizedHeaders = new Map<string, string>();
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    normalizedHeaders.set(key.toLowerCase(), value);
  }

  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => normalizedHeaders.get(name.toLowerCase()) ?? null,
    },
    json: jest.fn(async () => options.body),
    text: jest.fn(async () =>
      options.body === undefined ? '' : JSON.stringify(options.body)
    ),
  } as unknown as Response;
}

describe('ODataEtagCache unit behavior', () => {
  it('evicts least-recently-used entries when maxEntries is exceeded', () => {
    const cache = new ODataEtagCache({ maxEntries: 2, maxBytes: 1024 * 1024 });

    cache.set(PUBLIC_ETAG_SCOPE, 'https://example.test/a', 'W/"1"', '{"a":1}');
    cache.set(PUBLIC_ETAG_SCOPE, 'https://example.test/b', 'W/"2"', '{"b":2}');
    // Touch /a so /b becomes least recently used
    expect(cache.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a')?.etag).toBe('W/"1"');

    cache.set(PUBLIC_ETAG_SCOPE, 'https://example.test/c', 'W/"3"', '{"c":3}');

    expect(cache.size).toBe(2);
    expect(cache.get(PUBLIC_ETAG_SCOPE, 'https://example.test/b')).toBeUndefined();
    expect(cache.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a')?.etag).toBe('W/"1"');
    expect(cache.get(PUBLIC_ETAG_SCOPE, 'https://example.test/c')?.etag).toBe('W/"3"');
  });

  it('evicts oldest entries when maxBytes is exceeded', () => {
    const cache = new ODataEtagCache({ maxEntries: 10, maxBytes: 30 });

    cache.set(PUBLIC_ETAG_SCOPE, 'https://example.test/1', 'W/"1"', '12345678901234567890');
    expect(cache.size).toBe(1);

    cache.set(PUBLIC_ETAG_SCOPE, 'https://example.test/2', 'W/"2"', 'abcdefghij1234567890');
    expect(cache.size).toBe(1);
    expect(cache.get(PUBLIC_ETAG_SCOPE, 'https://example.test/1')).toBeUndefined();
    expect(cache.get(PUBLIC_ETAG_SCOPE, 'https://example.test/2')?.etag).toBe('W/"2"');
  });

  it('isolates auth scopes even for tokens with identical JWT prefixes', () => {
    const sharedPrefix = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.';
    const scopeA = getAuthScopeKey(`${sharedPrefix}userA-payload.sigA`);
    const scopeB = getAuthScopeKey(`${sharedPrefix}userB-payload.sigB`);

    expect(scopeA).not.toBe(scopeB);
    expect(scopeA).not.toBe(PUBLIC_ETAG_SCOPE);

    const cache = new ODataEtagCache();
    cache.set(scopeA, 'https://example.test/odata/v4/api/Stampboxes', 'W/"aaa"', '{"user":"A"}');
    expect(cache.get(scopeB, 'https://example.test/odata/v4/api/Stampboxes')).toBeUndefined();

    cache.clear(scopeA);
    expect(cache.get(scopeA, 'https://example.test/odata/v4/api/Stampboxes')).toBeUndefined();
  });

  it('produces a refresh-stable user scope key across JWT renewals', () => {
    const token1 = makeJwt(
      {
        iss: 'https://auth.example.test/auth/v1',
        sub: 'user-42-special_id/with+chars',
        aud: ['authenticated', 'api'],
        role: 'authenticated',
        scope: 'openid profile',
        roles: ['hiker'],
        permissions: ['stamps:read'],
        app_metadata: { provider: 'google', tiers: { pro: true, beta: false } },
        iat: 1700000000,
        exp: 1700003600,
        nbf: 1700000000,
        jti: 'jwt-id-1',
        session_id: 'session-1',
        auth_time: 1699999900,
      },
      'signature-one'
    );
    const token2 = makeJwt(
      {
        iss: 'https://auth.example.test/auth/v1',
        sub: 'user-42-special_id/with+chars',
        aud: ['authenticated', 'api'],
        role: 'authenticated',
        scope: 'openid profile',
        roles: ['hiker'],
        permissions: ['stamps:read'],
        app_metadata: { tiers: { beta: false, pro: true }, provider: 'google' },
        iat: 1700007200,
        exp: 1700010800,
        nbf: 1700007200,
        jti: 'jwt-id-2',
        session_id: 'session-2',
        auth_time: 1700007100,
      },
      'signature-two-completely-different'
    );

    const scope1 = getAuthScopeKey(token1);
    const scope2 = getAuthScopeKey(token2);

    expect(scope1).toMatch(/^user:[0-9a-f]{16}$/);
    expect(scope1).toBe(scope2);
  });

  it('decodes JWT payloads via Buffer fallback when atob is unavailable', () => {
    const token = makeJwt({
      iss: 'https://auth.example.test',
      sub: 'user-buffer-fallback',
      role: 'authenticated',
    });
    const expected = getAuthScopeKey(token);

    const originalAtob = global.atob;
    // @ts-expect-error testing runtime fallback when atob is absent
    global.atob = undefined;
    try {
      expect(getAuthScopeKey(token)).toBe(expected);
      expect(expected).toMatch(/^user:[0-9a-f]{16}$/);
    } finally {
      global.atob = originalAtob;
    }
  });

  it('isolates JWT scopes across users, issuers, audiences, and authorization claims', () => {
    const baseClaims = {
      iss: 'https://auth.example.test',
      sub: 'user-a',
      aud: 'authenticated',
      role: 'authenticated',
      scope: 'read',
      roles: ['member'],
      permissions: ['stamps:read'],
      app_metadata: { role: 'member' },
    };

    const baseScope = getAuthScopeKey(makeJwt(baseClaims));
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, sub: 'user-b' }))).not.toBe(baseScope);
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, iss: 'https://other.example.test' }))).not.toBe(baseScope);
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, aud: ['authenticated', 'admin'] }))).not.toBe(baseScope);
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, role: 'service_role' }))).not.toBe(baseScope);
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, scope: 'read write' }))).not.toBe(baseScope);
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, roles: ['member', 'admin'] }))).not.toBe(baseScope);
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, permissions: ['stamps:write'] }))).not.toBe(baseScope);
    expect(getAuthScopeKey(makeJwt({ ...baseClaims, app_metadata: { role: 'admin' } }))).not.toBe(baseScope);
  });

  it('keeps exact opaque fallback for non-JWT tokens and JWTs without a non-empty string sub', () => {
    expect(getAuthScopeKey(null)).toBe(PUBLIC_ETAG_SCOPE);
    expect(getAuthScopeKey(undefined)).toBe(PUBLIC_ETAG_SCOPE);
    expect(getAuthScopeKey('')).toBe(PUBLIC_ETAG_SCOPE);

    const opaque = 'opaque-basic-token-value';
    expect(getAuthScopeKey(opaque)).toMatch(new RegExp(`^auth:[0-9a-f]{16}:${opaque.length}$`));

    const noSubJwt = makeJwt({ iss: 'https://auth.example.test', role: 'authenticated' });
    expect(getAuthScopeKey(noSubJwt)).toMatch(new RegExp(`^auth:[0-9a-f]{16}:${noSubJwt.length}$`));

    const emptySubJwt = makeJwt({ sub: '   ' });
    expect(getAuthScopeKey(emptySubJwt)).toMatch(new RegExp(`^auth:[0-9a-f]{16}:${emptySubJwt.length}$`));

    const nonStringSubJwt = makeJwt({ sub: 12345 });
    expect(getAuthScopeKey(nonStringSubJwt)).toMatch(new RegExp(`^auth:[0-9a-f]{16}:${nonStringSubJwt.length}$`));
  });

  it('exports MRU snapshot within entry and byte budgets and hydrates without overwriting fresher entries', () => {
    const source = new ODataEtagCache({ maxEntries: 10, maxBytes: 1024 });
    source.set(PUBLIC_ETAG_SCOPE, 'https://example.test/a', 'W/"a"', '{"v":"a"}');
    source.set(PUBLIC_ETAG_SCOPE, 'https://example.test/b', 'W/"b"', '{"v":"b"}');
    source.set(PUBLIC_ETAG_SCOPE, 'https://example.test/c', 'W/"c"', '{"v":"c"}');
    // Touch /a so MRU order is /b (oldest), /c, /a (newest)
    source.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a');

    const limitedEntriesSnapshot = source.exportSnapshot(1024, 2);
    expect(limitedEntriesSnapshot.version).toBe(1);
    expect(limitedEntriesSnapshot.entries.map((entry) => entry.etag)).toEqual(['W/"c"', 'W/"a"']);

    const limitedBytesSnapshot = source.exportSnapshot(10, 10);
    expect(limitedBytesSnapshot.entries).toHaveLength(1);
    expect(limitedBytesSnapshot.entries[0].etag).toBe('W/"a"');

    // Hydrate into target that already has a fresher /a entry
    const target = new ODataEtagCache({ maxEntries: 10, maxBytes: 1024 });
    target.set(PUBLIC_ETAG_SCOPE, 'https://example.test/a', 'W/"a-fresh"', '{"v":"a-fresh"}');
    target.hydrateSnapshot(limitedEntriesSnapshot);

    expect(target.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a')?.etag).toBe('W/"a-fresh"');
    expect(target.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a')?.bodyText).toBe('{"v":"a-fresh"}');
    expect(target.get(PUBLIC_ETAG_SCOPE, 'https://example.test/c')?.etag).toBe('W/"c"');

    // Full in-memory cache does not evict fresher entries on hydration
    const fullTarget = new ODataEtagCache({ maxEntries: 1, maxBytes: 1024 });
    fullTarget.set(PUBLIC_ETAG_SCOPE, 'https://example.test/fresh', 'W/"fresh"', '{"fresh":true}');
    fullTarget.hydrateSnapshot(limitedEntriesSnapshot);
    expect(fullTarget.size).toBe(1);
    expect(fullTarget.get(PUBLIC_ETAG_SCOPE, 'https://example.test/fresh')?.etag).toBe('W/"fresh"');

    // Malformed snapshots are safely ignored
    fullTarget.hydrateSnapshot(null);
    fullTarget.hydrateSnapshot({ version: 2, entries: [] });
    fullTarget.hydrateSnapshot({ version: 1, entries: [{ key: 'missing-separator', etag: 'W/"x"', bodyText: '{}' }] });
    expect(fullTarget.size).toBe(1);
  });
});

describe('ODataEtagCache AsyncStorage persistence', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await clearPersistedODataEtagCache();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await clearPersistedODataEtagCache();
    await AsyncStorage.clear();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('persists debounced mutations to AsyncStorage and hydrates across restarts', async () => {
    const scope = getAuthScopeKey(makeJwt({ sub: 'alice', iss: 'https://auth.example.test' }));
    const url = 'https://example.test/odata/v4/api/Stampboxes';

    odataEtagCache.set(scope, url, 'W/"persisted-1"', '{"value":[1,2,3]}');
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    await Promise.resolve();

    expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      ODATA_ETAG_CACHE_STORAGE_KEY,
      expect.stringContaining('W/\\"persisted-1\\"')
    );

    // Simulate cold restart: clear in-memory cache only, then hydrate
    odataEtagCache.clear();
    expect(odataEtagCache.get(scope, url)).toBeUndefined();

    await hydrateODataEtagCache();
    expect(odataEtagCache.get(scope, url)).toMatchObject({
      etag: 'W/"persisted-1"',
      bodyText: '{"value":[1,2,3]}',
    });

    // Deleting an entry schedules a debounced persistence update
    odataEtagCache.delete(scope, url);
    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    await Promise.resolve();

    const storedAfterDelete = await AsyncStorage.getItem(ODATA_ETAG_CACHE_STORAGE_KEY);
    expect(JSON.parse(storedAfterDelete ?? '{}')).toEqual({ version: 1, entries: [] });
  });

  it('swallows AsyncStorage errors during hydration', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage offline'));
    await expect(hydrateODataEtagCache()).resolves.toBeUndefined();
  });

  it('prevents pending timers, in-flight writes, and in-flight hydrations from resurrecting data after clearPersistedODataEtagCache', async () => {
    const scope = getAuthScopeKey(makeJwt({ sub: 'bob', iss: 'https://auth.example.test' }));
    const url = 'https://example.test/odata/v4/api/Stampboxes';

    // 1. Pending debounce timer is cancelled by clearPersistedODataEtagCache
    odataEtagCache.set(scope, url, 'W/"pending-timer"', '{"pending":true}');
    await clearPersistedODataEtagCache();
    jest.advanceTimersByTime(2000);
    await Promise.resolve();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(ODATA_ETAG_CACHE_STORAGE_KEY)).toBeNull();

    // 2. An already-running AsyncStorage.setItem cannot resurrect data after clearPersistedODataEtagCache
    const originalSetItem = AsyncStorage.setItem.bind(AsyncStorage);
    let releaseFirstWrite!: () => void;
    const firstWriteGate = new Promise<void>((resolve) => {
      releaseFirstWrite = resolve;
    });
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockImplementationOnce(async (key, value) => {
      await firstWriteGate;
      await originalSetItem(key, value);
    });

    odataEtagCache.set(scope, url, 'W/"inflight-write"', '{"stale":true}');
    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    // Clear while first write is in flight; removeItem must serialize AFTER setItem completes
    const clearPromise = clearPersistedODataEtagCache();
    releaseFirstWrite();
    await clearPromise;

    expect(odataEtagCache.get(scope, url)).toBeUndefined();
    expect(await AsyncStorage.getItem(ODATA_ETAG_CACHE_STORAGE_KEY)).toBeNull();

    // 3. An in-flight hydration cannot resurrect entries if cleared before getItem resolves
    let releaseHydration!: (value: string | null) => void;
    jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseHydration = resolve;
        })
    );

    const hydratePromise = hydrateODataEtagCache();
    await clearPersistedODataEtagCache();
    releaseHydration(
      JSON.stringify({
        version: 1,
        entries: [{ key: `${scope}\0${url}`, etag: 'W/"ghost"', bodyText: '{"ghost":true}' }],
      })
    );
    await hydratePromise;

    expect(odataEtagCache.get(scope, url)).toBeUndefined();
  });

  it('wires queryPersister.restoreClient and clearPersistedQueryCache to ETag persistence', async () => {
    const scope = PUBLIC_ETAG_SCOPE;
    const url = 'https://example.test/odata/v4/api/AppAnnouncements';
    await AsyncStorage.setItem(
      ODATA_ETAG_CACHE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        entries: [{ key: `${scope}\0${url}`, etag: 'W/"ann-1"', bodyText: '{"value":[]}' }],
      })
    );

    await queryPersister.restoreClient();
    expect(odataEtagCache.get(scope, url)?.etag).toBe('W/"ann-1"');

    await clearPersistedQueryCache();
    expect(odataEtagCache.get(scope, url)).toBeUndefined();
    expect(await AsyncStorage.getItem(ODATA_ETAG_CACHE_STORAGE_KEY)).toBeNull();
  });
});

describe('fetchOData & fetchPublicOData ETag integration', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    odataEtagCache.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    odataEtagCache.clear();
    jest.restoreAllMocks();
  });

  it('sends If-None-Match on repeat fetch and returns a fresh cached copy on 304', async () => {
    const firstPayload = { version: '2.9.0', serverTime: '2026-12-09T20:00:00Z' };
    const response304 = mockResponse({
      status: 304,
      headers: { etag: 'W/"abc123def4567890"' },
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: firstPayload,
          headers: {
            etag: 'W/"abc123def4567890"',
            'cache-control': 'private, no-cache',
          },
        })
      )
      .mockResolvedValueOnce(response304);
    global.fetch = fetchMock as typeof fetch;

    const first = await fetchServerInfo('token-user-1');
    expect(first).toEqual(firstPayload);
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>)['If-None-Match']).toBeUndefined();

    // Mutate returned object to verify cached copy is isolated
    first.version = 'mutated';

    const second = await fetchServerInfo('token-user-1');
    expect(second).toEqual({ version: '2.9.0', serverTime: '2026-12-09T20:00:00Z' });
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>)['If-None-Match']).toBe(
      'W/"abc123def4567890"'
    );
    expect(response304.json).not.toHaveBeenCalled();
  });

  it('updates cached payload when server returns 200 with a new ETag', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { version: '2.9.0', serverTime: 't1' },
          headers: { etag: 'W/"1111111111111111"' },
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { version: '2.10.0', serverTime: 't2' },
          headers: { etag: 'W/"2222222222222222"' },
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 304,
          headers: { etag: 'W/"2222222222222222"' },
        })
      );
    global.fetch = fetchMock as typeof fetch;

    expect((await fetchServerInfo('token-1')).version).toBe('2.9.0');
    expect((await fetchServerInfo('token-1')).version).toBe('2.10.0');
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>)['If-None-Match']).toBe(
      'W/"1111111111111111"'
    );
    expect((await fetchServerInfo('token-1')).version).toBe('2.10.0');
    expect((fetchMock.mock.calls[2][1]?.headers as Record<string, string>)['If-None-Match']).toBe(
      'W/"2222222222222222"'
    );
  });

  it('does not leak cached entries across auth tokens and clears scope on 401', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { version: 'user-a', serverTime: 't1' },
          headers: { etag: 'W/"aaaa000000000000"' },
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { version: 'user-b', serverTime: 't2' },
          headers: { etag: 'W/"bbbb000000000000"' },
        })
      )
      .mockResolvedValueOnce(mockResponse({ status: 401 }))
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { version: 'user-a-fresh', serverTime: 't3' },
          headers: { etag: 'W/"cccc000000000000"' },
        })
      );
    global.fetch = fetchMock as typeof fetch;

    await fetchServerInfo('token-a');
    // Different token must NOT send token-a's ETag
    await fetchServerInfo('token-b');
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>)['If-None-Match']).toBeUndefined();

    // 401 for token-a must clear token-a's cached ETag
    await expect(fetchServerInfo('token-a')).rejects.toThrow('Unauthorized');
    await fetchServerInfo('token-a');
    expect((fetchMock.mock.calls[3][1]?.headers as Record<string, string>)['If-None-Match']).toBeUndefined();
  });

  it('caches public OData responses and respects Cache-Control: no-store', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { value: [{ revision: 'r1', title: 'Notice' }] },
          headers: {
            etag: 'W/"pub1111111111111"',
            'cache-control': 'no-store',
          },
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { value: [{ revision: 'r2', title: 'Notice 2' }] },
          headers: {
            etag: 'W/"pub2222222222222"',
            'cache-control': 'public, max-age=60, stale-while-revalidate=300',
          },
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 304,
          headers: { etag: 'W/"pub2222222222222"' },
        })
      );
    global.fetch = fetchMock as typeof fetch;

    const first = await fetchAppAnnouncement();
    expect(first?.revision).toBe('r1');

    // no-store prevented caching, so 2nd call sends no If-None-Match
    const second = await fetchAppAnnouncement();
    expect(second?.revision).toBe('r2');
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>)['If-None-Match']).toBeUndefined();

    // 2nd call was cacheable, so 3rd call sends If-None-Match and reuses cached body on 304
    const third = await fetchAppAnnouncement();
    expect(third?.revision).toBe('r2');
    expect((fetchMock.mock.calls[2][1]?.headers as Record<string, string>)['If-None-Match']).toBe(
      'W/"pub2222222222222"'
    );
  });

  it('reuses cached ETag across JWT refreshes for the same user', async () => {
    const token1 = makeJwt(
      {
        iss: 'https://auth.example.test',
        sub: 'hiker-99',
        aud: 'authenticated',
        role: 'authenticated',
        iat: 1700000000,
        exp: 1700003600,
      },
      'sig-initial'
    );
    const token2 = makeJwt(
      {
        iss: 'https://auth.example.test',
        sub: 'hiker-99',
        aud: 'authenticated',
        role: 'authenticated',
        iat: 1700003600,
        exp: 1700007200,
      },
      'sig-refreshed'
    );

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockResponse({
          status: 200,
          body: { version: '2.9.0', serverTime: 't1' },
          headers: { etag: 'W/"jwt-refresh-1"' },
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 304,
          headers: { etag: 'W/"jwt-refresh-1"' },
        })
      );
    global.fetch = fetchMock as typeof fetch;

    const first = await fetchServerInfo(token1);
    const second = await fetchServerInfo(token2);

    expect(first).toEqual({ version: '2.9.0', serverTime: 't1' });
    expect(second).toEqual({ version: '2.9.0', serverTime: 't1' });
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>)['If-None-Match']).toBe(
      'W/"jwt-refresh-1"'
    );
  });
});

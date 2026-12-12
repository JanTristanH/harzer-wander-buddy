import { fetchAppAnnouncement, fetchServerInfo } from '@/lib/api';
import {
  getAuthScopeKey,
  ODataEtagCache,
  odataEtagCache,
  PUBLIC_ETAG_SCOPE,
} from '@/lib/odata-etag-cache';

jest.mock('@/lib/config', () => ({
  appConfig: {
    backendUrl: 'https://example.test',
    authMode: 'sso',
  },
}));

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
});

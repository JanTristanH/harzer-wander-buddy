import { createHash } from 'node:crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchAppAnnouncement, fetchServerInfo } from '@/lib/api';
import {
  bindVerifiedAuthScope,
  clearPersistedODataEtagCache,
  clearVerifiedAuthScopes,
  DEFAULT_SNAPSHOT_MAX_BYTES,
  getAuthScopeKey,
  getODataEtagInvalidationSeq,
  hydrateODataEtagCache,
  isPersistableEtagScope,
  ODATA_ETAG_CACHE_STORAGE_KEY,
  ODataEtagCache,
  odataEtagCache,
  PUBLIC_ETAG_SCOPE,
  revokeVerifiedAuthScope,
  sha256Hex,
} from '@/lib/odata-etag-cache';
import { clearPersistedQueryCache, queryPersister } from '@/lib/query-persistence';

jest.mock('@/lib/config', () => ({
  appConfig: {
    backendUrl: 'https://example.test',
    authMode: 'sso',
    supabaseUrl: 'https://auth.example.test',
  },
}));

const TRUSTED_ISS = 'https://auth.example.test/auth/v1';
const USER_A_SUB = '11111111-1111-4111-8111-111111111111';
const USER_B_SUB = '22222222-2222-4222-8222-222222222222';
const PROFILE_A_ID = 'profile-a';
const PROFILE_B_ID = 'profile-b';

function bindUserToken(
  token: string,
  overrides: {
    userId?: string;
    profileId?: string;
    roles?: readonly string[];
    appMetadata?: unknown;
  } = {}
): string {
  return bindVerifiedAuthScope(token, {
    userId: overrides.userId ?? USER_A_SUB,
    profileId: overrides.profileId ?? PROFILE_A_ID,
    roles: overrides.roles ?? ['hiker'],
    appMetadata: overrides.appMetadata ?? { provider: 'google' },
  });
}

function toBase64Url(value: string): string {
  return Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function makeJwt(
  payload: Record<string, unknown>,
  signature = 'sig-default',
  header: Record<string, unknown> = { alg: 'ES256', typ: 'JWT' }
): string {
  const encodedHeader = toBase64Url(JSON.stringify(header));
  const body = toBase64Url(JSON.stringify(payload));
  return `${encodedHeader}.${body}.${signature}`;
}

function makeSupabaseJwt(
  overrides: Record<string, unknown> = {},
  signature = 'sig-default',
  header: Record<string, unknown> = { alg: 'ES256', typ: 'JWT' }
): string {
  return makeJwt(
    {
      iss: TRUSTED_ISS,
      sub: USER_A_SUB,
      aud: 'authenticated',
      role: 'authenticated',
      ...overrides,
    },
    signature,
    header
  );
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
  afterEach(() => {
    clearVerifiedAuthScopes();
  });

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

    cache.set(PUBLIC_ETAG_SCOPE, 'https://example.test/1', 'W/"1"', '{"payload":"123456"}');
    expect(cache.size).toBe(1);

    cache.set(PUBLIC_ETAG_SCOPE, 'https://example.test/2', 'W/"2"', '{"payload":"abcdef"}');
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

  it('computes standard FIPS 180-4 SHA-256 digests', () => {
    for (const sample of ['', 'abc', 'Harzer Wander Buddy — Brocken 🏔️', 'x'.repeat(200)]) {
      const expected = createHash('sha256').update(sample, 'utf8').digest('hex');
      expect(sha256Hex(sample)).toBe(expected);
    }
  });

  it('produces a refresh-stable persistable user scope only when explicitly bound to a verified session identity', () => {
    const token1 = makeSupabaseJwt({ iat: 1700000000, exp: 1700003600 }, 'signature-one');
    const token2 = makeSupabaseJwt({ iat: 1700007200, exp: 1700010800 }, 'signature-two');

    // Before verified binding, even a Supabase-shaped JWT stays ephemeral (never trusts unverified claims)
    const unbound1 = getAuthScopeKey(token1);
    const unbound2 = getAuthScopeKey(token2);
    expect(unbound1).toMatch(/^auth-mem:[0-9a-f]{64}$/);
    expect(unbound2).toMatch(/^auth-mem:[0-9a-f]{64}$/);
    expect(isPersistableEtagScope(unbound1)).toBe(false);
    expect(unbound1).not.toBe(unbound2);

    // After binding with verified session + CAP profile identity, rotated tokens share the same persistable scope
    const scope1 = bindUserToken(token1, {
      roles: ['admin', 'hiker'],
      appMetadata: { provider: 'google', tiers: { pro: true, beta: false } },
    });
    const scope2 = bindUserToken(token2, {
      roles: ['hiker', 'admin'],
      appMetadata: { tiers: { beta: false, pro: true }, provider: 'google' },
    });

    expect(scope1).toMatch(/^user:[0-9a-f]{64}$/);
    expect(isPersistableEtagScope(scope1)).toBe(true);
    expect(scope1).toBe(scope2);
    expect(getAuthScopeKey(token1)).toBe(scope1);
    expect(getAuthScopeKey(token2)).toBe(scope2);
  });

  it('isolates verified scopes across users, profiles, roles, array boundaries, and __proto__ own properties', () => {
    const baseScope = bindUserToken('tok-base', {
      userId: USER_A_SUB,
      profileId: PROFILE_A_ID,
      roles: ['member'],
      appMetadata: { org_id: 'org-1', custom_scopes: ['a,b', 'c'] },
    });
    expect(baseScope).toMatch(/^user:[0-9a-f]{64}$/);

    expect(
      bindUserToken('tok-user-b', {
        userId: USER_B_SUB,
        profileId: PROFILE_A_ID,
        roles: ['member'],
        appMetadata: { org_id: 'org-1', custom_scopes: ['a,b', 'c'] },
      })
    ).not.toBe(baseScope);
    expect(
      bindUserToken('tok-profile-b', {
        userId: USER_A_SUB,
        profileId: PROFILE_B_ID,
        roles: ['member'],
        appMetadata: { org_id: 'org-1', custom_scopes: ['a,b', 'c'] },
      })
    ).not.toBe(baseScope);
    expect(
      bindUserToken('tok-admin', {
        userId: USER_A_SUB,
        profileId: PROFILE_A_ID,
        roles: ['member', 'admin'],
        appMetadata: { org_id: 'org-1', custom_scopes: ['a,b', 'c'] },
      })
    ).not.toBe(baseScope);
    expect(
      bindUserToken('tok-org-2', {
        userId: USER_A_SUB,
        profileId: PROFILE_A_ID,
        roles: ['member'],
        appMetadata: { org_id: 'org-2', custom_scopes: ['a,b', 'c'] },
      })
    ).not.toBe(baseScope);
    // Array boundaries must never collapse into identical strings
    expect(
      bindUserToken('tok-arr', {
        userId: USER_A_SUB,
        profileId: PROFILE_A_ID,
        roles: ['member'],
        appMetadata: { org_id: 'org-1', custom_scopes: ['a', 'b,c'] },
      })
    ).not.toBe(baseScope);
    // Own `__proto__` metadata properties parsed from JSON must be preserved and never alias `{}`
    const protoMeta = JSON.parse('{"__proto__":{"admin":true}}');
    const emptyMetaScope = bindUserToken('tok-empty-meta', {
      userId: USER_A_SUB,
      profileId: PROFILE_A_ID,
      roles: ['member'],
      appMetadata: {},
    });
    const protoMetaScope = bindUserToken('tok-proto-meta', {
      userId: USER_A_SUB,
      profileId: PROFILE_A_ID,
      roles: ['member'],
      appMetadata: protoMeta,
    });
    expect(protoMetaScope).not.toBe(emptyMetaScope);
  });

  it('keeps unbound tokens and incomplete identities in non-persistable in-memory-only SHA-256 scopes', () => {
    expect(getAuthScopeKey(null)).toBe(PUBLIC_ETAG_SCOPE);
    expect(getAuthScopeKey(undefined)).toBe(PUBLIC_ETAG_SCOPE);
    expect(getAuthScopeKey('')).toBe(PUBLIC_ETAG_SCOPE);
    expect(isPersistableEtagScope(PUBLIC_ETAG_SCOPE)).toBe(true);

    const unboundTokens = [
      'opaque-basic-token-value',
      makeSupabaseJwt({ sub: USER_A_SUB }),
      makeSupabaseJwt({ iss: 'https://other.example.test/auth/v1' }),
      makeSupabaseJwt({ role: 'service_role' }),
      makeSupabaseJwt({}, '', { alg: 'none', typ: 'JWT' }),
    ];

    const cache = new ODataEtagCache();
    for (const token of unboundTokens) {
      const scope = getAuthScopeKey(token);
      expect(scope).toMatch(/^auth-mem:[0-9a-f]{64}$/);
      expect(isPersistableEtagScope(scope)).toBe(false);
      cache.set(scope, 'https://example.test/odata/v4/api/Stampboxes', 'W/"mem"', '{"ok":true}');
    }

    // Missing profileId/userId also refuses persistent scope binding
    const incompleteScope = bindVerifiedAuthScope('tok-no-profile', {
      userId: USER_A_SUB,
      profileId: '',
    });
    expect(incompleteScope).toMatch(/^auth-mem:[0-9a-f]{64}$/);
    expect(isPersistableEtagScope(incompleteScope)).toBe(false);

    // None of the ephemeral in-memory scopes may be exported to a persisted snapshot
    expect(cache.exportSnapshot().entries).toEqual([]);
  });

  it('skips binding when a global clear or scope revocation occurred after expectedInvalidationSeq', () => {
    const token = 'token-revocation-race';
    const identity = { userId: USER_A_SUB, profileId: PROFILE_A_ID, roles: ['member'] };

    // 1. Bound scope revoked after sequence was captured
    const boundScope = bindVerifiedAuthScope(token, identity);
    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(true);
    const seqBeforeRevoke = getODataEtagInvalidationSeq();
    revokeVerifiedAuthScope(boundScope);
    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(false);

    bindVerifiedAuthScope(token, identity, seqBeforeRevoke);
    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(false);

    // 2. Ephemeral scope revoked after sequence was captured (e.g. 401 before first bind)
    const token2 = 'token-ephemeral-401';
    const seqBeforeEphemeralRevoke = getODataEtagInvalidationSeq();
    revokeVerifiedAuthScope(getAuthScopeKey(token2));
    bindVerifiedAuthScope(token2, identity, seqBeforeEphemeralRevoke);
    expect(isPersistableEtagScope(getAuthScopeKey(token2))).toBe(false);

    // 3. Global clear after sequence was captured
    const token3 = 'token-global-clear';
    const seqBeforeClear = getODataEtagInvalidationSeq();
    clearVerifiedAuthScopes();
    bindVerifiedAuthScope(token3, identity, seqBeforeClear);
    expect(isPersistableEtagScope(getAuthScopeKey(token3))).toBe(false);

    // 4. Fresh sequence captured after invalidation succeeds normally
    const freshSeq = getODataEtagInvalidationSeq();
    bindVerifiedAuthScope(token3, identity, freshSeq);
    expect(isPersistableEtagScope(getAuthScopeKey(token3))).toBe(true);
  });

  it('bounds exported snapshot by full serialized byte size and rejects corrupt/non-ByteString ETags and bodies', () => {
    const source = new ODataEtagCache({ maxEntries: 10, maxBytes: 4096 });
    source.set(PUBLIC_ETAG_SCOPE, 'https://example.test/a', 'W/"a"', '{"v":"a"}');
    source.set(PUBLIC_ETAG_SCOPE, 'https://example.test/b', 'W/"b"', '{"v":"b"}');
    source.set(PUBLIC_ETAG_SCOPE, 'https://example.test/c', 'W/"c"', '{"v":"c"}');
    // Touch /a so MRU order is /b (oldest), /c, /a (newest)
    source.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a');

    const limitedEntriesSnapshot = source.exportSnapshot(4096, 2);
    expect(limitedEntriesSnapshot.version).toBe(1);
    expect(limitedEntriesSnapshot.entries.map((entry) => entry.etag)).toEqual(['W/"c"', 'W/"a"']);

    const oneEntryBudget = Buffer.byteLength(
      JSON.stringify({ version: 1, entries: [limitedEntriesSnapshot.entries[1]] }),
      'utf8'
    );
    const limitedBytesSnapshot = source.exportSnapshot(oneEntryBudget, 10);
    expect(limitedBytesSnapshot.entries).toHaveLength(1);
    expect(limitedBytesSnapshot.entries[0].etag).toBe('W/"a"');
    expect(Buffer.byteLength(JSON.stringify(limitedBytesSnapshot), 'utf8')).toBeLessThanOrEqual(oneEntryBudget);

    // Hydrate into target that already has a fresher /a entry
    const target = new ODataEtagCache({ maxEntries: 10, maxBytes: 4096 });
    target.set(PUBLIC_ETAG_SCOPE, 'https://example.test/a', 'W/"a-fresh"', '{"v":"a-fresh"}');
    target.hydrateSnapshot(limitedEntriesSnapshot);

    expect(target.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a')?.etag).toBe('W/"a-fresh"');
    expect(target.get(PUBLIC_ETAG_SCOPE, 'https://example.test/a')?.bodyText).toBe('{"v":"a-fresh"}');
    expect(target.get(PUBLIC_ETAG_SCOPE, 'https://example.test/c')?.etag).toBe('W/"c"');

    // Reject corrupt ETags (including U+0100 > 0xFF and space), invalid JSON bodies, non-HTTP URLs, and non-persistable scopes
    const cleanTarget = new ODataEtagCache({ maxEntries: 10, maxBytes: 4096 });
    cleanTarget.hydrateSnapshot({
      version: 1,
      entries: [
        { key: 'missing-separator', etag: 'W/"x"', bodyText: '{}' },
        { key: `${PUBLIC_ETAG_SCOPE}\0https://example.test/crlf`, etag: 'W/"bad\r\nheader"', bodyText: '{}' },
        { key: `${PUBLIC_ETAG_SCOPE}\0https://example.test/unicode`, etag: 'W/"bad\u0100"', bodyText: '{}' },
        { key: `${PUBLIC_ETAG_SCOPE}\0https://example.test/space`, etag: 'W/"bad space"', bodyText: '{}' },
        { key: `${PUBLIC_ETAG_SCOPE}\0https://example.test/unquoted`, etag: 'unquoted-etag', bodyText: '{}' },
        { key: `${PUBLIC_ETAG_SCOPE}\0https://example.test/bad-json`, etag: 'W/"ok"', bodyText: '{not-json' },
        { key: `${PUBLIC_ETAG_SCOPE}\0javascript:alert(1)`, etag: 'W/"ok"', bodyText: '{}' },
        { key: `auth-mem:${'a'.repeat(64)}\0https://example.test/ephemeral`, etag: 'W/"ok"', bodyText: '{}' },
        { key: `${PUBLIC_ETAG_SCOPE}\0https://example.test/good`, etag: 'W/"good"', bodyText: '{"valid":true}' },
      ],
    });
    expect(cleanTarget.size).toBe(1);
    const hydratedGood = cleanTarget.get(PUBLIC_ETAG_SCOPE, 'https://example.test/good');
    expect(hydratedGood?.etag).toBe('W/"good"');
    // Verify accepted ETag never throws ByteString error in Fetch Headers
    expect(() => new Headers({ 'If-None-Match': hydratedGood!.etag })).not.toThrow();

    // Also reject invalid ETag, U+0100, non-JSON body, and invalid URL passed directly to set()
    cleanTarget.set(PUBLIC_ETAG_SCOPE, 'https://example.test/bad-set', 'W/"bad\n"', '{}');
    cleanTarget.set(PUBLIC_ETAG_SCOPE, 'https://example.test/bad-unicode', 'W/"bad\u0100"', '{}');
    cleanTarget.set(PUBLIC_ETAG_SCOPE, 'https://example.test/bad-json-set', 'W/"ok"', 'not-json');
    cleanTarget.set(PUBLIC_ETAG_SCOPE, 'javascript:alert(1)', 'W/"ok"', '{}');
    expect(cleanTarget.size).toBe(1);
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
    const scope = bindUserToken(makeSupabaseJwt({ sub: USER_A_SUB }));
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

  it('prevents pending timers, in-flight writes, in-flight hydrations, and post-clear hydrations from resurrecting data', async () => {
    const scope = bindUserToken(makeSupabaseJwt({ sub: USER_B_SUB }), {
      userId: USER_B_SUB,
      profileId: PROFILE_B_ID,
    });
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
    // Allow hydrateODataEtagCache to pass pendingPersistWrite and enter AsyncStorage.getItem
    await Promise.resolve();
    await clearPersistedODataEtagCache();
    releaseHydration(
      JSON.stringify({
        version: 1,
        entries: [{ key: `${scope}\0${url}`, etag: 'W/"ghost"', bodyText: '{"ghost":true}' }],
      })
    );
    await hydratePromise;

    expect(odataEtagCache.get(scope, url)).toBeUndefined();

    // 4. A hydration started after clear increments the epoch waits for queued removeItem
    await AsyncStorage.setItem(
      ODATA_ETAG_CACHE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        entries: [{ key: `${scope}\0${url}`, etag: 'W/"pre-remove"', bodyText: '{"old":true}' }],
      })
    );
    const originalRemoveItem = AsyncStorage.removeItem.bind(AsyncStorage);
    let releaseRemove!: () => void;
    const removeGate = new Promise<void>((resolve) => {
      releaseRemove = resolve;
    });
    jest.spyOn(AsyncStorage, 'removeItem').mockImplementationOnce(async (key) => {
      await removeGate;
      await originalRemoveItem(key);
    });

    const pendingClear = clearPersistedODataEtagCache();
    // Start hydration while removeItem is still queued/running under the new epoch
    const postClearHydration = hydrateODataEtagCache();
    releaseRemove();
    await Promise.all([pendingClear, postClearHydration]);

    expect(odataEtagCache.get(scope, url)).toBeUndefined();
  });

  it('prevents stale rehydration when AsyncStorage.removeItem fails during clear', async () => {
    const scope = bindUserToken('tok-purge-fail');
    const url = 'https://example.test/odata/v4/api/Stampboxes';
    const staleSnapshot = JSON.stringify({
      version: 1,
      entries: [{ key: `${scope}\0${url}`, etag: 'W/"stale-after-fail"', bodyText: '{"stale":true}' }],
    });

    // Case 1: removeItem fails, fallback setItem overwrites with empty snapshot
    await AsyncStorage.setItem(ODATA_ETAG_CACHE_STORAGE_KEY, staleSnapshot);
    jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValueOnce(new Error('remove failed'));
    await clearPersistedODataEtagCache();
    await hydrateODataEtagCache();
    expect(odataEtagCache.get(scope, url)).toBeUndefined();

    // Case 2: BOTH removeItem and fallback setItem fail -> storagePurgePending blocks subsequent hydration
    await AsyncStorage.setItem(ODATA_ETAG_CACHE_STORAGE_KEY, staleSnapshot);
    jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValueOnce(new Error('remove failed'));
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('overwrite failed'));
    await clearPersistedODataEtagCache();
    await hydrateODataEtagCache();
    expect(odataEtagCache.get(scope, url)).toBeUndefined();
  });

  it('prevents delete(scope, url) and clear(scope) during in-flight hydration from resurrecting invalidated entries', async () => {
    const scopeA = bindUserToken('tok-hyd-a', { userId: USER_A_SUB, profileId: PROFILE_A_ID });
    const scopeB = bindUserToken('tok-hyd-b', { userId: USER_B_SUB, profileId: PROFILE_B_ID });
    const deletedUrl = 'https://example.test/odata/v4/api/deleted';
    const keptUrl = 'https://example.test/odata/v4/api/kept';
    const scopeBUrl = 'https://example.test/odata/v4/api/user-b';

    let releaseRead!: (value: string | null) => void;
    jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseRead = resolve;
        })
    );

    const hydratePromise = hydrateODataEtagCache();
    await Promise.resolve();

    // Same-generation invalidations while AsyncStorage.getItem is still pending
    odataEtagCache.delete(scopeA, deletedUrl);
    odataEtagCache.clear(scopeB);

    releaseRead(
      JSON.stringify({
        version: 1,
        entries: [
          { key: `${scopeA}\0${deletedUrl}`, etag: 'W/"del"', bodyText: '{"deleted":true}' },
          { key: `${scopeA}\0${keptUrl}`, etag: 'W/"kept"', bodyText: '{"kept":true}' },
          { key: `${scopeB}\0${scopeBUrl}`, etag: 'W/"userb"', bodyText: '{"userB":true}' },
        ],
      })
    );
    await hydratePromise;

    expect(odataEtagCache.get(scopeA, deletedUrl)).toBeUndefined();
    expect(odataEtagCache.get(scopeB, scopeBUrl)).toBeUndefined();
    expect(odataEtagCache.get(scopeA, keptUrl)?.etag).toBe('W/"kept"');
  });

  it('rejects oversized persisted snapshots before JSON.parse', async () => {
    const parseSpy = jest.spyOn(JSON, 'parse');
    const oversized = 'x'.repeat(DEFAULT_SNAPSHOT_MAX_BYTES + 16);
    jest.spyOn(AsyncStorage, 'getItem').mockResolvedValueOnce(oversized);

    await hydrateODataEtagCache();

    expect(parseSpy).not.toHaveBeenCalled();
    expect(odataEtagCache.size).toBe(0);
  });

  it('starts ETag hydration without blocking queryPersister.restoreClient and clears on clearPersistedQueryCache', async () => {
    const scope = PUBLIC_ETAG_SCOPE;
    const url = 'https://example.test/odata/v4/api/AppAnnouncements';
    const snapshotJson = JSON.stringify({
      version: 1,
      entries: [{ key: `${scope}\0${url}`, etag: 'W/"ann-1"', bodyText: '{"value":[]}' }],
    });
    let releaseEtagRead!: (value: string | null) => void;
    const prevGetItem = (AsyncStorage.getItem as jest.Mock).getMockImplementation();
    const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockImplementation((key, callback) => {
      if (key === ODATA_ETAG_CACHE_STORAGE_KEY) {
        return new Promise<string | null>((resolve) => {
          releaseEtagRead = resolve;
        });
      }
      return prevGetItem ? prevGetItem(key, callback) : Promise.resolve(null);
    });

    // restoreClient must resolve even while ETag hydration getItem is still pending
    await expect(queryPersister.restoreClient()).resolves.toBeUndefined();
    expect(odataEtagCache.get(scope, url)).toBeUndefined();

    // Flush microtasks so hydrateODataEtagCache reaches AsyncStorage.getItem
    await Promise.resolve();
    releaseEtagRead(snapshotJson);
    await Promise.resolve();
    await Promise.resolve();
    expect(odataEtagCache.get(scope, url)?.etag).toBe('W/"ann-1"');

    if (prevGetItem) {
      getItemSpy.mockImplementation(prevGetItem);
    }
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

  it('reuses cached ETag across verified session token refreshes for the same user', async () => {
    const token1 = makeSupabaseJwt(
      {
        iat: 1700000000,
        exp: 1700003600,
      },
      'sig-initial'
    );
    const token2 = makeSupabaseJwt(
      {
        iat: 1700003600,
        exp: 1700007200,
      },
      'sig-refreshed'
    );
    bindUserToken(token1);
    bindUserToken(token2);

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

  it('never passes a non-ByteString hydrated ETag to Fetch Headers', async () => {
    const token = 'tok-unicode-etag';
    const scope = bindUserToken(token);
    const serverInfoUrl = 'https://example.test/odata/v4/api/getServerInfo()';
    odataEtagCache.hydrateSnapshot({
      version: 1,
      entries: [
        {
          key: `${scope}\0${serverInfoUrl}`,
          etag: 'W/"bad\u0100"',
          bodyText: '{"version":"corrupt","serverTime":"t0"}',
        },
      ],
    });

    const fetchMock = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      // Simulate real Fetch Headers ByteString validation
      new Headers(init?.headers);
      return mockResponse({
        status: 200,
        body: { version: '2.9.0', serverTime: 't1' },
        headers: { etag: 'W/"clean-ascii"' },
      });
    });
    global.fetch = fetchMock as typeof fetch;

    const info = await fetchServerInfo(token);
    expect(info).toEqual({ version: '2.9.0', serverTime: 't1' });
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>)['If-None-Match']).toBeUndefined();
  });

  it('prevents an in-flight authenticated GET from repopulating cache or returning stale 304 after logout', async () => {
    const tokenA = makeSupabaseJwt({ sub: USER_A_SUB }, 'sig-a');
    const scopeA = bindUserToken(tokenA);
    const serverInfoUrl = 'https://example.test/odata/v4/api/getServerInfo()';

    // 1. In-flight 200 completing after clearPersistedODataEtagCache must NOT repopulate cache
    let resolveDeferred200!: (response: Response) => void;
    const fetchMock = jest.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveDeferred200 = resolve;
        })
    );
    global.fetch = fetchMock as typeof fetch;

    const inFlight200 = fetchServerInfo(tokenA);
    await clearPersistedODataEtagCache();

    resolveDeferred200(
      mockResponse({
        status: 200,
        body: { version: '2.9.0', serverTime: 'stale-user-a' },
        headers: { etag: 'W/"stale-200"' },
      })
    );
    await inFlight200;
    expect(odataEtagCache.get(scopeA, serverInfoUrl)).toBeUndefined();

    // 2. In-flight 304 completing after clearPersistedODataEtagCache must NOT return pre-clear cached body
    const scopeA2 = bindUserToken(tokenA);
    odataEtagCache.set(scopeA2, serverInfoUrl, 'W/"pre-clear"', '{"version":"old-account","serverTime":"t0"}');
    let resolveDeferred304!: (response: Response) => void;
    global.fetch = jest.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveDeferred304 = resolve;
        })
    ) as typeof fetch;

    const inFlight304 = fetchServerInfo(tokenA);
    await clearPersistedODataEtagCache();
    resolveDeferred304(mockResponse({ status: 304, headers: { etag: 'W/"pre-clear"' } }));

    await expect(inFlight304).rejects.toThrow(/invalidated/i);
    expect(odataEtagCache.get(scopeA, serverInfoUrl)).toBeUndefined();
  });

  it('prevents an in-flight 200 or 304 from repopulating or reusing a scope invalidated by a concurrent 401', async () => {
    const token = makeSupabaseJwt({ sub: USER_A_SUB }, 'sig-401-race');
    const scope = bindUserToken(token);
    const serverInfoUrl = 'https://example.test/odata/v4/api/getServerInfo()';

    // 1. Two concurrent GETs: first resolves 401 (clears & revokes scope), second resolves 200
    let resolve401!: (response: Response) => void;
    let resolveLate200!: (response: Response) => void;
    global.fetch = jest
      .fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolve401 = resolve; }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveLate200 = resolve; })) as typeof fetch;

    const req1 = fetchServerInfo(token);
    const req2 = fetchServerInfo(token);

    resolve401(mockResponse({ status: 401 }));
    await expect(req1).rejects.toThrow('Unauthorized');

    resolveLate200(
      mockResponse({
        status: 200,
        body: { version: '2.9.0', serverTime: 'late-200' },
        headers: { etag: 'W/"late-after-401"' },
      })
    );
    await req2;

    expect(odataEtagCache.get(scope, serverInfoUrl)).toBeUndefined();
    expect(odataEtagCache.exportSnapshot().entries).toEqual([]);
    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(false);

    // 2. Two concurrent GETs with pre-cached entry: first resolves 401, second resolves 304
    const scope2 = bindUserToken(token);
    odataEtagCache.set(scope2, serverInfoUrl, 'W/"pre-401"', '{"version":"stale-before-401","serverTime":"t0"}');
    let resolve401For304!: (response: Response) => void;
    let resolveLate304!: (response: Response) => void;
    global.fetch = jest
      .fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolve401For304 = resolve; }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveLate304 = resolve; })) as typeof fetch;

    const req3 = fetchServerInfo(token);
    const req4 = fetchServerInfo(token);

    resolve401For304(mockResponse({ status: 401 }));
    await expect(req3).rejects.toThrow('Unauthorized');

    resolveLate304(mockResponse({ status: 304, headers: { etag: 'W/"pre-401"' } }));
    await expect(req4).rejects.toThrow(/invalidated/i);
    expect(odataEtagCache.get(scope2, serverInfoUrl)).toBeUndefined();
    expect(odataEtagCache.exportSnapshot().entries).toEqual([]);
  });

  it('revokes persistent binding and clears upgraded scope when a pre-verification GET returns 401', async () => {
    const token = makeSupabaseJwt({ sub: USER_A_SUB }, 'sig-upgrade-401');
    const serverInfoUrl = 'https://example.test/odata/v4/api/getServerInfo()';
    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(false);

    let resolvePreVerify401!: (response: Response) => void;
    global.fetch = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolvePreVerify401 = resolve;
          })
      ) as typeof fetch;

    // Request starts while token is still in its ephemeral auth-mem: scope.
    const inFlight = fetchServerInfo(token);

    // Concurrent CAP verification succeeds and upgrades the same token to a persistent user: scope.
    const persistentScope = bindUserToken(token);
    expect(isPersistableEtagScope(persistentScope)).toBe(true);
    odataEtagCache.set(
      persistentScope,
      serverInfoUrl,
      'W/"upgraded-persistent"',
      '{"version":"2.9.0","serverTime":"cached-persistent"}'
    );
    expect(odataEtagCache.get(persistentScope, serverInfoUrl)).toBeDefined();

    // Deferred pre-verification GET returns 401 -> must revoke token binding and clear persistent scope.
    resolvePreVerify401(mockResponse({ status: 401 }));
    await expect(inFlight).rejects.toThrow('Unauthorized');

    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(false);
    expect(odataEtagCache.get(persistentScope, serverInfoUrl)).toBeUndefined();
    expect(odataEtagCache.exportSnapshot().entries).toEqual([]);

    // Late 401 from before a logout / account switch must NOT clear the new session's binding or cache.
    const tokenBeforeLogout = makeSupabaseJwt({ sub: USER_A_SUB }, 'sig-pre-logout-401');
    let resolveLateLogout401!: (response: Response) => void;
    global.fetch = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveLateLogout401 = resolve;
          })
      ) as typeof fetch;

    const preLogoutReq = fetchServerInfo(tokenBeforeLogout);
    await clearPersistedODataEtagCache();

    // New auth lifecycle binds the token and populates cache.
    const newLifecycleScope = bindUserToken(tokenBeforeLogout);
    odataEtagCache.set(
      newLifecycleScope,
      serverInfoUrl,
      'W/"fresh-session"',
      '{"version":"2.9.0","serverTime":"fresh"}'
    );

    resolveLateLogout401(mockResponse({ status: 401 }));
    await expect(preLogoutReq).rejects.toThrow('Unauthorized');

    expect(getAuthScopeKey(tokenBeforeLogout)).toBe(newLifecycleScope);
    expect(odataEtagCache.get(newLifecycleScope, serverInfoUrl)?.etag).toBe('W/"fresh-session"');
  });

  it('revokes rebound persistent scope on a second same-lifecycle 401 after an earlier bound 401', async () => {
    const token = makeSupabaseJwt({ sub: USER_A_SUB }, 'sig-second-401');
    const serverInfoUrl = 'https://example.test/odata/v4/api/getServerInfo()';

    // 1. Initial bound request receives 401 -> revokes persistent scope and records token revocation.
    const initialScope = bindUserToken(token);
    odataEtagCache.set(
      initialScope,
      serverInfoUrl,
      'W/"first-bound"',
      '{"version":"2.9.0","serverTime":"t1"}'
    );

    let resolveSecond401!: (response: Response) => void;
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(mockResponse({ status: 401 }))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecond401 = resolve;
          })
      ) as typeof fetch;

    await expect(fetchServerInfo(token)).rejects.toThrow('Unauthorized');
    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(false);
    expect(odataEtagCache.get(initialScope, serverInfoUrl)).toBeUndefined();

    // 2. Second request starts while unbound (ephemeral auth-mem: scope) AFTER the first revocation.
    const secondReq = fetchServerInfo(token);

    // Fresh sequence-guarded CAP verification rebinds the token while the second GET is in flight.
    const rebindSeq = getODataEtagInvalidationSeq();
    const reboundScope = bindVerifiedAuthScope(
      token,
      {
        profileId: PROFILE_A_ID,
        userId: USER_A_SUB,
        roles: ['hiker'],
        appMetadata: { provider: 'google' },
      },
      rebindSeq
    );
    expect(reboundScope).toBe(initialScope);
    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(true);
    odataEtagCache.set(
      reboundScope,
      serverInfoUrl,
      'W/"rebound-entry"',
      '{"version":"2.9.0","serverTime":"t2"}'
    );

    // Second request returns 401 -> must revoke the rebound persistent binding and clear its cache.
    resolveSecond401(mockResponse({ status: 401 }));
    await expect(secondReq).rejects.toThrow('Unauthorized');

    expect(isPersistableEtagScope(getAuthScopeKey(token))).toBe(false);
    expect(odataEtagCache.get(reboundScope, serverInfoUrl)).toBeUndefined();
    expect(odataEtagCache.exportSnapshot().entries).toEqual([]);
  });
});

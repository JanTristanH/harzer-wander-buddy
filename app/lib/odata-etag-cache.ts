import AsyncStorage from '@react-native-async-storage/async-storage';
import { appConfig } from '@/lib/config';

export const PUBLIC_ETAG_SCOPE = 'public';
export const ODATA_ETAG_CACHE_STORAGE_KEY = 'hwb-odata-etag-cache-v1';

export type ODataEtagCacheEntry = {
  etag: string;
  bodyText: string;
  byteLength: number;
};

export type ODataEtagCacheOptions = {
  maxEntries?: number;
  maxBytes?: number;
  onMutate?: () => void;
  onClearAll?: () => void;
};

export type ODataEtagCacheSnapshotEntry = {
  key: string;
  etag: string;
  bodyText: string;
};

export type ODataEtagCacheSnapshot = {
  version: 1;
  entries: ODataEtagCacheSnapshotEntry[];
};

const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_SNAPSHOT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_SNAPSHOT_MAX_ENTRIES = 40;
const PERSIST_DEBOUNCE_MS = 1000;
const BASE64URL_SEGMENT_RE = /^[A-Za-z0-9_-]+={0,2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_HTTP_ETAG_RE = /^(?:W\/)?"[^"\r\n\x00-\x1f\x7f]*"$/;
const PERSISTABLE_USER_SCOPE_RE = /^user:[0-9a-f]{64}$/;
const ALLOWED_SUPABASE_ALGS = new Set(['ES256', 'RS256']);
const VOLATILE_JWT_CLAIMS = new Set(['exp', 'iat', 'nbf', 'jti', 'auth_time', 'session_id']);
const SNAPSHOT_ENVELOPE_BYTES = 28; // '{"version":1,"entries":[]}' + safety margin

function firstPrimes(count: number): number[] {
  const primes: number[] = [];
  for (let candidate = 2; primes.length < count; candidate += 1) {
    let isPrime = true;
    for (let divisor = 2; divisor * divisor <= candidate; divisor += 1) {
      if (candidate % divisor === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) {
      primes.push(candidate);
    }
  }
  return primes;
}

const SHA256_PRIMES = firstPrimes(64);
const SHA256_INIT = SHA256_PRIMES.slice(0, 8).map((p) => Math.floor((Math.sqrt(p) % 1) * 0x100000000) >>> 0);
const SHA256_K = SHA256_PRIMES.map((p) => Math.floor((Math.cbrt(p) % 1) * 0x100000000) >>> 0);

function utf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const low = input.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Pure synchronous FIPS 180-4 SHA-256 returning 64 lowercase hex characters.
 */
export function sha256Hex(input: string): string {
  const data = utf8Bytes(input);
  const bitLen = data.length * 8;
  const paddedLength = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[data.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLength - 8, highBits, false);
  view.setUint32(paddedLength - 4, lowBits, false);

  const h = SHA256_INIT.slice();
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return h.map((word) => word.toString(16).padStart(8, '0')).join('');
}

function decodeBase64UrlSegment(segment: string): string | null {
  if (!segment || !BASE64URL_SEGMENT_RE.test(segment)) {
    return null;
  }

  const unpadded = segment.replace(/=+$/, '');
  if (unpadded.length % 4 === 1) {
    return null;
  }
  const normalized = unpadded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');

  try {
    if (typeof atob === 'function') {
      const binary = atob(padded);
      if (typeof TextDecoder !== 'undefined') {
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        return new TextDecoder('utf-8').decode(bytes);
      }
      return binary;
    }

    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return Buffer.from(padded, 'base64').toString('utf8');
    }
  } catch {
    return null;
  }

  return null;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',')}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const pairs: string[] = [];
  for (const key of keys) {
    const entryValue = record[key];
    if (entryValue === undefined) {
      continue;
    }
    pairs.push(`${JSON.stringify(key)}:${stableStringify(entryValue)}`);
  }
  return `{${pairs.join(',')}}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveTrustedSupabaseOrigin(): string | null {
  if (appConfig.authMode === 'basic' || !appConfig.supabaseUrl) {
    return null;
  }

  try {
    const parsed = new URL(appConfig.supabaseUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function tryBuildTrustedSupabaseIdentity(accessToken: string): string | null {
  const supabaseOrigin = resolveTrustedSupabaseOrigin();
  if (!supabaseOrigin) {
    return null;
  }

  const segments = accessToken.split('.');
  if (segments.length !== 3 || !segments[0] || !segments[1] || !segments[2]) {
    return null;
  }

  if (!BASE64URL_SEGMENT_RE.test(segments[2])) {
    return null;
  }

  const decodedHeader = decodeBase64UrlSegment(segments[0]);
  const decodedPayload = decodeBase64UrlSegment(segments[1]);
  if (!decodedHeader || !decodedPayload) {
    return null;
  }

  let header: unknown;
  let payload: unknown;
  try {
    header = JSON.parse(decodedHeader);
    payload = JSON.parse(decodedPayload);
  } catch {
    return null;
  }

  if (!isPlainObject(header) || !isPlainObject(payload)) {
    return null;
  }

  if (typeof header.alg !== 'string' || !ALLOWED_SUPABASE_ALGS.has(header.alg)) {
    return null;
  }

  const expectedIssuer = `${supabaseOrigin}/auth/v1`;
  if (
    payload.iss !== expectedIssuer ||
    payload.aud !== 'authenticated' ||
    payload.role !== 'authenticated' ||
    payload.is_anonymous === true ||
    typeof payload.sub !== 'string' ||
    !UUID_RE.test(payload.sub)
  ) {
    return null;
  }

  // Bind every non-volatile claim (including tenant/org/role/app_metadata claims)
  // with unambiguous JSON serialization so array boundaries and custom claims never alias.
  const stableClaims: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!VOLATILE_JWT_CLAIMS.has(key) && value !== undefined) {
      stableClaims[key] = value;
    }
  }

  return stableStringify({
    v: 1,
    provider: 'supabase',
    backendUrl: appConfig.backendUrl,
    authMode: appConfig.authMode,
    supabaseOrigin,
    claims: stableClaims,
  });
}

export function isPersistableEtagScope(scope: string): boolean {
  return scope === PUBLIC_ETAG_SCOPE || PERSISTABLE_USER_SCOPE_RE.test(scope);
}

/**
 * Produces a collision-resistant SHA-256 scope key for an auth token without
 * storing the raw token. Only tokens matching the configured Supabase project
 * authorization contract receive a refresh-stable persistable `user:` scope;
 * all other credentials (Basic, opaque, unsigned, or untrusted-issuer tokens)
 * receive an exact in-memory-only `auth-mem:` scope that is never persisted.
 * Note: CAP still verifies live server-side roles on every conditional GET and
 * computes ETags over the authorized response body before returning 304.
 */
export function getAuthScopeKey(accessToken?: string | null): string {
  if (!accessToken) {
    return PUBLIC_ETAG_SCOPE;
  }

  const supabaseIdentity = tryBuildTrustedSupabaseIdentity(accessToken);
  if (supabaseIdentity !== null) {
    return `user:${sha256Hex(supabaseIdentity)}`;
  }

  const fallbackIdentity = stableStringify({
    v: 1,
    provider: 'ephemeral',
    backendUrl: appConfig.backendUrl,
    authMode: appConfig.authMode,
    token: accessToken,
  });
  return `auth-mem:${sha256Hex(fallbackIdentity)}`;
}

function measureStringBytes(value: string): number {
  return utf8Bytes(value).byteLength;
}

export function isValidHttpEtag(etag: unknown): etag is string {
  if (typeof etag !== 'string') {
    return false;
  }
  const trimmed = etag.trim();
  return trimmed.length > 0 && VALID_HTTP_ETAG_RE.test(trimmed);
}

function isValidJsonBodyText(bodyText: unknown): bodyText is string {
  if (typeof bodyText !== 'string' || bodyText.length === 0) {
    return false;
  }
  try {
    JSON.parse(bodyText);
    return true;
  } catch {
    return false;
  }
}

function isValidCacheKey(key: unknown, requirePersistableScope = false): key is string {
  if (typeof key !== 'string') {
    return false;
  }
  const separatorIndex = key.indexOf('\0');
  if (separatorIndex <= 0 || separatorIndex >= key.length - 1) {
    return false;
  }
  const scope = key.slice(0, separatorIndex);
  const url = key.slice(separatorIndex + 1);
  if (requirePersistableScope && !isPersistableEtagScope(scope)) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export class ODataEtagCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly onMutate?: () => void;
  private readonly onClearAll?: () => void;
  private readonly entries = new Map<string, ODataEtagCacheEntry>();
  private totalBytes = 0;

  constructor(options: ODataEtagCacheOptions = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.onMutate = options.onMutate;
    this.onClearAll = options.onClearAll;
  }

  private buildKey(scope: string, url: string): string {
    return `${scope}\0${url}`;
  }

  get(scope: string, url: string): ODataEtagCacheEntry | undefined {
    const key = this.buildKey(scope, url);
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }

    // Refresh LRU order.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(scope: string, url: string, etag: string, bodyText: string): void {
    if (!isValidHttpEtag(etag)) {
      return;
    }
    const normalizedEtag = etag.trim();

    const key = this.buildKey(scope, url);
    const byteLength = measureStringBytes(bodyText);

    const existing = this.entries.get(key);
    let mutated = false;
    if (existing) {
      this.totalBytes -= existing.byteLength;
      this.entries.delete(key);
      mutated = true;
    }

    if (byteLength > this.maxBytes || this.maxEntries <= 0) {
      if (mutated) {
        this.onMutate?.();
      }
      return;
    }

    this.entries.set(key, {
      etag: normalizedEtag,
      bodyText,
      byteLength,
    });
    this.totalBytes += byteLength;
    mutated = true;

    while (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const oldest = this.entries.get(oldestKey);
      if (oldest) {
        this.totalBytes -= oldest.byteLength;
      }
      this.entries.delete(oldestKey);
    }

    if (mutated) {
      this.onMutate?.();
    }
  }

  delete(scope: string, url: string): void {
    const key = this.buildKey(scope, url);
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.byteLength;
      this.entries.delete(key);
      this.onMutate?.();
    }
  }

  clear(scope?: string): void {
    if (!scope) {
      this.entries.clear();
      this.totalBytes = 0;
      this.onClearAll?.();
      return;
    }

    const prefix = `${scope}\0`;
    let removed = false;
    for (const [key, entry] of this.entries.entries()) {
      if (key.startsWith(prefix)) {
        this.totalBytes -= entry.byteLength;
        this.entries.delete(key);
        removed = true;
      }
    }
    if (removed) {
      this.onMutate?.();
    }
  }

  exportSnapshot(
    maxSerializedBytes = DEFAULT_SNAPSHOT_MAX_BYTES,
    maxEntries = DEFAULT_SNAPSHOT_MAX_ENTRIES
  ): ODataEtagCacheSnapshot {
    if (maxSerializedBytes < SNAPSHOT_ENVELOPE_BYTES || maxEntries <= 0 || this.entries.size === 0) {
      return { version: 1, entries: [] };
    }

    const allEntries = Array.from(this.entries.entries());
    const selected: ODataEtagCacheSnapshotEntry[] = [];
    let serializedBytes = measureStringBytes('{"version":1,"entries":[]}');

    // Walk from most-recently-used to least-recently-used within full serialized JSON budget.
    for (let i = allEntries.length - 1; i >= 0; i -= 1) {
      if (selected.length >= maxEntries || serializedBytes >= maxSerializedBytes) {
        break;
      }
      const [key, entry] = allEntries[i];
      const separatorIndex = key.indexOf('\0');
      const scope = separatorIndex > 0 ? key.slice(0, separatorIndex) : '';
      if (!isPersistableEtagScope(scope) || !isValidHttpEtag(entry.etag)) {
        continue;
      }
      const snapshotEntry: ODataEtagCacheSnapshotEntry = {
        key,
        etag: entry.etag,
        bodyText: entry.bodyText,
      };
      const entrySerializedBytes =
        measureStringBytes(JSON.stringify(snapshotEntry)) + (selected.length > 0 ? 1 : 0);
      if (serializedBytes + entrySerializedBytes > maxSerializedBytes) {
        continue;
      }
      selected.push(snapshotEntry);
      serializedBytes += entrySerializedBytes;
    }

    // Reverse back to oldest-to-newest so hydration preserves LRU order.
    selected.reverse();
    return { version: 1, entries: selected };
  }

  hydrateSnapshot(snapshot: unknown): void {
    if (
      !isPlainObject(snapshot) ||
      snapshot.version !== 1 ||
      !Array.isArray(snapshot.entries) ||
      this.maxEntries <= 0 ||
      this.maxBytes <= 0
    ) {
      return;
    }

    const availableEntries = this.maxEntries - this.entries.size;
    const availableBytes = this.maxBytes - this.totalBytes;
    if (availableEntries <= 0 || availableBytes <= 0) {
      return;
    }

    const dedupedValid = new Map<string, ODataEtagCacheEntry>();
    for (const item of snapshot.entries) {
      if (!isPlainObject(item)) {
        continue;
      }
      if (
        !isValidCacheKey(item.key, true) ||
        !isValidHttpEtag(item.etag) ||
        !isValidJsonBodyText(item.bodyText)
      ) {
        continue;
      }
      const normalizedEtag = item.etag.trim();
      // Never overwrite a fresher in-memory entry already present for the same key.
      if (this.entries.has(item.key)) {
        continue;
      }
      const byteLength = measureStringBytes(item.bodyText);
      if (byteLength > availableBytes) {
        continue;
      }
      if (dedupedValid.has(item.key)) {
        dedupedValid.delete(item.key);
      }
      dedupedValid.set(item.key, {
        etag: normalizedEtag,
        bodyText: item.bodyText,
        byteLength,
      });
    }

    if (dedupedValid.size === 0) {
      return;
    }

    const candidates = Array.from(dedupedValid.entries());
    const toInsert: [string, ODataEtagCacheEntry][] = [];
    let usedBytes = 0;

    // Pick the most-recently-used candidates that fit in remaining capacity.
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      if (toInsert.length >= availableEntries || usedBytes >= availableBytes) {
        break;
      }
      const [key, entry] = candidates[i];
      if (usedBytes + entry.byteLength > availableBytes) {
        continue;
      }
      toInsert.push([key, entry]);
      usedBytes += entry.byteLength;
    }

    if (toInsert.length === 0) {
      return;
    }

    toInsert.reverse();

    // Place hydrated entries ahead of existing in-memory entries so fresher
    // in-memory entries stay most-recently-used.
    const existingEntries = Array.from(this.entries.entries());
    this.entries.clear();
    for (const [key, entry] of toInsert) {
      this.entries.set(key, entry);
      this.totalBytes += entry.byteLength;
    }
    for (const [key, entry] of existingEntries) {
      this.entries.set(key, entry);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }
}

let persistEpoch = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersistWrite: Promise<void> = Promise.resolve();

export function getODataEtagCacheGeneration(): number {
  return persistEpoch;
}

export function isODataEtagCacheGenerationCurrent(generation: number): boolean {
  return generation === persistEpoch;
}

function cancelPendingPersistTimer(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
}

function queuePersistOperation(operation: () => Promise<void>): Promise<void> {
  const next = pendingPersistWrite.then(operation);
  pendingPersistWrite = next.catch(() => undefined);
  return next;
}

function schedulePersistODataEtagCache(): void {
  cancelPendingPersistTimer();
  const scheduledEpoch = persistEpoch;
  const timer = setTimeout(() => {
    persistTimer = null;
    if (scheduledEpoch !== persistEpoch) {
      return;
    }
    void queuePersistOperation(async () => {
      if (scheduledEpoch !== persistEpoch) {
        return;
      }
      try {
        const snapshot = odataEtagCache.exportSnapshot();
        const serialized = JSON.stringify(snapshot);
        if (
          scheduledEpoch !== persistEpoch ||
          measureStringBytes(serialized) > DEFAULT_SNAPSHOT_MAX_BYTES
        ) {
          return;
        }
        await AsyncStorage.setItem(ODATA_ETAG_CACHE_STORAGE_KEY, serialized);
      } catch {
        // Best-effort persistence: ignore storage errors.
      }
    });
  }, PERSIST_DEBOUNCE_MS);

  if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref();
  }
  persistTimer = timer;
}

export const odataEtagCache = new ODataEtagCache({
  onMutate: schedulePersistODataEtagCache,
  onClearAll: () => {
    cancelPendingPersistTimer();
    persistEpoch += 1;
  },
});

export async function hydrateODataEtagCache(): Promise<void> {
  const hydrationEpoch = persistEpoch;
  try {
    // Wait for any already-queued write/remove operation (such as an in-flight
    // clearPersistedODataEtagCache removal) before reading storage, without
    // blocking subsequent clear operations behind a slow getItem read.
    await pendingPersistWrite;
    if (hydrationEpoch !== persistEpoch) {
      return;
    }
    const raw = await AsyncStorage.getItem(ODATA_ETAG_CACHE_STORAGE_KEY);
    if (!raw || hydrationEpoch !== persistEpoch) {
      return;
    }
    if (measureStringBytes(raw) > DEFAULT_SNAPSHOT_MAX_BYTES) {
      return;
    }
    const parsed: unknown = JSON.parse(raw);
    if (hydrationEpoch !== persistEpoch) {
      return;
    }
    odataEtagCache.hydrateSnapshot(parsed);
  } catch {
    // Best-effort hydration: swallow AsyncStorage and JSON errors.
  }
}

export async function clearPersistedODataEtagCache(): Promise<void> {
  cancelPendingPersistTimer();
  persistEpoch += 1;
  odataEtagCache.clear();
  await queuePersistOperation(async () => {
    try {
      await AsyncStorage.removeItem(ODATA_ETAG_CACHE_STORAGE_KEY);
    } catch {
      // Best-effort cleanup: ignore storage errors.
    }
  });
}

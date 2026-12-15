import AsyncStorage from '@react-native-async-storage/async-storage';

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
const DEFAULT_SNAPSHOT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_SNAPSHOT_MAX_ENTRIES = 40;
const PERSIST_DEBOUNCE_MS = 1000;
const BASE64URL_SEGMENT_RE = /^[A-Za-z0-9_-]+={0,2}$/;

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function dualHashHex(input: string): string {
  const h1 = fnv1a32(input, 0x811c9dc5).toString(16).padStart(8, '0');
  const h2 = fnv1a32(input, 0x9e3779b9).toString(16).padStart(8, '0');
  return `${h1}${h2}`;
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

function tryBuildJwtIdentity(accessToken: string): string | null {
  const segments = accessToken.split('.');
  if (segments.length !== 3 || !segments[0] || !segments[1] || !segments[2]) {
    return null;
  }

  const decodedPayload = decodeBase64UrlSegment(segments[1]);
  if (!decodedPayload) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodedPayload);
  } catch {
    return null;
  }

  if (!isPlainObject(parsed)) {
    return null;
  }

  const sub = typeof parsed.sub === 'string' ? parsed.sub : '';
  if (!sub.trim()) {
    return null;
  }

  const iss = typeof parsed.iss === 'string' ? parsed.iss : '';
  const aud =
    typeof parsed.aud === 'string'
      ? parsed.aud
      : Array.isArray(parsed.aud)
        ? parsed.aud.filter((item): item is string => typeof item === 'string').join(',')
        : '';
  const role = typeof parsed.role === 'string' ? parsed.role : '';
  const scope = typeof parsed.scope === 'string' ? parsed.scope : '';

  const parts = [
    `iss:${JSON.stringify(iss)}`,
    `sub:${JSON.stringify(sub)}`,
    `aud:${JSON.stringify(aud)}`,
    `role:${JSON.stringify(role)}`,
    `scope:${JSON.stringify(scope)}`,
  ];

  if (parsed.roles !== undefined) {
    parts.push(`roles:${stableStringify(parsed.roles)}`);
  }
  if (parsed.permissions !== undefined) {
    parts.push(`permissions:${stableStringify(parsed.permissions)}`);
  }
  if (parsed.app_metadata !== undefined) {
    parts.push(`app_metadata:${stableStringify(parsed.app_metadata)}`);
  }

  return parts.join('\0');
}

/**
 * Produces a short deterministic scope key for an auth token without storing
 * the raw token or colliding on shared JWT header prefixes.
 * For JWTs with a `sub` claim, derives a refresh-stable scope from stable
 * authorization claims so ETag entries survive token refreshes.
 */
export function getAuthScopeKey(accessToken?: string | null): string {
  if (!accessToken) {
    return PUBLIC_ETAG_SCOPE;
  }

  const jwtIdentity = tryBuildJwtIdentity(accessToken);
  if (jwtIdentity !== null) {
    return `user:${dualHashHex(jwtIdentity)}`;
  }

  return `auth:${dualHashHex(accessToken)}:${accessToken.length}`;
}

function measureStringBytes(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

function isValidCacheKey(key: unknown): key is string {
  if (typeof key !== 'string') {
    return false;
  }
  const separatorIndex = key.indexOf('\0');
  return separatorIndex > 0 && separatorIndex < key.length - 1;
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
    const normalizedEtag = etag.trim();
    if (!normalizedEtag) {
      return;
    }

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
    maxBytes = DEFAULT_SNAPSHOT_MAX_BYTES,
    maxEntries = DEFAULT_SNAPSHOT_MAX_ENTRIES
  ): ODataEtagCacheSnapshot {
    if (maxBytes <= 0 || maxEntries <= 0 || this.entries.size === 0) {
      return { version: 1, entries: [] };
    }

    const allEntries = Array.from(this.entries.entries());
    const selected: ODataEtagCacheSnapshotEntry[] = [];
    let usedBytes = 0;

    // Walk from most-recently-used to least-recently-used within budget.
    for (let i = allEntries.length - 1; i >= 0; i -= 1) {
      if (selected.length >= maxEntries || usedBytes >= maxBytes) {
        break;
      }
      const [key, entry] = allEntries[i];
      if (usedBytes + entry.byteLength > maxBytes) {
        continue;
      }
      selected.push({
        key,
        etag: entry.etag,
        bodyText: entry.bodyText,
      });
      usedBytes += entry.byteLength;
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
      if (!isValidCacheKey(item.key) || typeof item.etag !== 'string' || typeof item.bodyText !== 'string') {
        continue;
      }
      const normalizedEtag = item.etag.trim();
      if (!normalizedEtag) {
        continue;
      }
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
        if (scheduledEpoch !== persistEpoch) {
          return;
        }
        await AsyncStorage.setItem(ODATA_ETAG_CACHE_STORAGE_KEY, JSON.stringify(snapshot));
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
    const raw = await AsyncStorage.getItem(ODATA_ETAG_CACHE_STORAGE_KEY);
    if (!raw || hydrationEpoch !== persistEpoch) {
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

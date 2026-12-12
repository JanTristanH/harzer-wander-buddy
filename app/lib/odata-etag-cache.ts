export const PUBLIC_ETAG_SCOPE = 'public';

export type ODataEtagCacheEntry = {
  etag: string;
  bodyText: string;
  byteLength: number;
};

export type ODataEtagCacheOptions = {
  maxEntries?: number;
  maxBytes?: number;
};

const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Produces a short deterministic scope key for an auth token without storing
 * the raw token or colliding on shared JWT header prefixes.
 */
export function getAuthScopeKey(accessToken?: string | null): string {
  if (!accessToken) {
    return PUBLIC_ETAG_SCOPE;
  }

  const h1 = fnv1a32(accessToken, 0x811c9dc5).toString(16).padStart(8, '0');
  const h2 = fnv1a32(accessToken, 0x9e3779b9).toString(16).padStart(8, '0');
  return `auth:${h1}${h2}:${accessToken.length}`;
}

function measureStringBytes(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

export class ODataEtagCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly entries = new Map<string, ODataEtagCacheEntry>();
  private totalBytes = 0;

  constructor(options: ODataEtagCacheOptions = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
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
    if (existing) {
      this.totalBytes -= existing.byteLength;
      this.entries.delete(key);
    }

    if (byteLength > this.maxBytes || this.maxEntries <= 0) {
      return;
    }

    this.entries.set(key, {
      etag: normalizedEtag,
      bodyText,
      byteLength,
    });
    this.totalBytes += byteLength;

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
  }

  delete(scope: string, url: string): void {
    const key = this.buildKey(scope, url);
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.byteLength;
      this.entries.delete(key);
    }
  }

  clear(scope?: string): void {
    if (!scope) {
      this.entries.clear();
      this.totalBytes = 0;
      return;
    }

    const prefix = `${scope}\0`;
    for (const [key, entry] of this.entries.entries()) {
      if (key.startsWith(prefix)) {
        this.totalBytes -= entry.byteLength;
        this.entries.delete(key);
      }
    }
  }

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }
}

export const odataEtagCache = new ODataEtagCache();

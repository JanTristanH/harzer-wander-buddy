import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

// SecureStore limits values to 2048 UTF-8 bytes. Existing manifests only
// record the chunk count, so older sessions keep working until the next write.
function splitSecureValue(value: string) {
  const chunks: string[] = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const point = value.codePointAt(i)!;
    const size = point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
    if (bytes + size > 2048) {
      chunks.push(value.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += size;
    if (size === 4) i++;
  }
  chunks.push(value.slice(start));
  return chunks;
}

// Commit the manifest last so an interrupted write never mixes two sessions.
export function createChunkedStorage(store: { getItemAsync(k: string): Promise<string | null>; setItemAsync(k: string, v: string): Promise<void>; deleteItemAsync(k: string): Promise<void> }) {
  let pending: Promise<unknown> = Promise.resolve();
  const serialize = <T,>(work: () => Promise<T>) => {
    const result = pending.then(work); pending = result.catch(() => undefined); return result;
  };
  const readManifest = async (key: string): Promise<{ generation: string; count: number } | null> => {
    const raw = await store.getItemAsync(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!/^[a-f0-9-]+$/.test(value.generation) || !Number.isInteger(value.count) || value.count < 1 || value.count > 128) throw new Error('Invalid secure session');
    return value;
  };
  const removeChunks = async (key: string, old: Awaited<ReturnType<typeof readManifest>>) => {
    if (old) for (let i = 0; i < old.count; i++) await store.deleteItemAsync(`${key}.${old.generation}.${i}`);
  };
  return {
    getItem: (key: string) => serialize(async () => {
      const manifest = await readManifest(key);
      if (!manifest) return null;
      let value = '';
      for (let i = 0; i < manifest.count; i++) {
        const chunk = await store.getItemAsync(`${key}.${manifest.generation}.${i}`);
        if (chunk === null) throw new Error('Incomplete secure session');
        value += chunk;
      }
      return value;
    }),
    setItem: (key: string, value: string) => serialize(async () => {
      const old = await readManifest(key);
      const generation = Crypto.randomUUID();
      const chunks = splitSecureValue(value);
      const count = chunks.length;
      if (count > 128) throw new Error('Session exceeds secure storage capacity');
      try {
        for (let i = 0; i < count; i++) await store.setItemAsync(`${key}.${generation}.${i}`, chunks[i]);
        await store.setItemAsync(key, JSON.stringify({ generation, count }));
      } catch (error) {
        for (let i = 0; i < count; i++) await store.deleteItemAsync(`${key}.${generation}.${i}`).catch(() => undefined);
        throw error;
      }
      await removeChunks(key, old);
    }),
    removeItem: (key: string) => serialize(async () => {
      const old = await readManifest(key);
      await store.deleteItemAsync(key);
      await removeChunks(key, old);
    }),
  };
}
// Keep credentials in the current document only. Email links may open in a
// new tab, so only the short-lived PKCE verifier must survive navigation.
// Supabase uses its storage key as a BroadcastChannel name. Each document
// needs its own channel so another tab cannot replace the in-memory user.
export const documentPrefix = Platform.OS === 'web' ? `tab-${Math.random().toString(36).slice(2)}:` : '';

export function createWebAuthStorage(prefix = documentPrefix) {
  const verifierKey = (key: string) => key.startsWith(prefix) ? key.slice(prefix.length) : key;
  const values = new Map<string, string>();
  return {
    async getItem(key: string) {
      if (!key.endsWith('-code-verifier')) return values.get(key) ?? null;
      const raw = typeof localStorage !== 'undefined' && localStorage.getItem(verifierKey(key));
      if (!raw) return null;
      const { expires, value } = JSON.parse(raw) ?? {};
      if (expires > Date.now() && typeof value === 'string') return value;
      localStorage.removeItem(verifierKey(key));
      return null;
    },
    async setItem(key: string, value: string) {
      if (key.endsWith('-code-verifier')) {
        localStorage.setItem(verifierKey(key), JSON.stringify({ value, expires: Date.now() + 3600000 }));
      } else values.set(key, value);
    },
    async removeItem(key: string) {
      values.delete(key);
      if (key.endsWith('-code-verifier')) localStorage.removeItem(verifierKey(key));
    },
  };
}

export const authStorage = Platform.OS === 'web' ? createWebAuthStorage() : createChunkedStorage(SecureStore);

export async function clearLegacyAuthStorage() {
  if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('hwb-supabase-') && !key.endsWith('-code-verifier')) localStorage.removeItem(key);
    }
  }
  // Retired Auth0 credentials cannot be reused for this provider. Never read or log them.
  for (const key of ['hwb-auth-token-response', 'hwb-auth-token-response-metadata',
    'hwb-auth-token-response-access-token', 'hwb-auth-token-response-id-token',
    'hwb-auth-token-response-refresh-token', 'hwb-auth-pending-web-request']) {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key);
    } else await SecureStore.deleteItemAsync(key);
  }
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'hwb-offline-aes-v1';
const PREFIX = 'hwb-aes-v1:';
let pendingKey: Promise<AESEncryptionKey> | undefined;

async function loadKey() {
  const saved = await SecureStore.getItemAsync(KEY);
  if (saved) return AESEncryptionKey.import(saved, 'base64');
  const key = await AESEncryptionKey.generate();
  await SecureStore.setItemAsync(KEY, await key.encoded('base64'));
  return key;
}

function deviceKey() {
  // Concurrent queue, index and cache writes must all use the same key.
  return pendingKey ??= loadKey().catch(error => { pendingKey = undefined; throw error; });
}

export function isEncrypted(value: string) {
  return value.startsWith(PREFIX);
}

export async function seal(name: string, value: string) {
  const encoder = new TextEncoder();
  const data = await aesEncryptAsync(encoder.encode(value), await deviceKey(), {
    additionalData: encoder.encode(name),
  });
  return PREFIX + await data.combined('base64');
}

export async function unseal(name: string, value: string) {
  if (!isEncrypted(value)) return value; // Legacy JSON, migrated on read.
  const data = AESSealedData.fromCombined(value.slice(PREFIX.length));
  return new TextDecoder().decode(await aesDecryptAsync(data, await deviceKey(), {
    additionalData: new TextEncoder().encode(name),
  }));
}

// Serialize migration with subsequent writes and logout so an old read cannot
// resurrect deleted data. The file-based query cache has its own write queue.
let pending = Promise.resolve();
function enqueue<T>(operation: () => Promise<T>) {
  const result = pending.then(operation);
  pending = result.then(() => {}, () => {});
  return result;
}

export const privateStorage = {
  getItem: (name: string) => enqueue(async () => {
    const raw = await AsyncStorage.getItem(name);
    if (Platform.OS === 'web') {
      if (raw !== null) await AsyncStorage.removeItem(name);
      return typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(name);
    }
    if (raw === null) return null;
    if (isEncrypted(raw)) return unseal(name, raw);
    // Keep an existing outbox readable when the migration cannot be committed.
    // Retry on the next read. New writes always require successful encryption.
    try {
      await AsyncStorage.setItem(name, await seal(name, raw));
    } catch { /* leave the original intact */ }
    return raw;
  }),
  setItem: (name: string, value: string) => enqueue(async () => {
    if (Platform.OS === 'web') {
      sessionStorage.setItem(name, value);
      return;
    }
    await AsyncStorage.setItem(name, await seal(name, value));
  }),
  removeItem: (name: string) => enqueue(async () => {
    if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') sessionStorage.removeItem(name);
    await AsyncStorage.removeItem(name);
  }),
  getAllKeys: () => enqueue(async () => {
    const keys = await AsyncStorage.getAllKeys();
    return Platform.OS === 'web' && typeof sessionStorage !== 'undefined'
      ? [...keys, ...Object.keys(sessionStorage)] : keys;
  }),
  multiRemove: (keys: string[]) => enqueue(async () => {
    if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') {
      for (const key of keys) sessionStorage.removeItem(key);
    }
    await AsyncStorage.multiRemove(keys);
  }),
};

// A confirmation link can open in another tab. These expiring drafts must
// survive that handoff, unlike authenticated caches and credentials.
export const draftStorage = Platform.OS === 'web' ? AsyncStorage : privateStorage;

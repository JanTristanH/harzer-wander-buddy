import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { appConfig } from '@/lib/config';

type Entry = Record<string, unknown>;
const queueKey = (prefix: string, owner: string) =>
  `${prefix}:${encodeURIComponent(appConfig.backendUrl)}:${encodeURIComponent(owner)}`;

async function readEntries(key: string): Promise<Entry[] | null> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return parsed?.version === 1 && Array.isArray(parsed.entries) ? parsed.entries : null;
}

async function moveQueue(prefix: string, from: string, to: string, identity: (entry: Entry) => unknown) {
  const fromKey = queueKey(prefix, from);
  const source = await readEntries(fromKey);
  if (!source?.length) return;
  const target = (await readEntries(queueKey(prefix, to))) ?? [];
  const known = new Set(target.map(identity));
  // Entries already queued for the surviving profile win; conflicts keep their metadata.
  const merged = [...target, ...source.filter((entry) => !known.has(identity(entry)))];
  await AsyncStorage.setItem(queueKey(prefix, to), JSON.stringify({ version: 1, entries: merged }));
  await AsyncStorage.removeItem(fromKey);
}

/**
 * After an account takeover the internal profile ID changes. Offline visits and notes are
 * stored per profile ID, so move anything still pending on this device to the surviving ID
 * before the queues for the new ID are opened. Visits keep their IDs and sync idempotently.
 */
export async function migrateOfflineQueues(from: string | null | undefined, to: string | null | undefined) {
  if (Platform.OS === 'web' || !from || !to || from === to) return;
  await moveQueue('hwb-offline-visits-v1', from, to, (entry) => entry.id);
  await moveQueue('hwb-offline-notes-v1', from, to, (entry) => entry.stampId);
}

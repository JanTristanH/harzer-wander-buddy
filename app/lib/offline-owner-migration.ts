import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { appConfig } from '@/lib/config';

type Entry = Record<string, unknown>;
const NOTE_LIMIT = 500;
const MARKER_PREFIX = 'hwb-offline-owner-migration-v1:';
const queueKey = (prefix: string, owner: string) =>
  `${prefix}:${encodeURIComponent(appConfig.backendUrl)}:${encodeURIComponent(owner)}`;
const markerKey = (from: string, to: string) =>
  `${MARKER_PREFIX}${encodeURIComponent(appConfig.backendUrl)}:${encodeURIComponent(from)}`
  + `>${encodeURIComponent(to)}`;

async function readEntries(key: string): Promise<Entry[] | null> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (parsed?.version !== 1 || !Array.isArray(parsed.entries)) throw new Error('Offline queue unreadable');
  return parsed.entries;
}

const writeEntries = (key: string, entries: Entry[]) =>
  AsyncStorage.setItem(key, JSON.stringify({ version: 1, entries }));

/** Combines two pending notes for one stamp. Returns null when they do not fit into one note. */
function combineNotes(target: Entry, source: Entry): Entry | null {
  const a = String(target.note ?? '').trim();
  const b = String(source.note ?? '').trim();
  // Idempotent: a retry after a partly failed migration must not append the same text again.
  const alreadyMerged = a === b || a.endsWith(`\n\n${b}`);
  const note = !a ? b : !b || alreadyMerged ? a : `${a}\n\n${b}`;
  if (note === a && a) return target;
  if (note.length > NOTE_LIMIT) return null;
  // Keep a server conflict visible; otherwise the combined text is simply pending again.
  return { ...target, note, revision: Number(target.revision ?? 0) + 1,
    status: target.status === 'conflict' ? 'conflict' : 'pending' };
}

async function moveQueue(prefix: string, from: string, to: string, kind: 'visits' | 'notes') {
  const fromKey = queueKey(prefix, from);
  const source = await readEntries(fromKey);
  if (!source?.length) return;
  const toKey = queueKey(prefix, to);
  const target = [...((await readEntries(toKey)) ?? [])];
  const leftover: Entry[] = [];
  for (const entry of source) {
    if (kind === 'visits') {
      // Visit IDs are server IDs, so the same visit is never queued twice.
      if (!target.some((item) => item.id === entry.id)) target.push(entry);
      continue;
    }
    const index = target.findIndex((item) => item.stampId === entry.stampId);
    if (index < 0) { target.push(entry); continue; }
    const combined = combineNotes(target[index], entry);
    if (combined) target[index] = combined; else leftover.push(entry);
  }
  await writeEntries(toKey, target);
  // Never delete what could not be merged; it stays on the device for support/recovery.
  if (leftover.length) await writeEntries(fromKey, leftover);
  else await AsyncStorage.removeItem(fromKey);
}

async function runMigration(from: string, to: string) {
  await moveQueue('hwb-offline-visits-v1', from, to, 'visits');
  await moveQueue('hwb-offline-notes-v1', from, to, 'notes');
}

/**
 * After an account takeover the internal profile ID changes. Offline visits and notes are
 * stored per profile ID, so move anything still pending on this device to the surviving ID
 * before the queues for the new ID are opened. A persistent marker makes a failed attempt
 * (e.g. a temporary storage error) resume on the next profile load.
 */
export async function migrateOfflineQueues(from: string | null | undefined, to: string | null | undefined) {
  if (Platform.OS === 'web') return;
  if (from && to && from !== to) await AsyncStorage.setItem(markerKey(from, to), JSON.stringify({ from, to }));
  const markers = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(MARKER_PREFIX)
    && key.startsWith(`${MARKER_PREFIX}${encodeURIComponent(appConfig.backendUrl)}:`));
  for (const key of markers) {
    const raw = await AsyncStorage.getItem(key);
    const pending = raw ? JSON.parse(raw) as { from?: string; to?: string } : null;
    if (pending?.from && pending.to) await runMigration(pending.from, pending.to);
    await AsyncStorage.removeItem(key);
  }
}

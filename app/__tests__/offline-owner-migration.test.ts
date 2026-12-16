import AsyncStorage from '@react-native-async-storage/async-storage';

import { appConfig } from '@/lib/config';
import { migrateOfflineQueues } from '@/lib/offline-owner-migration';

const key = (prefix: string, owner: string) =>
  `${prefix}:${encodeURIComponent(appConfig.backendUrl)}:${encodeURIComponent(owner)}`;
const read = async (k: string) => JSON.parse((await AsyncStorage.getItem(k)) ?? 'null');

beforeEach(() => AsyncStorage.clear());

test('pending visits and notes follow the profile to its surviving ID', async () => {
  const from = 'supabase|new', to = 'auth0|legacy';
  const visit = (id: string) => ({ id, stamp: { ID: 's1', name: 'A' }, visitedAt: '2026-12-01T10:00:00.000Z', status: 'pending' });
  await AsyncStorage.setItem(key('hwb-offline-visits-v1', from), JSON.stringify({ version: 1, entries: [visit('a'), visit('b')] }));
  await AsyncStorage.setItem(key('hwb-offline-visits-v1', to), JSON.stringify({ version: 1, entries: [visit('b')] }));
  const conflict = { stampId: 's1', revision: 2, note: 'neu', base: null, status: 'conflict', remote: null };
  await AsyncStorage.setItem(key('hwb-offline-notes-v1', from), JSON.stringify({ version: 1, entries: [conflict] }));

  await migrateOfflineQueues(from, to);

  expect((await read(key('hwb-offline-visits-v1', to))).entries.map((e: { id: string }) => e.id)).toEqual(['b', 'a']);
  expect((await read(key('hwb-offline-notes-v1', to))).entries).toEqual([conflict]);
  expect(await AsyncStorage.getItem(key('hwb-offline-visits-v1', from))).toBeNull();
  expect(await AsyncStorage.getItem(key('hwb-offline-notes-v1', from))).toBeNull();
});

test('nothing happens when the profile ID is unchanged', async () => {
  await AsyncStorage.setItem(key('hwb-offline-visits-v1', 'same'), JSON.stringify({ version: 1, entries: [{ id: 'x' }] }));
  await migrateOfflineQueues('same', 'same');
  expect((await read(key('hwb-offline-visits-v1', 'same'))).entries).toHaveLength(1);
});

test('colliding notes for one stamp are combined; too long ones stay on the device', async () => {
  const from = 'supabase|n', to = 'auth0|l';
  const note = (stampId: string, text: string) => ({ stampId, revision: 1, note: text, base: null, status: 'pending' });
  await AsyncStorage.setItem(key('hwb-offline-notes-v1', to), JSON.stringify({ version: 1,
    entries: [note('s1', 'alt'), note('s2', 'x'.repeat(400))] }));
  await AsyncStorage.setItem(key('hwb-offline-notes-v1', from), JSON.stringify({ version: 1,
    entries: [note('s1', 'neu'), note('s2', 'y'.repeat(200))] }));

  await migrateOfflineQueues(from, to);

  const merged = (await read(key('hwb-offline-notes-v1', to))).entries;
  expect(merged[0]).toMatchObject({ stampId: 's1', note: 'alt\n\nneu', revision: 2, status: 'pending' });
  expect(merged[1].note).toBe('x'.repeat(400));
  expect((await read(key('hwb-offline-notes-v1', from))).entries).toEqual([note('s2', 'y'.repeat(200))]);
});

test('a failed migration is resumed on the next profile load', async () => {
  const from = 'supabase|r', to = 'auth0|r';
  const visit = { id: 'v', stamp: { ID: 's', name: 'S' }, visitedAt: '2026-12-01T10:00:00.000Z', status: 'pending' };
  await AsyncStorage.setItem(key('hwb-offline-visits-v1', from), JSON.stringify({ version: 1, entries: [visit] }));
  const setItem = AsyncStorage.setItem as jest.Mock;
  const original = setItem.getMockImplementation()!;
  // First write (the resume marker) succeeds, the queue write then fails.
  setItem.mockImplementationOnce(original).mockImplementationOnce(async () => { throw new Error('disk full'); });
  await expect(migrateOfflineQueues(from, to)).rejects.toThrow('disk full');
  expect(await AsyncStorage.getItem(key('hwb-offline-visits-v1', to))).toBeNull();

  await migrateOfflineQueues(null, null);

  expect((await read(key('hwb-offline-visits-v1', to))).entries).toEqual([visit]);
  expect(await AsyncStorage.getItem(key('hwb-offline-visits-v1', from))).toBeNull();
});

test('retrying a note merge after a failed cleanup does not duplicate text', async () => {
  const from = 'supabase|d', to = 'auth0|d';
  const note = (text: string, revision = 1) => ({ stampId: 's1', revision, note: text, base: null, status: 'pending' });
  await AsyncStorage.setItem(key('hwb-offline-notes-v1', to), JSON.stringify({ version: 1, entries: [note('ziel')] }));
  await AsyncStorage.setItem(key('hwb-offline-notes-v1', from), JSON.stringify({ version: 1, entries: [note('quelle')] }));
  const removeItem = AsyncStorage.removeItem as jest.Mock;
  removeItem.mockImplementationOnce(async () => { throw new Error('io'); });
  await expect(migrateOfflineQueues(from, to)).rejects.toThrow('io');

  await migrateOfflineQueues(null, null);

  expect((await read(key('hwb-offline-notes-v1', to))).entries).toEqual([note('ziel\n\nquelle', 2)]);
  expect(await AsyncStorage.getItem(key('hwb-offline-notes-v1', from))).toBeNull();
});

test('a shorter note contained in a longer one is still kept', async () => {
  const from = 'supabase|b', to = 'auth0|b';
  const note = (text: string) => ({ stampId: 's1', revision: 1, note: text, base: null, status: 'pending' });
  await AsyncStorage.setItem(key('hwb-offline-notes-v1', to), JSON.stringify({ version: 1, entries: [note('Brockenblick')] }));
  await AsyncStorage.setItem(key('hwb-offline-notes-v1', from), JSON.stringify({ version: 1, entries: [note('Brocken')] }));
  await migrateOfflineQueues(from, to);
  expect((await read(key('hwb-offline-notes-v1', to))).entries[0].note).toBe('Brockenblick\n\nBrocken');
});

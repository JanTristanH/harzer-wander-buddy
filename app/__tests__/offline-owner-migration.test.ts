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

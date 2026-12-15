import AsyncStorage from '@react-native-async-storage/async-storage';
import { addDogVisit, changeDogPass, editDogVisit, readDogVisits, registerDogCache, syncDogPass, type DogPass } from '@/lib/dog-visits';
import { clearOfflineCaches } from '@/lib/offline-cache-registry';

const empty: DogPass = { name: '', history: [], shared: false };
beforeEach(async () => { await AsyncStorage.clear(); });

it('imports a local name and legacy stamp only once, then restores server data without uploading stale copies', async () => {
  await AsyncStorage.setItem('@hwb:dog-name:a', 'Lotte');
  await AsyncStorage.setItem('@hwb:dog-visits:a', '["stamp"]');
  const response = { ...empty, name: 'Lotte', history: [{ id: 'legacy-stamp', stampId: 'stamp' }] };
  const send = jest.fn().mockResolvedValue(response);
  await syncDogPass('a', send);
  expect(send).toHaveBeenCalledWith([
    { type: 'profile', name: 'Lotte', migrate: true },
    { type: 'add', id: 'legacy-stamp', stampId: 'stamp' },
  ]);
  send.mockResolvedValue(empty);
  await syncDogPass('a', send);
  expect(send).toHaveBeenLastCalledWith([]);
  expect(await readDogVisits('a')).toEqual([]);
  expect(await AsyncStorage.getItem('@hwb:dog-visits:a')).toBeNull();
});

it('keeps offline changes through failures and merges changes made during upload', async () => {
  await addDogVisit('b', 'one');
  const [visit] = await readDogVisits('b');
  await expect(syncDogPass('b', async () => { throw new Error('offline'); })).rejects.toThrow('offline');
  const send = jest.fn().mockImplementationOnce(async () => {
    await editDogVisit('b', visit.id, null);
    return { ...empty, history: [visit] };
  }).mockResolvedValue(empty);
  await syncDogPass('b', send);
  expect(send.mock.calls[0][0]).toEqual([{ ...visit, type: 'add' }]);
  expect(send.mock.calls[1][0]).toEqual([{ type: 'delete', id: visit.id }]);
  expect(await readDogVisits('b')).toEqual([]);
});

it('does not repopulate the cache with a late response after logout', async () => {
  registerDogCache('c');
  await changeDogPass('c', { type: 'profile', name: 'Lotte' });
  await syncDogPass('c', async () => {
    await clearOfflineCaches();
    return { ...empty, name: 'Lotte', history: [{ id: '1', stampId: 'one' }] };
  });
  expect(await readDogVisits('c')).toEqual([]);
});

it('waits for the explicit visibility acknowledgement and never queues a failed opt-in', async () => {
  await changeDogPass('d', { type: 'profile', name: 'Lotte' });
  await expect(syncDogPass('d', async () => empty, true)).rejects.toThrow('Freigabe');
  const retry = jest.fn().mockResolvedValue({ ...empty, name: 'Lotte' });
  await syncDogPass('d', retry);
  expect(retry).toHaveBeenCalledWith([{ type: 'profile', name: 'Lotte' }]);
  const share = jest.fn().mockResolvedValue({ ...empty, name: 'Lotte', shared: true });
  await syncDogPass('d', share, true);
  expect(share).toHaveBeenCalledWith([{ type: 'share', shared: true }]);
});

import { createChunkedStorage } from '@/lib/auth-storage';
jest.mock('expo-crypto', () => ({ randomUUID: () => 'abcdef-1234' }));
function store() {
  const data = new Map<string, string>();
  return { data, getItemAsync: async (k: string) => data.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { if (Buffer.byteLength(v, 'utf8') > 2048) throw new Error('oversize'); data.set(k, v); },
    deleteItemAsync: async (k: string) => { data.delete(k); } };
}
it('roundtrips large native sessions with Unicode within the SecureStore limit and erases all chunks', async () => {
  const native = store(); const storage = createChunkedStorage(native);
  const value = JSON.stringify({ access_token: 'x'.repeat(6000), user: { name: '🥾'.repeat(2000) } });
  await storage.setItem('session', value);
  expect(await storage.getItem('session')).toBe(value);
  await storage.removeItem('session'); expect(native.data.size).toBe(0);
});
it('rejects incomplete storage instead of reconstructing mixed tokens', async () => {
  const native = store(); const storage = createChunkedStorage(native);
  await storage.setItem('session', 'x'.repeat(3000));
  native.data.delete('session.abcdef-1234.1');
  await expect(storage.getItem('session')).rejects.toThrow('Incomplete');
});
it('packs two native chunks without splitting a multibyte character', async () => {
  const native = store();
  const storage = createChunkedStorage(native);
  const value = 'a'.repeat(2042) + 'ä雪🥾' + 'b'.repeat(2044);
  await storage.setItem('session', value);
  expect(native.data.get('session.abcdef-1234.0')).toBe('a'.repeat(2042) + 'ä雪');
  expect(native.data.get('session.abcdef-1234.1')).toBe('🥾' + 'b'.repeat(2044));
  expect(await storage.getItem('session')).toBe(value);
});

it('reads legacy chunks, replaces them on refresh and serializes logout last', async () => {
  const native = store();
  const storage = createChunkedStorage(native);
  native.data.set('session', JSON.stringify({ generation: 'abc', count: 2 }));
  native.data.set('session.abc.0', 'a'.repeat(400));
  native.data.set('session.abc.1', 'old');
  expect(await storage.getItem('session')).toBe('a'.repeat(400) + 'old');

  const refreshed = 'b'.repeat(4000);
  const [, read] = await Promise.all([
    storage.setItem('session', refreshed),
    storage.getItem('session'),
    storage.removeItem('session'),
  ]);
  expect(read).toBe(refreshed);
  expect(native.data.size).toBe(0);
});

it('rejects malformed manifests before reading chunks', async () => {
  const native = store();
  native.data.set('session', JSON.stringify({ generation: 'abc', count: 129 }));
  await expect(createChunkedStorage(native).getItem('session')).rejects.toThrow('Invalid secure session');
});

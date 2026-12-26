import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { privateStorage, seal, unseal } from '@/lib/private-storage';

jest.unmock('@/lib/private-storage');
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn() }));
// Exercise Expo's AES-GCM implementation with WebCrypto in place of native JSI.
jest.mock('../node_modules/expo-crypto/src/aes/ExpoCryptoAES', () =>
  jest.requireActual('../node_modules/expo-crypto/src/aes/ExpoCryptoAES.web'));
jest.mock('expo-crypto', () => jest.requireActual('../node_modules/expo-crypto/src/aes'));

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: require('node:crypto').webcrypto });
});

it('migrates a Unicode outbox, shares one device key and binds ciphertext to its storage key', async () => {
  const raw = JSON.stringify({ note: 'Grüße vom Brocken 🥾' });
  await AsyncStorage.setItem('alice', raw);
  const [restored, file] = await Promise.all([privateStorage.getItem('alice'), seal('file', raw)]);
  expect(restored).toBe(raw);
  expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
  expect(await AsyncStorage.getItem('alice')).not.toContain('Brocken');
  expect(await privateStorage.getItem('alice')).toBe(raw);
  expect(await unseal('file', file)).toBe(raw);
  await expect(unseal('bob', file)).rejects.toThrow();
  await Promise.all([privateStorage.getItem('alice'), privateStorage.removeItem('alice')]);
  expect(await AsyncStorage.getItem('alice')).toBeNull();
});

it('retains a readable outbox after a failed migration and retries on the next read', async () => {
  const raw = '{"entries":[{"note":"pending"}]}';
  await AsyncStorage.setItem('pending', raw);
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
  expect(await privateStorage.getItem('pending')).toBe(raw);
  expect(await AsyncStorage.getItem('pending')).toBe(raw);
  expect(await privateStorage.getItem('pending')).toBe(raw);
  expect(await AsyncStorage.getItem('pending')).not.toContain('pending');
});

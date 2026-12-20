import * as AppleAuthentication from 'expo-apple-authentication';

import * as Crypto from 'expo-crypto';

import { hasAppleIdentity, providersForPlatform, requestAppleAuthorizationCode, signInWithApple } from '@/lib/apple-auth';

const mockSignInWithIdToken = jest.fn();
const mockUpdateUser = jest.fn();
const mockGetSession = jest.fn();
const mockGetSupabase = jest.fn(() => ({ auth: { signInWithIdToken: mockSignInWithIdToken, updateUser: mockUpdateUser, getSession: mockGetSession } }));
jest.mock('@/lib/supabase', () => ({ getSupabase: () => mockGetSupabase() }));
const mockConfig = { authMode: 'sso', supabaseUrl: 'https://test.supabase.co' };
jest.mock('@/lib/config', () => ({ get appConfig() { return mockConfig; } }));
jest.mock('expo-apple-authentication', () => ({
  signInAsync: jest.fn(),
  formatFullName: (name: { givenName?: string; familyName?: string }) => [name.givenName, name.familyName].filter(Boolean).join(' '),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => 'raw-nonce',
  digestStringAsync: jest.fn(async () => 'hashed-nonce'),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

const signInAsync = AppleAuthentication.signInAsync as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockConfig, { authMode: 'sso', supabaseUrl: 'https://test.supabase.co' });
  mockSignInWithIdToken.mockResolvedValue({ error: null });
  mockUpdateUser.mockResolvedValue({ error: null });
});

it('offers Apple only on iOS', () => {
  expect(providersForPlatform(['google', 'apple'], 'ios')).toEqual(['google', 'apple']);
  expect(providersForPlatform(['google', 'apple'], 'android')).toEqual(['google']);
  expect(providersForPlatform(['google', 'apple'], 'web')).toEqual(['google']);
});

it('signs in with the Apple ID token and the raw nonce whose hash Apple received', async () => {
  signInAsync.mockResolvedValue({ identityToken: 'id-token', authorizationCode: 'code', fullName: { givenName: 'Erika', familyName: 'Muster' } });
  await expect(signInWithApple()).resolves.toBe(true);
  expect(Crypto.digestStringAsync).toHaveBeenCalledWith('SHA-256', 'raw-nonce');
  expect(signInAsync).toHaveBeenCalledWith(expect.objectContaining({ nonce: 'hashed-nonce' }));
  expect(mockSignInWithIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'id-token', nonce: 'raw-nonce' });
  expect(mockUpdateUser).toHaveBeenCalledWith({ data: { full_name: 'Erika Muster' } });
});

it('treats a canceled Apple dialog as no sign-in and surfaces Supabase errors', async () => {
  signInAsync.mockRejectedValueOnce(Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' }));
  await expect(signInWithApple()).resolves.toBe(false);
  expect(mockSignInWithIdToken).not.toHaveBeenCalled();
  signInAsync.mockResolvedValue({ identityToken: 'id-token', fullName: null });
  mockSignInWithIdToken.mockResolvedValue({ error: new Error('provider disabled') });
  await expect(signInWithApple()).rejects.toThrow('provider disabled');
});

it('requests a fresh authorization code for account deletion', async () => {
  signInAsync.mockResolvedValueOnce({ authorizationCode: 'fresh-code' });
  await expect(requestAppleAuthorizationCode()).resolves.toBe('fresh-code');
  signInAsync.mockRejectedValueOnce(Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' }));
  await expect(requestAppleAuthorizationCode()).resolves.toBeNull();
});

it('signs in again without name or email, which Apple only sends the first time', async () => {
  signInAsync.mockResolvedValue({ identityToken: 'id-token', authorizationCode: 'code', fullName: null, email: null });
  await expect(signInWithApple()).resolves.toBe(true);
  expect(mockSignInWithIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'id-token', nonce: 'raw-nonce' });
  expect(mockUpdateUser).not.toHaveBeenCalled();
});

it('detects an Apple identity from the Supabase session', async () => {
  mockGetSession.mockResolvedValue({ data: { session: { user: { app_metadata: { providers: ['apple'] } } } } });
  await expect(hasAppleIdentity()).resolves.toBe(true);
  mockGetSession.mockResolvedValue({ data: { session: { user: { app_metadata: { providers: ['google'] }, identities: [] } } } });
  await expect(hasAppleIdentity()).resolves.toBe(false);
});

it('never touches Supabase in Basic mode or without Supabase configuration', async () => {
  mockConfig.authMode = 'basic';
  await expect(hasAppleIdentity()).resolves.toBe(false);
  mockConfig.authMode = 'sso';
  mockConfig.supabaseUrl = '';
  await expect(hasAppleIdentity()).resolves.toBe(false);
  expect(mockGetSupabase).not.toHaveBeenCalled();
});

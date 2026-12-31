import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';
import { OfflineVisitQueue } from '@/lib/offline-visit-queue';
import { supabaseStorageKey } from '@/lib/supabase';
import { AuthProvider, useAuth } from '@/lib/auth';
import {
  clearVerifiedAuthScopes,
  getAuthScopeKey,
  isPersistableEtagScope,
  odataEtagCache,
} from '@/lib/odata-etag-cache';
import { queryClient } from '@/lib/query-client';
import { fetchCurrentUserProfile } from '@/lib/api';
import { migrateOfflineQueues } from '@/lib/offline-owner-migration';
let mockOffline = false;
let mockRestoring = false;
const mockGetSession = jest.fn(async () => ({ data: { session: mockSession }, error: null }));
jest.mock('@tanstack/react-query', () => ({ useIsRestoring: () => mockRestoring }));
let mockSession: any = null;
let mockLinkListener: (event: { url: string }) => void;
let mockAuthListener: (event: string, session: any) => void;
const mockStorage = new Map<string, string>();
const mockExchange = jest.fn();
const mockGoogle = jest.fn();
const mockIdToken = jest.fn();
const mockOAuth = jest.fn();
const mockUpdateUser = jest.fn();
const mockAppleSignIn = jest.fn();
jest.mock('expo-apple-authentication', () => ({
  signInAsync: () => mockAppleSignIn(),
  formatFullName: (name: { givenName?: string }) => name.givenName ?? '',
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: (name: string) => name === 'HwbGoogleSignIn' ? { signIn: mockGoogle } : null,
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => 'raw-nonce',
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (algorithm: string, value: string) => algorithm + ':' + value,
}));
const mockSignOut = jest.fn(async () => ({ error: null }));
const mockRefreshStart = jest.fn(), mockRefreshStop = jest.fn();
const mockBrowser = jest.fn();
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn(), openAuthSessionAsync: (...args: unknown[]) => mockBrowser(...args) }));
jest.mock('expo-auth-session', () => ({ makeRedirectUri: () => 'harzerwanderbuddyapp://auth/callback' }));
jest.mock('expo-linking', () => ({ addEventListener: (_event: string, listener: typeof mockLinkListener) => { mockLinkListener = listener; return { remove: jest.fn() }; }, getInitialURL: async () => null }));
jest.mock('@/lib/config', () => ({ appConfig: { authMode: 'sso', backendUrl: 'https://app.harzer-wander-buddy.de', supabaseUrl: 'https://test.supabase.co', supabaseOAuthProviders: ['google', 'apple'] }, getMissingConfig: () => [] }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOffline: mockOffline }) }));
jest.mock('@/lib/auth-storage', () => ({ documentPrefix: '', clearLegacyAuthStorage: async () => {}, authStorage: {
  getItem: async (k: string) => mockStorage.get(k) ?? null,
  setItem: async (k: string, v: string) => { mockStorage.set(k, v); },
  removeItem: async (k: string) => { mockStorage.delete(k); },
} }));
jest.mock('@/lib/supabase', () => ({ supabaseStorageKey: jest.requireActual('@/lib/supabase').supabaseStorageKey, exchangeAuthCode: (code: string) => mockExchange(code), getSupabase: () => ({ auth: {
  getSession: mockGetSession,
  onAuthStateChange: (listener: typeof mockAuthListener) => { mockAuthListener = listener; return { data: { subscription: { unsubscribe: jest.fn() } } }; },
  startAutoRefresh: mockRefreshStart, stopAutoRefresh: mockRefreshStop, signOut: mockSignOut,
  signInWithIdToken: mockIdToken,
  signInWithOAuth: mockOAuth,
  updateUser: mockUpdateUser,
} }) }));
jest.mock('@/lib/api', () => ({ fetchCurrentUserProfile: jest.fn(), updateCurrentUserOnboardingCompleted: jest.fn(async () => { mockCompleted = true; }) }));
let mockCompleted = false;
jest.mock('@/lib/query-client', () => ({ queryClient: { cancelQueries: jest.fn(async () => {}), clear: jest.fn() } }));
jest.mock('@/lib/query-persistence', () => ({ clearPersistedQueryCache: jest.fn(async () => {}) }));
jest.mock('@/lib/offline-owner-migration', () => {
  const actual = jest.requireActual('@/lib/offline-owner-migration');
  return { ...actual, migrateOfflineQueues: jest.fn(actual.migrateOfflineQueues) };
});
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
const webReturn = 'https://app.harzer-wander-buddy.de/auth/callback';
const session = (id: string, expired = false) => ({ user: { id }, access_token: id, refresh_token: 'test-only', expires_at: expired ? 1 : Date.now() / 1000 + 300, expires_in: 300 });
const profileKey = (id: string) => `hwb-supabase-profile-https---test.supabase.co-${id}`;
function wrapper({ children }: React.PropsWithChildren) { return <AuthProvider>{children}</AuthProvider>; }
beforeEach(() => {
  jest.clearAllMocks(); mockStorage.clear(); clearVerifiedAuthScopes(); mockOffline = false; mockRestoring = false; mockSession = null;
  (fetchCurrentUserProfile as jest.Mock).mockImplementation(async id => ({ id: `internal-${id}`, name: id, onboardingCompleted: true }));
});
it.each([true, false])('starts signed out after changing auth projects and keeps pending stamps (offline=%s)', async offline => {
  mockOffline = offline;
  mockStorage.set('hwb-supabase-cache-owner', 'https://previous.supabase.co|alice');
  mockStorage.set('hwb-supabase-session-https---previous.supabase.co', JSON.stringify(session('alice')));
  const queue = 'hwb-offline-visits-v1:https%3A%2F%2Fapp.harzer-wander-buddy.de:internal-alice';
  const visit = {
    id: '11111111-1111-4111-8111-111111111111',
    stamp: { ID: 'stamp-1', name: 'Stempel 1' },
    visitedAt: '2026-10-20T08:12:00.000Z', status: 'pending',
  };
  await AsyncStorage.setItem(queue, JSON.stringify({ version: 1, entries: [visit] }));
  expect(supabaseStorageKey).toBe('hwb-supabase-session-https---test.supabase.co');
  if (!offline) mockGetSession.mockImplementationOnce(async () => ({
    data: { session: JSON.parse(mockStorage.get(supabaseStorageKey) ?? 'null') }, error: null,
  }));
  try {
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.isAuthenticated).toBe(false);
    expect(hook.result.current.authError).toBeNull();
    expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
    await hook.unmount();
    mockOffline = false;
    mockSession = session('alice');
    const again = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(again.result.current.currentUserProfile?.id).toBe('internal-alice'));
    const owner = again.result.current.currentUserProfile!.id;
    const restored = new OfflineVisitQueue(AsyncStorage,
      `hwb-offline-visits-v1:https%3A%2F%2Fapp.harzer-wander-buddy.de:${encodeURIComponent(owner)}`, owner);
    await restored.load();
    expect(restored.entries).toEqual([visit]);
  } finally {
    await AsyncStorage.removeItem(queue);
  }
});

it('keeps only the same owner offline profile and never returns an expired token for network writes', async () => {
  mockOffline = true; mockSession = session('alice', true);
  mockStorage.set(supabaseStorageKey, JSON.stringify(mockSession));
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
  mockStorage.set(profileKey('alice'), JSON.stringify({ id: 'internal-alice', name: 'Alice', onboardingCompleted: true }));
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice');
  expect(hook.result.current.canPerformWrites).toBe(false);
  expect(await hook.result.current.getValidAccessToken()).toBeNull();
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
});
it('clears personal caches before exposing another user and uses the backend internal ID', async () => {
  mockSession = session('alice');
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));
  await act(async () => { mockAuthListener('SIGNED_IN', session('bob')); });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-bob'));
  expect(queryClient.clear).toHaveBeenCalledTimes(2);
});
it('discards a profile request completing after logout and rejects delayed signed-in events', async () => {
  mockSession = session('alice');
  let resolve!: (profile: unknown) => void;
  (fetchCurrentUserProfile as jest.Mock).mockReturnValue(new Promise(r => { resolve = r; }));
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(fetchCurrentUserProfile).toHaveBeenCalled());
  await act(async () => { await hook.result.current.logout(); resolve({ id: 'internal-alice' }); mockAuthListener('TOKEN_REFRESHED', session('alice')); });
  await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(false));
  expect(hook.result.current.currentUserProfile).toBeNull();
  expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
});
it('does not let a hanging profile request block access tokens', async () => {
  mockSession = session('alice');
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
  mockStorage.set(profileKey('alice'), JSON.stringify({
    profile: { id: 'internal-alice', name: 'Alice', onboardingCompleted: true }, fetchedAt: Date.now(),
  }));
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.canPerformWrites).toBe(true));
  jest.useFakeTimers();
  try {
    (fetchCurrentUserProfile as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
    const token = hook.result.current.getValidAccessToken();
    await jest.advanceTimersByTimeAsync(5_000);
    expect(await token).toBe('alice');
    // The lost request is no longer shared: the next call asks again and gets an answer.
    expect(await hook.result.current.getValidAccessToken()).toBe('alice');
    expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(2);
  } finally { jest.useRealTimers(); }
});
it('marks password recovery so the login route shows the password update form', async () => {
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  await act(async () => { mockAuthListener('PASSWORD_RECOVERY', session('alice')); });
  await waitFor(() => expect(hook.result.current.passwordRecovery).toBe(true));
});

describe('Apple login on iOS', () => {
  async function login() {
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    await act(async () => { await hook.result.current.loginWithProvider?.('apple'); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    return hook.result;
  }

  it('loads the profile once, after the Apple name is stored', async () => {
    mockAppleSignIn.mockResolvedValueOnce({ identityToken: 'apple-id-token', fullName: { givenName: 'Erika' } });
    let storedName = 'Wanderbuddy';
    (fetchCurrentUserProfile as jest.Mock).mockImplementation(async () => ({ id: 'internal-alice', name: storedName, onboardingCompleted: false }));
    mockIdToken.mockImplementationOnce(async () => {
      mockSession = session('alice');
      mockAuthListener('SIGNED_IN', mockSession);
      return { error: null };
    });
    mockUpdateUser.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
      storedName = 'Erika';
      mockAuthListener('USER_UPDATED', mockSession);
      return { error: null };
    });
    const result = await login();
    expect(mockIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'apple-id-token', nonce: 'raw-nonce' });
    expect(result.current.currentUserProfile?.name).toBe('Erika');
    // A second load would interrupt the onboarding while it adopts a planned round.
    expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(false);
  });

  it('keeps waiting for the account when the connection is lost while the Apple name is stored', async () => {
    mockAppleSignIn.mockResolvedValueOnce({ identityToken: 'apple-id-token', fullName: { givenName: 'Erika' } });
    mockIdToken.mockImplementationOnce(async () => {
      mockSession = session('alice');
      mockStorage.set(supabaseStorageKey, JSON.stringify(mockSession));
      mockAuthListener('SIGNED_IN', mockSession);
      return { error: null };
    });
    let nameStored!: (result: { error: Error | null }) => void;
    mockUpdateUser.mockReturnValueOnce(new Promise(resolve => { nameStored = resolve; }));
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    await act(async () => { void hook.result.current.loginWithProvider?.('apple'); });
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalled());

    mockOffline = true;
    await hook.rerender(undefined);
    await waitFor(() => expect(hook.result.current.retryStart).toBeTruthy());
    await act(async () => { nameStored({ error: null }); });
    expect(hook.result.current.isAuthenticated).toBe(true);
    expect(hook.result.current.isLoading).toBe(true);

    mockOffline = false;
    await hook.rerender(undefined);
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.hasCompletedOnboarding).toBe(true);
  });

  it('stays signed out without an error when Apple is canceled', async () => {
    mockAppleSignIn.mockRejectedValueOnce(Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' }));
    const result = await login();
    expect(result.current.authError).toBeNull();
    expect(result.current.isAuthenticated).toBe(false);
  });
});

describe.each(['android', 'ios'])('%s Google login', platform => {
  const originalOS = Platform.OS;
  const originalClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-client';
    mockOAuth.mockResolvedValue({ data: { url: null }, error: null });
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    if (originalClientId === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    else process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = originalClientId;
  });

  async function login() {
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    await act(async () => { await hook.result.current.loginWithProvider?.('google'); });
    return hook.result;
  }

  it('keeps native Google sign-in on the production backend after changing auth projects', async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    mockGoogle.mockResolvedValueOnce(null);
    await login();
    expect(mockGoogle).toHaveBeenCalledWith(expect.stringMatching(/\.apps\.googleusercontent\.com$/), 'SHA-256:raw-nonce');
  });

  it('passes a hashed nonce to Google and the original to Supabase, then loads the profile', async () => {
    mockGoogle.mockResolvedValueOnce('google-id-token');
    mockIdToken.mockImplementationOnce(async () => {
      mockAuthListener('SIGNED_IN', session('alice'));
      return { error: null };
    });
    const result = await login();
    expect(mockGoogle).toHaveBeenCalledWith('web-client', 'SHA-256:raw-nonce');
    expect(mockIdToken).toHaveBeenCalledWith({ provider: 'google', token: 'google-id-token', nonce: 'raw-nonce' });
    expect(mockOAuth).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.currentUserProfile?.id).toBe('internal-alice'));
  });

  it('stops on cancellation without launching a second login', async () => {
    mockGoogle.mockResolvedValueOnce(null);
    const result = await login();
    expect(result.current.authError).toBeNull();
    expect(mockIdToken).not.toHaveBeenCalled();
    expect(mockOAuth).not.toHaveBeenCalled();
  });

  it('keeps browser OAuth available without a usable credential provider', async () => {
    const version = platform === 'ios' ? jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0') : null;
    mockGoogle.mockRejectedValueOnce(new Error('No credential provider'));
    mockOAuth.mockResolvedValue({ data: { url: 'https://test.supabase.co/authorize' }, error: null });
    mockBrowser.mockResolvedValueOnce({ type: 'success', url: `${webReturn}?code=valid` });
    mockExchange.mockResolvedValueOnce({ data: { session: session('alice') }, error: null });
    try {
      const result = await login();
      expect(mockOAuth).toHaveBeenCalledWith({
        provider: 'google', options: { redirectTo: webReturn, skipBrowserRedirect: true },
      });
      expect(mockBrowser).toHaveBeenCalledWith('https://test.supabase.co/authorize', webReturn, { preferUniversalLinks: true });
      expect(mockExchange).toHaveBeenCalledWith('valid');
      await waitFor(() => expect(result.current.currentUserProfile?.id).toBe('internal-alice'));
    } finally { version?.mockRestore(); }
  });

  if (platform === 'ios') it.each([
    ['repeats the sign-in with the own scheme while iOS has not confirmed the domain', 'Application is not associated with domain app.harzer-wander-buddy.de.', [webReturn, 'harzerwanderbuddyapp://auth/callback']],
    ['does not open the browser again after closing it', 'WebAuthenticationSession error 1.', [webReturn]],
  ])('%s', async (_name, error, redirects) => {
    const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0');
    mockGoogle.mockRejectedValueOnce(new Error('No credential provider'));
    mockOAuth.mockResolvedValue({ data: { url: 'https://test.supabase.co/authorize' }, error: null });
    mockBrowser.mockResolvedValueOnce({ type: 'cancel', error }).mockResolvedValueOnce({ type: 'cancel' });
    try {
      const result = await login();
      expect(mockBrowser.mock.calls.map(([, redirect]) => redirect)).toEqual(redirects);
      expect(mockOAuth.mock.calls.map(([{ options }]) => options.redirectTo)).toEqual(redirects);
      expect(result.current.authError).toBeNull();
    } finally { version.mockRestore(); }
  });

  it('reports a rejected ID token without retrying in the browser', async () => {
    mockGoogle.mockResolvedValueOnce('invalid');
    mockIdToken.mockResolvedValueOnce({ error: new Error('Rejected') });
    const result = await login();
    expect(result.current.authError).toContain('Anmeldung fehlgeschlagen');
    expect(mockOAuth).not.toHaveBeenCalled();
  });
});

it('only exchanges exact native callbacks, deduplicates codes and surfaces expired-link errors', async () => {
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  mockExchange.mockResolvedValueOnce({ data: { session: session('alice') }, error: null });
  await act(async () => {
    mockLinkListener({ url: 'otherapp://auth/callback?code=foreign' });
    mockLinkListener({ url: 'harzerwanderbuddyapp://auth/callback?code=valid' });
    mockLinkListener({ url: 'harzerwanderbuddyapp://auth/callback?code=valid' });
  });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));
  expect(mockExchange).toHaveBeenCalledTimes(1);
  expect(mockExchange).toHaveBeenCalledWith('valid');
  mockExchange.mockResolvedValueOnce({ data: { session: null }, error: { message: 'expired' } });
  await act(async () => { mockLinkListener({ url: 'harzerwanderbuddyapp://auth/callback?code=expired' }); });
  await waitFor(() => expect(hook.result.current.authError).toContain('abgelaufen'));
});

it('finishes the sign-in with the web address after a foreign link', async () => {
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  mockExchange.mockResolvedValueOnce({ data: { session: null }, error: { message: 'invalid' } });
  await act(async () => { mockLinkListener({ url: 'harzerwanderbuddyapp://auth/callback?code=foreign' }); });
  await waitFor(() => expect(hook.result.current.authError).toContain('abgelaufen'));
  mockExchange.mockResolvedValueOnce({ data: { session: session('alice') }, error: null });
  await act(async () => { mockLinkListener({ url: `${webReturn}?code=valid` }); });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));
  expect(hook.result.current.authError).toBeNull();
});

it('never hands an outbox a different SDK user token during account transition', async () => {
  mockSession = session('alice');
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));
  mockSession = session('bob');
  expect(await hook.result.current.getValidAccessToken()).toBeNull();
});

it('waits for query hydration before clearing a previous owner on an offline cold start', async () => {
  mockRestoring = true;
  mockOffline = true;
  mockStorage.set(supabaseStorageKey, JSON.stringify(session('bob', true)));
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
  mockStorage.set(profileKey('alice'), JSON.stringify({ id: 'internal-alice', name: 'Alice' }));
  mockStorage.set(profileKey('bob'), JSON.stringify({ id: 'internal-bob', name: 'Bob' }));
  const hook = await renderHook(useAuth, { wrapper });

  expect(hook.result.current.isLoading).toBe(true);
  expect(queryClient.clear).not.toHaveBeenCalled();
  mockRestoring = false;
  await hook.rerender({});

  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-bob'));
  expect(hook.result.current.canPerformWrites).toBe(false);
  expect(queryClient.clear).toHaveBeenCalledTimes(1);
  expect(mockGetSession).not.toHaveBeenCalled();
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
});

describe('start with a weak signal', () => {
  const profile = { id: 'internal-alice', name: 'Alice', onboardingCompleted: true };
  function storeExpiredSession(cachedProfile?: object) {
    mockStorage.set(supabaseStorageKey, JSON.stringify(session('alice', true)));
    mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
    if (cachedProfile) mockStorage.set(profileKey('alice'), JSON.stringify({ profile: cachedProfile, fetchedAt: 1 }));
  }
  function delaySession() {
    let answer!: (result: unknown) => void;
    mockGetSession.mockReturnValueOnce(new Promise<any>(resolve => { answer = resolve; }));
    return answer;
  }

  it('opens with the stored account while the token is renewed, then takes over the new token', async () => {
    storeExpiredSession(profile);
    const answer = delaySession();
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.currentUserProfile).toEqual(profile);
    expect(hook.result.current.canPerformWrites).toBe(false);
    // The expired token must not reach the server: its 401 would end the session.
    expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
    expect(queryClient.clear).not.toHaveBeenCalled();

    const renewed = { ...session('alice'), access_token: 'renewed' };
    await act(async () => { answer({ data: { session: renewed }, error: null }); });
    await waitFor(() => expect(hook.result.current.accessToken).toBe('renewed'));
    expect(hook.result.current.canPerformWrites).toBe(true);
    expect(hook.result.current.isLoading).toBe(false);
  });

  it('stays signed in when renewing the token fails', async () => {
    storeExpiredSession(profile);
    const answer = delaySession();
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    await act(async () => { answer({ data: { session: null }, error: new Error('Aborted') }); });
    expect(hook.result.current.isAuthenticated).toBe(true);
    expect(hook.result.current.authError).toBeNull();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockStorage.has(supabaseStorageKey)).toBe(true);
  });

  it('offers another attempt instead of the onboarding while the account is unknown', async () => {
    storeExpiredSession();
    const answer = delaySession();
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(true));
    await act(async () => { answer({ data: { session: null }, error: new Error('Aborted') }); });
    await waitFor(() => expect(hook.result.current.retryStart).toBeTruthy());
    // Still loading: the start route would send an existing account to the onboarding.
    expect(hook.result.current.isLoading).toBe(true);
    expect(mockSignOut).not.toHaveBeenCalled();

    mockSession = session('alice');
    await act(async () => { hook.result.current.retryStart?.(); });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.retryStart).toBeNull();
    expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice');
  });

  it('does not send an existing account to the onboarding when its profile fails to load after signing in', async () => {
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    (fetchCurrentUserProfile as jest.Mock).mockRejectedValueOnce(new Error('Aborted'));
    mockSession = session('alice');
    await act(async () => { mockAuthListener('SIGNED_IN', mockSession); });
    await waitFor(() => expect(hook.result.current.retryStart).toBeTruthy());
    expect(hook.result.current.isAuthenticated).toBe(true);
    expect(hook.result.current.isLoading).toBe(true);

    await act(async () => { hook.result.current.retryStart?.(); });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.retryStart).toBeNull();
    expect(hook.result.current.hasCompletedOnboarding).toBe(true);
  });

  it.each([
    ['without a stored profile', null, 'profile'],
    ['with an unfinished stored profile', { id: 'internal-alice', name: 'Alice', onboardingCompleted: false }, 'profile'],
    ['before the profile is requested', null, 'migration'],
    ['before the session is applied', null, 'event'],
  ])('keeps waiting for the account when the connection is lost right after signing in, %s', async (_name, profile, during) => {
    if (profile) {
      mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
      mockStorage.set(profileKey('alice'), JSON.stringify(profile));
    }
    let abort!: (error?: Error) => void;
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    mockSession = session('alice');
    mockStorage.set(supabaseStorageKey, JSON.stringify(mockSession));
    if (during === 'event') {
      mockAuthListener('SIGNED_IN', mockSession);
      abort = () => {};
    } else if (during === 'migration') {
      // The migration of older offline entries holds up the sign-in while the connection drops.
      let migrate!: () => void;
      (migrateOfflineQueues as jest.Mock).mockClear();
      (migrateOfflineQueues as jest.Mock).mockReturnValueOnce(new Promise<void>(resolve => { migrate = resolve; }));
      await act(async () => { mockAuthListener('SIGNED_IN', mockSession); });
      await waitFor(() => expect(migrateOfflineQueues).toHaveBeenCalled());
      abort = migrate;
    } else {
      (fetchCurrentUserProfile as jest.Mock).mockReturnValueOnce(new Promise((_, reject) => { abort = reject; }));
      await act(async () => { mockAuthListener('SIGNED_IN', mockSession); });
      await waitFor(() => expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(1));
    }

    mockOffline = true;
    await hook.rerender(undefined);
    await waitFor(() => expect(hook.result.current.retryStart).toBeTruthy());
    expect(hook.result.current.isLoading).toBe(true);
    await act(async () => { abort(new Error('Aborted')); });
    expect(hook.result.current.isLoading).toBe(true);

    mockOffline = false;
    await hook.rerender(undefined);
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.hasCompletedOnboarding).toBe(true);
  });

  it('confirms an unfinished stored profile although the token was only refreshed', async () => {
    storeExpiredSession({ ...profile, onboardingCompleted: false });
    delaySession();
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(true));
    (fetchCurrentUserProfile as jest.Mock).mockRejectedValueOnce(new Error('Timed out'));
    await act(async () => { mockAuthListener('TOKEN_REFRESHED', session('alice')); });
    await waitFor(() => expect(hook.result.current.retryStart).toBeTruthy());
    expect(hook.result.current.isLoading).toBe(true);
    mockSession = session('alice');
    await act(async () => { hook.result.current.retryStart?.(); });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.hasCompletedOnboarding).toBe(true);
  });

  it('forgets the session at once when signing out during a hanging renewal', async () => {
    storeExpiredSession(profile);
    delaySession();
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(true));
    mockSignOut.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => { void hook.result.current.logout({ discardOfflineData: true }); });
    await waitFor(() => expect(mockStorage.has(supabaseStorageKey)).toBe(false));
    expect(hook.result.current.isAuthenticated).toBe(false);
  });

  it('signs out when the server rejects the stored session', async () => {
    storeExpiredSession(profile);
    const answer = delaySession();
    const hook = await renderHook(useAuth, { wrapper });
    await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(true));
    await act(async () => { answer({ data: { session: null }, error: null }); });
    await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(false));
  });
});

it('keeps a fresh profile snapshot untouched and refreshes a stale snapshot in the background', async () => {
  mockSession = session('alice');
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
  const profile = { id: 'internal-alice', name: 'Cached Alice', onboardingCompleted: true };
  const key = profileKey('alice');
  const fresh = JSON.stringify({ profile, fetchedAt: Date.now() - 10_000 });
  mockStorage.set(key, fresh);
  const first = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(first.result.current.isLoading).toBe(false));
  expect(first.result.current.currentUserProfile).toEqual(profile);
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  expect(mockStorage.get(key)).toBe(fresh);
  await first.unmount();

  mockStorage.set(key, JSON.stringify({ profile, fetchedAt: Date.now() - 16 * 60_000 }));
  let resolve!: (profile: unknown) => void;
  (fetchCurrentUserProfile as jest.Mock).mockReturnValueOnce(new Promise(r => { resolve = r; }));
  const second = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(second.result.current.isLoading).toBe(false));
  expect(second.result.current.currentUserProfile).toEqual(profile);
  expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(1);
  await act(async () => { resolve({ ...profile, name: 'Updated Alice' }); });
  expect(second.result.current.currentUserProfile?.name).toBe('Updated Alice');
});

it('keeps locally restored offline and fresh-cache tokens ephemeral until CAP verifies them', async () => {
  // 1. Offline restore from authStorage must NEVER bind a persistent user: scope
  mockOffline = true;
  const offlineSession = session('offline-opaque-token');
  mockStorage.set(supabaseStorageKey, JSON.stringify(offlineSession));
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|offline-opaque-token');
  mockStorage.set(
    profileKey('offline-opaque-token'),
    JSON.stringify({ profile: { id: 'internal-alice', name: 'Alice', onboardingCompleted: true }, fetchedAt: Date.now() })
  );
  const offlineHook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(offlineHook.result.current.isLoading).toBe(false));
  expect(offlineHook.result.current.currentUserProfile?.id).toBe('internal-alice');
  expect(isPersistableEtagScope(getAuthScopeKey(offlineSession.access_token))).toBe(false);
  expect(getAuthScopeKey(offlineSession.access_token)).toMatch(/^auth-mem:/);
  await offlineHook.unmount();

  // 2. Online restore with fresh cached profile (no CAP call yet) must ALSO stay ephemeral until verified
  clearVerifiedAuthScopes();
  mockOffline = false;
  const localOnlySession = session('fresh-local-token');
  mockSession = localOnlySession;
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|fresh-local-token');
  mockStorage.set(
    profileKey('fresh-local-token'),
    JSON.stringify({ profile: { id: 'internal-alice', name: 'Alice', onboardingCompleted: true }, fetchedAt: Date.now() })
  );
  const onlineHook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(onlineHook.result.current.isLoading).toBe(false));
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  expect(isPersistableEtagScope(getAuthScopeKey(localOnlySession.access_token))).toBe(false);

  // 3. First ordinary authenticated request (getValidAccessToken) verifies with CAP and binds persistent user: scope
  expect(await onlineHook.result.current.getValidAccessToken()).toBe('fresh-local-token');
  expect(fetchCurrentUserProfile).toHaveBeenCalledWith('fresh-local-token');
  expect(isPersistableEtagScope(getAuthScopeKey(localOnlySession.access_token))).toBe(true);
  expect(getAuthScopeKey(localOnlySession.access_token)).toMatch(/^user:[0-9a-f]{64}$/);
  await onlineHook.unmount();
});

it('does not restore currentUserProfile or bind scope if logout completes while preloadCurrentUserProfile is saving profile', async () => {
  mockSession = session('alice');
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));

  const { authStorage } = require('@/lib/auth-storage') as {
    authStorage: { setItem: (key: string, value: string) => Promise<void> };
  };
  const originalSetItem = authStorage.setItem;
  let releaseWrite!: () => void;
  let writeStarted!: () => void;
  const writeStartedPromise = new Promise<void>((resolve) => { writeStarted = resolve; });
  const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve; });

  authStorage.setItem = async (key: string, value: string) => {
    if (key === profileKey('alice')) {
      writeStarted();
      await writeGate;
    }
    return originalSetItem(key, value);
  };

  try {
    let preloadResult: unknown = 'unset';
    const preloadPromise = (async () => {
      preloadResult = await hook.result.current.preloadCurrentUserProfile();
    })();
    await writeStartedPromise;

    await act(async () => {
      await hook.result.current.logout();
    });
    expect(hook.result.current.isAuthenticated).toBe(false);
    expect(hook.result.current.currentUserProfile).toBeNull();

    await act(async () => {
      releaseWrite();
      await preloadPromise;
    });

    expect(preloadResult).toBeNull();
    expect(hook.result.current.isAuthenticated).toBe(false);
    expect(hook.result.current.currentUserProfile).toBeNull();
    expect(isPersistableEtagScope(getAuthScopeKey('alice'))).toBe(false);
    await waitFor(() => expect(mockStorage.has(profileKey('alice'))).toBe(false));
  } finally {
    authStorage.setItem = originalSetItem;
    await hook.unmount();
  }
});

it('discards preloadCurrentUserProfile when logout starts between token validation and profile fetch', async () => {
  mockSession = session('alice');
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));
  (fetchCurrentUserProfile as jest.Mock).mockClear();

  let resolveGetSession!: (value: { data: { session: unknown }; error: null }) => void;
  let getSessionCalled!: () => void;
  const getSessionStarted = new Promise<void>((resolve) => { getSessionCalled = resolve; });
  mockGetSession.mockImplementationOnce(() => {
    getSessionCalled();
    return new Promise((resolve) => { resolveGetSession = resolve; });
  });

  let preloadResult: unknown = 'unset';
  const preloadPromise = (async () => {
    preloadResult = await hook.result.current.preloadCurrentUserProfile();
  })();
  await getSessionStarted;

  // Resolve token validation, then immediately trigger logout before the
  // preload continuation can capture turn/owner or invoke fetchCurrentUserProfile.
  resolveGetSession({ data: { session: mockSession }, error: null });
  await act(async () => {
    await hook.result.current.logout();
    await preloadPromise;
  });

  expect(preloadResult).toBeNull();
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  expect(hook.result.current.isAuthenticated).toBe(false);
  expect(hook.result.current.currentUserProfile).toBeNull();
  expect(isPersistableEtagScope(getAuthScopeKey('alice'))).toBe(false);
  await hook.unmount();
});

it('does not rebind a persistent ETag scope when a concurrent 401 revokes it during preload', async () => {
  mockSession = session('alice');
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));
  const boundScope = getAuthScopeKey('alice');
  expect(isPersistableEtagScope(boundScope)).toBe(true);

  let releaseProfile!: (value: { id: string; name: string; onboardingCompleted: boolean }) => void;
  let profileFetchStarted!: () => void;
  const profileStartedPromise = new Promise<void>((resolve) => { profileFetchStarted = resolve; });
  (fetchCurrentUserProfile as jest.Mock).mockImplementationOnce(() => {
    profileFetchStarted();
    return new Promise((resolve) => { releaseProfile = resolve; });
  });

  const preloadPromise = hook.result.current.preloadCurrentUserProfile();
  await profileStartedPromise;

  // Simulate a concurrent 401 clearing and revoking the user's ETag scope.
  odataEtagCache.clear(boundScope);
  expect(isPersistableEtagScope(getAuthScopeKey('alice'))).toBe(false);

  await act(async () => {
    releaseProfile({ id: 'internal-alice', name: 'Alice', onboardingCompleted: true });
    await preloadPromise;
  });

  expect(isPersistableEtagScope(getAuthScopeKey('alice'))).toBe(false);
  await hook.unmount();
});

it('verifies and binds persistent ETag scope on first getValidAccessToken after fresh-profile startup and JWT refresh', async () => {
  const initialSession = {
    user: { id: 'alice' },
    access_token: 'alice-jwt-1',
    refresh_token: 'test-only',
    expires_at: Date.now() / 1000 + 300,
    expires_in: 300,
  };
  mockSession = initialSession;
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
  const initialSnapshot = JSON.stringify({
    fetchedAt: Date.now(),
    profile: { id: 'internal-alice', name: 'Alice', onboardingCompleted: true, roles: ['user'] },
  });
  mockStorage.set(profileKey('alice'), initialSnapshot);
  (fetchCurrentUserProfile as jest.Mock).mockImplementation(async () => ({
    id: 'internal-alice',
    name: 'Alice',
    onboardingCompleted: true,
    roles: ['user'],
  }));

  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  // Fresh startup still avoids eager CAP calls and leaves the cached snapshot untouched.
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  expect(isPersistableEtagScope(getAuthScopeKey('alice-jwt-1'))).toBe(false);

  // Concurrent authenticated requests share a single CAP verification and bind the token.
  const [tokenA, tokenB] = await Promise.all([
    hook.result.current.getValidAccessToken(),
    hook.result.current.getValidAccessToken(),
  ]);
  expect(tokenA).toBe('alice-jwt-1');
  expect(tokenB).toBe('alice-jwt-1');
  expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(1);
  expect(mockStorage.get(profileKey('alice'))).toBe(initialSnapshot);
  const scope1 = getAuthScopeKey('alice-jwt-1');
  expect(isPersistableEtagScope(scope1)).toBe(true);

  // Subsequent token lookups reuse the bound scope with zero extra CAP calls.
  expect(await hook.result.current.getValidAccessToken()).toBe('alice-jwt-1');
  expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(1);

  // Ordinary JWT refresh with a still-fresh profile binds the new token to the exact same scope.
  const refreshedSession = {
    ...initialSession,
    access_token: 'alice-jwt-2',
  };
  mockSession = refreshedSession;
  await act(async () => {
    mockAuthListener('TOKEN_REFRESHED', refreshedSession);
  });
  expect(isPersistableEtagScope(getAuthScopeKey('alice-jwt-2'))).toBe(false);

  expect(await hook.result.current.getValidAccessToken()).toBe('alice-jwt-2');
  expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(2);
  expect(getAuthScopeKey('alice-jwt-2')).toBe(scope1);
  await hook.unmount();
});

it.each([false, true])('waits for the SSO profile before routing after sign-in (cached incomplete=%s)', async cached => {
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  const profile = { id: 'internal-alice', name: 'Alice', onboardingCompleted: true };
  if (cached) {
    mockStorage.set(profileKey('alice'), JSON.stringify({
      profile: { ...profile, onboardingCompleted: false }, fetchedAt: Date.now(),
    }));
  }
  let resolve!: (profile: unknown) => void;
  (fetchCurrentUserProfile as jest.Mock).mockReturnValueOnce(new Promise(r => { resolve = r; }));
  await act(async () => { mockAuthListener('SIGNED_IN', session('alice')); });
  await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(true));
  expect(hook.result.current.isLoading).toBe(true);
  await act(async () => { resolve(profile); });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  expect(hook.result.current.hasCompletedOnboarding).toBe(true);
});

it('keeps new users in onboarding across token refreshes without reloading a fresh profile', async () => {
  mockSession = session('alice');
  (fetchCurrentUserProfile as jest.Mock).mockResolvedValueOnce({
    id: 'internal-alice', name: 'Alice', onboardingCompleted: false,
  });
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  expect(hook.result.current.hasCompletedOnboarding).toBe(false);
  await act(async () => { mockAuthListener('TOKEN_REFRESHED', { ...mockSession, access_token: 'new' }); });
  await waitFor(() => expect(hook.result.current.accessToken).toBe('new'));
  expect(hook.result.current.isLoading).toBe(false);
  expect(hook.result.current.hasCompletedOnboarding).toBe(false);
  expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(1);
});

it('an older profile request finishing after the reconnect does not reopen an onboarding finished offline', async () => {
  mockCompleted = false;
  mockOffline = true; mockSession = session('alice');
  mockStorage.set(supabaseStorageKey, JSON.stringify(mockSession));
  mockStorage.set('hwb-supabase-cache-owner', 'https://test.supabase.co|alice');
  mockStorage.set(profileKey('alice'), JSON.stringify({ id: 'internal-alice', name: 'Alice', onboardingCompleted: false }));
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  await act(async () => { await hook.result.current.completeOnboarding(); });
  expect(hook.result.current.hasCompletedOnboarding).toBe(true);

  // The first request after reconnecting reads the profile before the completion is stored.
  let answerFirst!: () => void;
  (fetchCurrentUserProfile as jest.Mock).mockImplementation(async () => ({ id: 'internal-alice', name: 'Alice', onboardingCompleted: mockCompleted }));
  (fetchCurrentUserProfile as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => {
    answerFirst = () => resolve({ id: 'internal-alice', name: 'Alice', onboardingCompleted: false });
  }));
  mockOffline = false;
  await hook.rerender({});
  await waitFor(() => expect(answerFirst).toBeDefined());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  expect(hook.result.current.hasCompletedOnboarding).toBe(true);
  await act(async () => { answerFirst(); await new Promise((resolve) => setTimeout(resolve, 50)); });
  await waitFor(() => expect(hook.result.current.pendingProfile).toBeNull());
  expect(hook.result.current.hasCompletedOnboarding).toBe(true);
  expect(JSON.parse(mockStorage.get(profileKey('alice'))!).profile.onboardingCompleted).toBe(true);
});

it('keeps unsent offline entries when the session ends and removes them on a deliberate sign-out', async () => {
  const keys = ['hwb-offline-visits-v1:b:internal-alice', 'hwb-offline-notes-v1:b:internal-alice', 'hwb-pending-profile-v1:b:internal-alice'];
  for (const key of keys) await AsyncStorage.setItem(key, 'entry');
  const remaining = async () => (await AsyncStorage.getAllKeys()).filter(key => keys.includes(key));
  mockSession = session('alice');
  const first = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(first.result.current.currentUserProfile?.id).toBe('internal-alice'));
  await act(async () => { await first.result.current.logout(); });
  expect(first.result.current.isAuthenticated).toBe(false);
  expect(await remaining()).toHaveLength(3);
  await first.unmount();
  const second = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(second.result.current.currentUserProfile?.id).toBe('internal-alice'));
  await act(async () => { await second.result.current.logoutEverywhere(); });
  expect(await remaining()).toEqual([]);
});

it('erases the session even if cache cleanup and remote sign-out fail', async () => {
  mockSession = session('alice');
  const hook = await renderHook(useAuth, { wrapper });
  await waitFor(() => expect(hook.result.current.currentUserProfile?.id).toBe('internal-alice'));
  mockStorage.set(supabaseStorageKey, JSON.stringify(mockSession));
  (queryClient.cancelQueries as jest.Mock).mockRejectedValueOnce(new Error('cache'));
  mockSignOut.mockRejectedValueOnce(new Error('network'));
  await act(async () => { await hook.result.current.logout(); });
  expect(mockStorage.has(supabaseStorageKey)).toBe(false);
  expect(hook.result.current.authError).toContain('unvollständig');
});

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { dehydrate, onlineManager, QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider, type PersistedClient } from '@tanstack/react-query-persist-client';
import React from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ConnectivityProvider } from '@/lib/connectivity';
import { fetchCurrentUserProfile } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { queryKeys, useFilteredStampsOverviewQuery } from '@/lib/queries';

const mockSecrets = new Map<string, string>();
let mockSavedClient: PersistedClient | undefined;
let mockNetwork = { isConnected: false, isInternetReachable: false };
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { fetch: async () => mockNetwork, addEventListener: () => () => {} },
  useNetInfo: () => mockNetwork,
}));
const mockSession = (userId: string) => ({
  user: { id: userId },
  access_token: `test-token-${userId}`,
  refresh_token: 'test-only',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
});
jest.mock('expo-web-browser', () => ({}));
jest.mock('expo-auth-session', () => ({ makeRedirectUri: () => 'harzerwanderbuddyapp://auth/callback' }));
jest.mock('@/lib/config', () => ({
  appConfig: { authMode: 'sso', supabaseUrl: 'https://auth.test' },
  getMissingConfig: () => [],
}));
jest.mock('@/lib/auth-storage', () => ({ clearLegacyAuthStorage: async () => {}, authStorage: {
  getItem: async (key: string) => mockSecrets.get(key) ?? null,
  setItem: async (key: string, value: string) => { mockSecrets.set(key, value); },
  removeItem: async (key: string) => { mockSecrets.delete(key); },
} }));
jest.mock('@/lib/supabase', () => ({ supabaseStorageKey: 'session-key', getSupabase: () => ({ auth: {
  getSession: async () => ({ data: { session: JSON.parse(mockSecrets.get('session-key') ?? 'null') }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  startAutoRefresh: () => {}, stopAutoRefresh: () => {},
} }) }));
jest.mock('@/lib/api', () => ({ fetchCurrentUserProfile: jest.fn() }));
jest.mock('@/lib/query-client', () => ({ queryClient: new (jest.requireActual('@tanstack/react-query').QueryClient)({
  defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false, refetchOnMount: false } },
}) }));
jest.mock('@/lib/query-persistence', () => ({ clearPersistedQueryCache: async () => { mockSavedClient = undefined; } }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));

const profile = { id: 'alice', name: 'Alice', onboardingCompleted: true };
const overview = { stamps: [{ ID: 'cached-stamp', name: 'Brocken', hasVisited: true }], lastVisited: null };
const aliceProfileKey = 'hwb-supabase-profile-https---auth.test-provider-alice';
function seedSession(userId = 'provider-alice', fetchedAt = Date.now()) {
  mockSecrets.set('session-key', JSON.stringify(mockSession(userId)));
  mockSecrets.set('hwb-supabase-cache-owner', 'https://auth.test|provider-alice');
  mockSecrets.set(aliceProfileKey, JSON.stringify({ profile, fetchedAt }));
}
function snapshot(legacyList: boolean, updatedAt = Date.now()): PersistedClient {
  const source = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  source.setQueryData(legacyList ? queryKeys.stampsOverview('alice')
    : queryKeys.stampsOverviewByFilter('alice', 'validToday'), overview, { updatedAt });
  const result = { timestamp: Date.now(), buster: 'test', clientState: dehydrate(source) };
  source.clear();
  return result;
}
function setupRestore() {
  let release!: (value: PersistedClient) => void;
  const pending = new Promise<PersistedClient>(resolve => { release = resolve; });
  const persister = {
    restoreClient: jest.fn().mockImplementationOnce(() => pending).mockImplementation(async () => mockSavedClient),
    persistClient: async (value: PersistedClient) => { mockSavedClient = value; },
    removeClient: async () => { mockSavedClient = undefined; },
  };
  function wrapper({ children }: React.PropsWithChildren) {
    return <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, buster: 'test' }}>
      <ConnectivityProvider><AuthProvider>{children}</AuthProvider></ConnectivityProvider>
    </PersistQueryClientProvider>;
  }
  return { wrapper, release };
}
beforeEach(() => {
  mockNetwork = { isConnected: false, isInternetReachable: false };
  jest.clearAllMocks(); mockSecrets.clear(); mockSavedClient = undefined; queryClient.clear();
  onlineManager.setOnline(false);
});
afterEach(() => { queryClient.clear(); onlineManager.setOnline(true); });

it.each([false, true])('restores the offline session and cached list after delayed hydration (legacy=%s)', async legacy => {
  seedSession();
  const { wrapper, release } = setupRestore();
  const view = renderHook(() => ({ auth: useAuth(), list: useFilteredStampsOverviewQuery('validToday') }), { wrapper });
  expect(view.result.current.auth.isLoading).toBe(true);
  expect(view.result.current.auth.isAuthenticated).toBe(false);
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  await act(async () => { release(snapshot(legacy)); });
  await waitFor(() => expect(view.result.current.auth.isLoading).toBe(false));
  expect(view.result.current.auth.isAuthenticated).toBe(true);
  expect(view.result.current.auth.sessionMode).toBe('offline_grace');
  expect(view.result.current.auth.currentUserProfile).toEqual(profile);
  expect(view.result.current.auth.hasCompletedOnboarding).toBe(true);
  expect(view.result.current.list.data).toEqual(overview);
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  view.unmount();
});

it('an explicitly logged-out user stays logged out on an offline restart', async () => {
  seedSession();
  const { wrapper, release } = setupRestore();
  const first = renderHook(useAuth, { wrapper });
  await act(async () => { release(snapshot(false)); });
  await waitFor(() => expect(first.result.current.isLoading).toBe(false));
  await act(async () => { await first.result.current.logout(); });
  expect(first.result.current.isAuthenticated).toBe(false);
  first.unmount();
  queryClient.clear();
  const second = renderHook(useAuth, { wrapper });
  await waitFor(() => expect(second.result.current.isLoading).toBe(false));
  expect(second.result.current.isAuthenticated).toBe(false);
  expect(second.result.current.currentUserProfile).toBeNull();
  expect(mockSecrets.has('session-key')).toBe(false);
  expect(mockSecrets.has(aliceProfileKey)).toBe(false);
  expect(queryClient.getQueryData(queryKeys.stampsOverviewByFilter('alice', 'validToday'))).toBeUndefined();
  second.unmount();
});

it('does not show another account profile or list from the restored cache', async () => {
  seedSession('bob');
  const { wrapper, release } = setupRestore();
  const view = renderHook(() => ({ auth: useAuth(), list: useFilteredStampsOverviewQuery('validToday') }), { wrapper });
  await act(async () => { release(snapshot(false)); });
  await waitFor(() => expect(view.result.current.auth.isLoading).toBe(false));
  expect(view.result.current.auth.isAuthenticated).toBe(true);
  expect(view.result.current.auth.currentUserProfile).toBeNull();
  expect(view.result.current.list.data).toBeUndefined();
  view.unmount();
});

it('holds a new Supabase session without fetching a separate CAP profile during legacy migration', async () => {
  seedSession();
  mockNetwork = { isConnected: true, isInternetReachable: true };
  mockSecrets.set('session-key-legacy-intent', '1');
  const { wrapper, release } = setupRestore();
  const view = renderHook(useAuth, { wrapper });
  await act(async () => { release(snapshot(false)); });
  await waitFor(() => expect(view.result.current.legacyStep).toBe('verify'));
  expect(view.result.current.isAuthenticated).toBe(false);
  await expect(view.result.current.getValidAccessToken()).resolves.toBeNull();
  expect(view.result.current.currentUserProfile).toBeNull();
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  view.unmount();
});

it('applying a restored account profile does not make old cached data look freshly fetched', async () => {
  const updatedAt = Date.now() - 5 * 60 * 1000;
  seedSession('provider-alice', updatedAt);
  const storedProfile = mockSecrets.get(aliceProfileKey);
  const { wrapper, release } = setupRestore();
  const view = renderHook(useAuth, { wrapper });
  await act(async () => { release(snapshot(false, updatedAt)); });
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  expect(mockSecrets.get(aliceProfileKey)).toBe(storedProfile);
  expect(queryClient.getQueryState(queryKeys.stampsOverviewByFilter('alice', 'validToday'))?.dataUpdatedAt).toBe(updatedAt);
  view.unmount();
});

it('shows an old profile immediately and refreshes it once in the background when online', async () => {
  seedSession('provider-alice', Date.now() - 20 * 60 * 1000);
  mockNetwork = { isConnected: true, isInternetReachable: true };
  onlineManager.setOnline(true);
  let finish!: (value: typeof profile) => void;
  (fetchCurrentUserProfile as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { wrapper, release } = setupRestore();
  const view = renderHook(useAuth, { wrapper });
  await act(async () => { release(snapshot(false, Date.now() - 20 * 60 * 1000)); });
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  expect(view.result.current.currentUserProfile).toEqual(profile);
  await waitFor(() => expect(fetchCurrentUserProfile).toHaveBeenCalledTimes(1));
  await act(async () => { finish({ ...profile, name: 'Alice aktualisiert' }); });
  await waitFor(() => expect(view.result.current.currentUserProfile?.name).toBe('Alice aktualisiert'));
  view.unmount();
});


it('reuses the correct offline user cache for older Supabase profile snapshots', async () => {
  seedSession();
  mockSecrets.set(aliceProfileKey, JSON.stringify(profile));
  const { wrapper, release } = setupRestore();
  const view = renderHook(() => ({ auth: useAuth(), list: useFilteredStampsOverviewQuery('validToday') }), { wrapper });
  await act(async () => { release(snapshot(false)); });
  await waitFor(() => expect(view.result.current.auth.isLoading).toBe(false));
  expect(view.result.current.auth.isAuthenticated).toBe(true);
  expect(view.result.current.list.data).toEqual(overview);
  expect(fetchCurrentUserProfile).not.toHaveBeenCalled();
  view.unmount();
});

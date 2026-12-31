import { exchangeAuthCode, getSupabase, supabaseStorageKey } from '@/lib/supabase';

const mockStorage = new Map<string, string>();
jest.mock('react-native-url-polyfill/auto', () => ({}));
jest.mock('@/lib/config', () => ({ appConfig: { supabaseUrl: 'https://test.supabase.co', supabasePublishableKey: 'sb_publishable_test' } }));
jest.mock('@/lib/auth-storage', () => ({ documentPrefix: '', authStorage: {
  getItem: async (key: string) => mockStorage.get(key) ?? null,
  setItem: async (key: string, value: string) => { mockStorage.set(key, value); },
  removeItem: async (key: string) => { mockStorage.delete(key); },
} }));

const verifierKey = `${supabaseStorageKey}-code-verifier`;
const originalFetch = global.fetch;
const session = {
  access_token: 'token', refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'alice' },
};
let foreignAnswer: Promise<void> = Promise.resolve();
beforeEach(() => {
  mockStorage.clear();
  foreignAnswer = Promise.resolve();
  // Runs the real SDK: only the server is replaced.
  global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
    const { auth_code: code } = JSON.parse(String(init?.body));
    if (code === 'right') return new Response(JSON.stringify(session), { status: 200 });
    await foreignAnswer;
    return new Response(JSON.stringify({ code: 'flow_state_not_found', message: 'invalid flow state' }), { status: 404 });
  }) as unknown as typeof fetch;
});
afterEach(() => { global.fetch = originalFetch; });

const startSignIn = () => getSupabase().auth.signInWithOAuth({ provider: 'google', options: { skipBrowserRedirect: true } });

it('finishes an open sign-in after a link with a foreign code', async () => {
  await startSignIn();
  expect((await exchangeAuthCode('foreign')).error).toBeTruthy();
  const { data, error } = await exchangeAuthCode('right');
  expect(error).toBeNull();
  expect(data.session?.user.id).toBe('alice');
  // Used once: the verifier is gone after the sign-in.
  expect(mockStorage.has(verifierKey)).toBe(false);
});

it('keeps the verifier of a sign-in that starts while a foreign code is still being checked', async () => {
  await startSignIn();
  let answer!: () => void;
  foreignAnswer = new Promise(resolve => { answer = resolve; });
  const foreign = exchangeAuthCode('foreign');
  await new Promise(resolve => setTimeout(resolve, 20));
  await startSignIn();
  const verifier = mockStorage.get(verifierKey);
  answer();
  expect((await foreign).error).toBeTruthy();
  expect(mockStorage.get(verifierKey)).toBe(verifier);
  expect((await exchangeAuthCode('right')).error).toBeNull();
});

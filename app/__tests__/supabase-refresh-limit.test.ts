import { getSupabase } from '@/lib/supabase';

let mockFetch!: typeof fetch;
jest.mock('react-native-url-polyfill/auto', () => ({}));
jest.mock('@/lib/config', () => ({ appConfig: { supabaseUrl: 'https://test.supabase.co', supabasePublishableKey: 'key' } }));
jest.mock('@/lib/auth-storage', () => ({ authStorage: {} }));
jest.mock('@supabase/supabase-js', () => ({
  processLock: jest.fn(),
  createClient: (_url: string, _key: string, options: { global: { fetch: typeof fetch } }) => {
    mockFetch = options.global.fetch;
    return {};
  },
}));

it('aborts a hanging token refresh but no other request', async () => {
  jest.useFakeTimers();
  const originalFetch = global.fetch;
  const signals: (AbortSignal | null | undefined)[] = [];
  global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => { signals.push(init?.signal); }) as unknown as typeof fetch;
  try {
    getSupabase();
    await mockFetch('https://test.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST' });
    await mockFetch('https://test.supabase.co/auth/v1/token?grant_type=password', { method: 'POST' });
    expect(signals[0]?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]).toBeUndefined();
  } finally {
    global.fetch = originalFetch;
    jest.useRealTimers();
  }
});

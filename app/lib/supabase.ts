import 'react-native-url-polyfill/auto';
import { createClient, processLock } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { authStorage, documentPrefix } from '@/lib/auth-storage';
import { appConfig } from '@/lib/config';

export const supabaseStorageKey = `${documentPrefix}hwb-supabase-session-${(appConfig.supabaseUrl || '').replace(/[^a-zA-Z0-9.-]/g, '-')}`;

const TOKEN_REFRESH_TIMEOUT_MS = 10_000;
// Supabase shares one running refresh between all callers. Without a limit, a request lost in a
// dead zone would block every later token until the app restarts. An aborted refresh is retried.
const fetchWithRefreshLimit: typeof fetch = (input, init) => {
  if (!String(input).includes('grant_type=refresh_token')) return fetch(input, init);
  const controller = new AbortController();
  // Not cleared, so it also covers reading the body; aborting a finished request does nothing.
  setTimeout(() => controller.abort(), TOKEN_REFRESH_TIMEOUT_MS);
  return fetch(input, { ...init, signal: controller.signal });
};

// The SDK discards the verifier after every attempt. A link with a foreign code would then break a
// sign-in that is still open in the browser, so the verifier stays until its own code arrives.
const verifierKey = `${supabaseStorageKey}-code-verifier`;
let exchanges = 0;
const storage: typeof authStorage = {
  ...authStorage,
  removeItem: async key => { if (!exchanges || key !== verifierKey) await authStorage.removeItem(key); },
};

export async function exchangeAuthCode(code: string) {
  exchanges += 1;
  try {
    const verifier = await authStorage.getItem(verifierKey);
    const result = await getSupabase().auth.exchangeCodeForSession(code);
    if (!result.error && await authStorage.getItem(verifierKey) === verifier) await authStorage.removeItem(verifierKey);
    return result;
  } finally { exchanges -= 1; }
}

let client: ReturnType<typeof createClient> | undefined;
export function getSupabase() {
  return client ??= createClient(appConfig.supabaseUrl, appConfig.supabasePublishableKey, {
    global: { fetch: fetchWithRefreshLimit },
    auth: { storageKey: supabaseStorageKey, storage, flowType: 'pkce', persistSession: true, autoRefreshToken: true,
      detectSessionInUrl: false, ...(Platform.OS !== 'web' ? { lock: processLock } : {}) },
  });
}

import { Platform } from 'react-native';
import { authStorage } from '@/lib/auth-storage';
import { appConfig } from '@/lib/config';
import { supabaseStorageKey } from '@/lib/supabase';

const endpoint = () => `${appConfig.backendUrl}/auth/legacy-account`;
export const legacyIntentKey = `${supabaseStorageKey}-legacy-intent`;
const attemptKey = `${supabaseStorageKey}-legacy-attempt`;

type Attempt = { url: string; redirectUri: string; state: string; verifier: string };

function attemptStorage() {
  // The Auth0 reply must return to the tab that started the verification.
  return Platform.OS === 'web' ? window.sessionStorage : authStorage;
}

export async function legacyMigrationAvailable() {
  return (await fetch(endpoint())).status === 204;
}

export async function startLegacyVerification(token: string): Promise<Attempt> {
  const response = await fetch(`${endpoint()}/start`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: Platform.OS === 'web' ? 'web' : 'native' }),
  });
  if (!response.ok) throw new Error('Legacy verification could not start');
  const { url, redirectUri, state, verifier }: Attempt = await response.json();
  if (new URL(url).protocol !== 'https:' || !state || !verifier) throw new Error('Invalid verification response');
  await attemptStorage().setItem(attemptKey, JSON.stringify({ redirectUri, state, verifier }));
  return { url, redirectUri, state, verifier };
}

export async function finishLegacyVerification(url: string, token: string) {
  const saved = await attemptStorage().getItem(attemptKey);
  if (!saved) throw new Error('Legacy verification has expired');
  const attempt = JSON.parse(saved) as Omit<Attempt, 'url'>;
  const target = new URL(url);
  const expected = new URL(attempt.redirectUri);
  if (target.protocol !== expected.protocol || target.host !== expected.host ||
      target.pathname !== expected.pathname || target.searchParams.get('state') !== attempt.state) {
    throw new Error('Unexpected legacy callback');
  }
  const code = target.searchParams.get('code');
  await clearLegacyVerification();
  if (!code || target.searchParams.has('error')) throw new Error('Legacy verification was cancelled');
  const response = await fetch(`${endpoint()}/finish`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, state: attempt.state, verifier: attempt.verifier }),
  });
  if (response.status !== 204) throw new Error('Legacy account could not be linked');
}

export async function clearLegacyVerification() {
  await attemptStorage().removeItem(attemptKey);
}

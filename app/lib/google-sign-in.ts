import { requireOptionalNativeModule } from 'expo';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';

import { APP_LINK_ORIGIN } from '@/lib/auth-redirect';
import { appConfig } from '@/lib/config';

type GoogleSignIn = {
  signIn(webClientId: string, hashedNonce: string): Promise<string | null>;
};

export async function requestGoogleCredential() {
  // Google issues the ID token for the web client configured in Supabase Auth.
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ||
    (appConfig.backendUrl.replace(/\/$/, '') === APP_LINK_ORIGIN
      ? '896279336322-hr08h6cjpsqscillddc215u1oeho570u.apps.googleusercontent.com'
      : '');
  const google = requireOptionalNativeModule<GoogleSignIn>('HwbGoogleSignIn');
  if (!google || !webClientId) return { status: 'unavailable' } as const;

  const nonce = randomUUID();
  const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const token = await google.signIn(webClientId, hash);
    if (token === null) return { status: 'cancelled' } as const;
    return { status: 'success', token, nonce } as const;
  } catch {
    // Devices without a credential provider can still use the existing OAuth flow.
    return { status: 'unavailable' } as const;
  }
}

import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { appConfig } from '@/lib/config';
import { getSupabase } from '@/lib/supabase';

/**
 * Sign in with Apple läuft nur auf iOS nativ. Android und Web würden den
 * Browser-Flow mit Services ID und rotierendem Client-Secret brauchen.
 */
export const APPLE_PROVIDER = 'apple';

export function supportsNativeAppleSignIn(platform = Platform.OS) {
  return platform === 'ios';
}

/** Filtert Anbieter, die auf dieser Plattform nicht angeboten werden. */
export function providersForPlatform(providers: readonly string[], platform = Platform.OS) {
  return providers.filter(provider => provider !== APPLE_PROVIDER || supportsNativeAppleSignIn(platform));
}

export function isAppleRequestCanceled(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ERR_REQUEST_CANCELED';
}

/** Zufälliger Nonce; Apple erhält den SHA-256-Hash, Supabase den Rohwert. */
async function createNonce() {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  return { rawNonce, hashedNonce };
}

/**
 * Native Anmeldung mit Apple. Die vom Nutzer gewählte (ggf. private Relay-)
 * Adresse übernimmt Supabase aus dem ID-Token. Gibt `false` zurück, wenn der
 * Nutzer den Dialog abbricht.
 */
export async function signInWithApple(): Promise<boolean> {
  const { rawNonce, hashedNonce } = await createNonce();
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
  } catch (error) {
    if (isAppleRequestCanceled(error)) return false;
    throw error;
  }
  if (!credential.identityToken) throw new Error('Apple hat kein Identitätstoken geliefert.');
  const supabase = getSupabase();
  const { error } = await supabase.auth.signInWithIdToken({ provider: APPLE_PROVIDER, token: credential.identityToken, nonce: rawNonce });
  if (error) throw error;
  // Apple liefert den Namen nur bei der ersten Anmeldung und er steht nicht im ID-Token.
  const fullName = credential.fullName ? AppleAuthentication.formatFullName(credential.fullName).trim() : '';
  if (fullName) await supabase.auth.updateUser({ data: { full_name: fullName } }).catch(() => undefined);
  return true;
}

/**
 * Ob das angemeldete Supabase-Konto eine Apple-Identität besitzt. Nur ein Hinweis
 * für die Oberfläche; das Backend bestimmt die Verknüpfung selbst.
 */
export async function hasAppleIdentity(): Promise<boolean> {
  if (appConfig.authMode === 'basic' || !appConfig.supabaseUrl) return false;
  const { data } = await getSupabase().auth.getSession();
  const user = data.session?.user;
  const providers = user?.app_metadata?.providers;
  return (Array.isArray(providers) && providers.includes(APPLE_PROVIDER)) ||
    !!user?.identities?.some(identity => identity.provider === APPLE_PROVIDER);
}

export const MANUAL_APPLE_REVOCATION_HINT = 'Dein Konto ist mit „Mit Apple anmelden“ verknüpft. Nach der Löschung entferne die Verknüpfung bitte selbst: auf dem iPhone unter Einstellungen → Apple-ID → Mit Apple anmelden oder unter account.apple.com.';

/**
 * Fordert für die Kontolöschung einen frischen Autorisierungscode bei Apple an.
 * Das Backend tauscht ihn gegen ein Token und widerruft es bei Apple.
 * Gibt `null` zurück, wenn der Nutzer abbricht.
 */
export async function requestAppleAuthorizationCode(): Promise<string | null> {
  try {
    const credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });
    if (!credential.authorizationCode) throw new Error('Apple hat keinen Autorisierungscode geliefert.');
    return credential.authorizationCode;
  } catch (error) {
    if (isAppleRequestCanceled(error)) return null;
    throw error;
  }
}

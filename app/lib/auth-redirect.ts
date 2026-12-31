import { Platform } from 'react-native';

/**
 * The app with our package name belongs to this domain. The backend confirms that under /.well-known
 * (backend/hwb/srv/app-links.js); the same host and path are declared in app.json.
 */
export const APP_LINK_ORIGIN = 'https://app.harzer-wander-buddy.de';
export const APP_LINK_CALLBACK = `${APP_LINK_ORIGIN}/auth/callback`;

export type NativeRedirects = {
  /** Return address for links in e-mails. */
  email: string;
  /** Return address for a sign-in in the browser. */
  browser: string;
  /** Works without a confirmed domain. */
  scheme: string;
};

/** The domain belongs to the production backend. With any other backend the return address keeps the app's own scheme. */
export function nativeRedirects(scheme: string, backendUrl: string): NativeRedirects {
  if (backendUrl !== APP_LINK_ORIGIN) return { email: scheme, browser: scheme, scheme };
  return { email: APP_LINK_CALLBACK, browser: supportsHttpsAuthSession() ? APP_LINK_CALLBACK : scheme, scheme };
}

/** Before iOS 17.4 the sign-in browser can only return through a custom scheme. */
function supportsHttpsAuthSession() {
  if (Platform.OS !== 'ios') return true;
  const [major, minor = 0] = String(Platform.Version).split('.').map(Number);
  return major > 17 || (major === 17 && minor >= 4);
}

export function isAuthCallback(url: URL, redirects: string[]) {
  return redirects.some(redirect => {
    const expected = new URL(redirect);
    return url.protocol === expected.protocol && url.host === expected.host && url.pathname === expected.pathname;
  });
}

/**
 * iOS ends the sign-in at once while it has not confirmed the domain, and names the domain in the error.
 * Closing the browser by hand gives the same type, but no domain.
 */
export function isUnconfirmedDomain(result: object | null) {
  return !!result && 'error' in result && String(result.error).includes(new URL(APP_LINK_ORIGIN).host);
}

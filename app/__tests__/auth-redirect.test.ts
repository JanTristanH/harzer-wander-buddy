import { Platform } from 'react-native';
import { createExpoConfig } from '../app.config';
import { APP_LINK_CALLBACK, isAuthCallback, isUnconfirmedDomain, nativeRedirects } from '@/lib/auth-redirect';

const scheme = 'harzerwanderbuddyapp://auth/callback';
const backend = 'https://app.harzer-wander-buddy.de';
const onIos = (version: string, run: () => void) => {
  const os = jest.replaceProperty(Platform, 'OS', 'ios');
  const release = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
  try { run(); } finally { os.restore(); release.mockRestore(); }
};

it('declares the return address for the released app only', () => {
  const { host, pathname } = new URL(APP_LINK_CALLBACK);
  const config = createExpoConfig({});
  expect(config.ios?.bundleIdentifier).toBe('de.nordpfadsolutions.harzerwanderbuddy');
  expect(config.ios?.associatedDomains).toEqual([`applinks:${host}`, `webcredentials:${host}`]);
  expect(config.android?.package).toBe('de.nordpfadsolutions.harzerwanderbuddy');
  expect(config.android?.intentFilters).toEqual([
    expect.objectContaining({ autoVerify: true, data: [{ scheme: 'https', host, path: pathname }] }),
  ]);
  expect(createExpoConfig({ HWB_PREVIEW_PR: '7', EXPO_PUBLIC_AUTH_MODE: 'basic' }).android?.intentFilters).toEqual([]);
});

it('keeps the own scheme for other backends and for the browser before iOS 17.4', () => {
  expect(nativeRedirects(scheme, 'http://localhost:4004')).toEqual({ email: scheme, browser: scheme, scheme });
  for (const [version, browser] of [['16.7', scheme], ['17.3.1', scheme], ['17.4', APP_LINK_CALLBACK], ['18.0', APP_LINK_CALLBACK], ['27.2', APP_LINK_CALLBACK]]) {
    onIos(version, () => expect(nativeRedirects(scheme, backend)).toEqual({ email: APP_LINK_CALLBACK, browser, scheme }));
  }
});

it('accepts exactly the known return addresses', () => {
  const accepts = (url: string) => isAuthCallback(new URL(url), [APP_LINK_CALLBACK, scheme]);
  expect(accepts(`${APP_LINK_CALLBACK}?code=1`)).toBe(true);
  expect(accepts(`${scheme}?code=1`)).toBe(true);
  expect(accepts(`${backend}/app/rnweb/auth/callback?code=1`)).toBe(false);
  expect(accepts('https://app.harzer-wander-buddy.de.evil.example/auth/callback?code=1')).toBe(false);
  expect(accepts('http://app.harzer-wander-buddy.de/auth/callback?code=1')).toBe(false);
});

it('tells an unconfirmed domain apart from closing the browser', () => {
  expect(isUnconfirmedDomain({ type: 'cancel', error: 'The operation couldn’t be completed. Application with identifier x is not associated with domain app.harzer-wander-buddy.de. Using HTTPS callbacks requires Associated Domains using the `webcredentials` service type for app.harzer-wander-buddy.de.' })).toBe(true);
  expect(isUnconfirmedDomain({ type: 'cancel', error: 'The operation couldn’t be completed. (com.apple.AuthenticationServices.WebAuthenticationSession error 1.)' })).toBe(false);
  expect(isUnconfirmedDomain({ type: 'dismiss' })).toBe(false);
  expect(isUnconfirmedDomain(null)).toBe(false);
});

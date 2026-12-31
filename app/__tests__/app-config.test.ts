import expoConfig, {
  assertIosAppleSignInOffered,
  createExpoConfig,
  LOCAL_BACKEND_URL,
  resolveBackendUrl,
} from '../app.config';
import { resolveBackendUrlForPlatform } from '@/lib/config';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {
        backendUrl: 'http://localhost:4004',
      },
    },
  },
}));

it('uses trimmed, nonempty provider IDs for display and sign-in', () => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS: 'google, apple, ' });
  try {
    jest.isolateModules(() => {
      expect(require('@/lib/config').appConfig.supabaseOAuthProviders).toEqual(['google', 'apple']);
    });
  } finally {
    env.restore();
  }
});

describe('Expo backend configuration', () => {
  it('uses the package release version and fingerprint runtime compatibility', () => {
    const config = createExpoConfig({});
    expect(config.version).toBe(require('../package.json').version);
    expect(config.runtimeVersion).toEqual({ policy: 'fingerprint' });
  });

  it('preserves the static configuration passed by Expo', () => {
    const config = {
      name: 'Config context name',
      slug: 'config-context-slug',
      android: {
        package: 'de.example.app',
        config: { googleMaps: { apiKey: 'test-maps-key' } },
      },
      extra: { contextValue: 'preserved' },
    };

    const resolved = expoConfig({
      config,
      projectRoot: '/tmp/project',
      staticConfigPath: null,
      packageJsonPath: '/tmp/project/package.json',
    });

    expect(resolved.name).toBe(config.name);
    expect(resolved.slug).toBe(config.slug);
    expect(resolved.android).toMatchObject(config.android);
    expect(resolved.extra?.contextValue).toBe('preserved');

  });

  it('uses the local backend as the development default', () => {
    expect(resolveBackendUrl()).toBe(LOCAL_BACKEND_URL);
    expect(createExpoConfig({}).extra?.backendUrl).toBe(LOCAL_BACKEND_URL);
  });

  it('normalizes a deployment override', () => {
    expect(resolveBackendUrl('  https://app.harzer-wander-buddy.de/  ')).toBe(
      'https://app.harzer-wander-buddy.de'
    );
  });

  it('uses the Expo root for Basic web and preserves the CAP mount path for SSO', () => {
    expect(createExpoConfig({ EXPO_PUBLIC_AUTH_MODE: 'basic' }).experiments?.baseUrl).toBe('');
    expect(createExpoConfig({ EXPO_PUBLIC_AUTH_MODE: 'sso' }).experiments?.baseUrl).toBe('/app/rnweb');
  });

  it('rejects invalid or unsupported backend URLs', () => {
    expect(() => resolveBackendUrl('app.harzer-wander-buddy.de')).toThrow(
      /Invalid EXPO_PUBLIC_BACKEND_URL/
    );
    expect(() => resolveBackendUrl('file:///tmp/backend')).toThrow(/must use http or https/);
  });

  it('mounts the actual app at the static website path without changing live builds', () => {
    expect(createExpoConfig({ EXPO_PUBLIC_DATA_MODE: 'static' }).experiments?.baseUrl).toBe('/preview/overview/app');
    expect(createExpoConfig({ EXPO_PUBLIC_DATA_MODE: 'static', EXPO_PUBLIC_STATIC_BASE_PATH: '/overview/app' }).experiments?.baseUrl).toBe('/overview/app');
    expect(createExpoConfig({}).experiments?.baseUrl).toBe('/app/rnweb');
  });

  it('isolates PR installs, disables OTA and serves Basic web from CAP', () => {
    const config = createExpoConfig({
      HWB_PREVIEW_PR: '42', EXPO_PUBLIC_AUTH_MODE: 'basic',
      EXPO_PUBLIC_BACKEND_URL: 'https://preview.example',
    });
    expect(config.android?.package).toBe('de.nordpfadsolutions.harzerwanderbuddy.preview.pr42');
    expect(config.name).toBe('HWB PR 42');
    expect(config.scheme).toBe('hwb-preview-42');
    expect(config.updates?.enabled).toBe(false);
    expect(config.runtimeVersion).toBe(require('../package.json').version);
    expect(config.experiments?.baseUrl).toBe('/app/rnweb');
    expect(config.extra?.backendUrl).toBe('https://preview.example');
    expect(() => createExpoConfig({ HWB_PREVIEW_PR: '42' })).toThrow(/require.*basic/);
    expect(() => createExpoConfig({ HWB_PREVIEW_PR: '../42' })).toThrow(/positive PR/);
    expect(createExpoConfig({}).updates?.enabled).not.toBe(false);
  });

  it('accepts same-origin web bundles but rejects that URL in native apps', () => {
    expect(resolveBackendUrl('same-origin')).toBe('same-origin');
    expect(() => resolveBackendUrlForPlatform('same-origin', 'android')).toThrow(/explicit backend URL/);
    expect(() => resolveBackendUrlForPlatform('same-origin', 'ios')).toThrow(/explicit backend URL/);
  });

  it('exposes preview build identity and key presence without copying the Maps key into extra', () => {
    const env = { HWB_PREVIEW_PR: '110', HWB_PREVIEW_SHA: 'abc123', EXPO_PUBLIC_AUTH_MODE: 'basic' };
    expect(createExpoConfig(env).extra?.preview).toEqual({ pr: '110', sha: 'abc123', mapsConfigured: false });
    expect(createExpoConfig({ ...env, EXPO_PUBLIC_GOOGLE_MAPS_API_KEY: '  ' }).extra?.preview.mapsConfigured).toBe(false);
    const configured = createExpoConfig({ ...env, EXPO_PUBLIC_GOOGLE_MAPS_API_KEY: 'test-only-maps-key' });
    expect(configured.extra?.preview.mapsConfigured).toBe(true);
    expect(configured.android?.config?.googleMaps?.apiKey).toBe('test-only-maps-key');
    expect(JSON.stringify(configured.extra)).not.toContain('test-only-maps-key');
    expect(createExpoConfig({}).extra?.preview).toBeUndefined();
  });

  it('maps localhost to the Android emulator while preserving other platforms', () => {
    expect(resolveBackendUrlForPlatform(LOCAL_BACKEND_URL, 'android')).toBe(
      'http://10.0.2.2:4004'
    );
    expect(resolveBackendUrlForPlatform(LOCAL_BACKEND_URL, 'ios')).toBe(LOCAL_BACKEND_URL);
    expect(resolveBackendUrlForPlatform(LOCAL_BACKEND_URL, 'web')).toBe(LOCAL_BACKEND_URL);
  });
});

it('requires explicitly configured EAS preview authentication', () => {
  expect(() => createExpoConfig({ EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_AUTH_MODE: 'basic' })).toThrow('cannot use local Basic');
  expect(() => createExpoConfig({ EAS_BUILD_PROFILE: 'preview' })).toThrow('explicit HTTPS');
});

it('builds the umzug profile only with its own backend and Google client', () => {
  const env = { EAS_BUILD_PROFILE: 'umzug', EXPO_PUBLIC_BACKEND_URL: 'https://test.example.org',
    EXPO_PUBLIC_SUPABASE_URL: 'https://project.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'client' };
  expect(createExpoConfig(env).extra?.backendUrl).toBe('https://test.example.org');
  expect(() => createExpoConfig({ ...env, EXPO_PUBLIC_AUTH_MODE: 'basic' })).toThrow('cannot use local Basic');
  expect(() => createExpoConfig({ ...env, EXPO_PUBLIC_SUPABASE_URL: '' })).toThrow('explicit HTTPS');
  expect(() => createExpoConfig({ ...env, EXPO_PUBLIC_BACKEND_URL: 'https://app.harzer-wander-buddy.de' })).toThrow('own backend URL');
  expect(() => createExpoConfig({ ...env, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '' })).toThrow('own backend URL');
});

it('minifies Android preview and production while keeping preview-only optimizations separate', () => {
  const env = { EAS_BUILD_PROFILE: 'preview', EAS_BUILD_PLATFORM: 'android',
    EXPO_PUBLIC_BACKEND_URL: 'https://app.harzer-wander-buddy.de', EXPO_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', EXPO_PUBLIC_GOOGLE_MAPS_API_KEY: 'maps-key' };
  const basePlugins = require('../app.json').expo.plugins;
  const ios = {
    extraPods: [
      { name: 'GoogleUtilities', modular_headers: true },
      { name: 'RecaptchaInterop', modular_headers: true },
    ],
  };
  const plugins = [...basePlugins, ['expo-build-properties', { ios }]];
  expect(createExpoConfig({}).plugins).toEqual(plugins);
  const { build } = require('../eas.json');
  expect(createExpoConfig({ ...env, ...build.preview.env }).plugins).toEqual([
    ...basePlugins,
    './plugins/with-android-preview',
    ['expo-build-properties', {
      ios,
      android: {
        buildArchs: ['arm64-v8a'],
        enableMinifyInReleaseBuilds: true,
        enableShrinkResourcesInReleaseBuilds: true,
      },
    }],
  ]);
  const productionEnv = { ...env, ...build.production.env, EAS_BUILD_PROFILE: 'production' };
  const productionAndroidPlugins = [
    ...basePlugins,
    ['expo-build-properties', {
      ios,
      android: {
        enableMinifyInReleaseBuilds: true,
        enableShrinkResourcesInReleaseBuilds: true,
      },
    }],
  ];
  expect(createExpoConfig({ ...productionEnv, ...build.production.android.env }).plugins).toEqual(productionAndroidPlugins);
  expect(createExpoConfig(build.production.android.env).plugins).toEqual(productionAndroidPlugins);
  expect(createExpoConfig({ ...productionEnv, EAS_BUILD_PLATFORM: 'ios' }).plugins).toEqual(plugins);
  expect(createExpoConfig(build.development.env).plugins).toEqual(plugins);
});

it('embeds social providers only from the build environment', () => {
  // Native builds read this value at build time; changing EAS later needs a new build.
  expect(createExpoConfig({}).extra?.supabaseOAuthProviders).toBe('');
  expect(createExpoConfig({ EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS: 'google' }).extra?.supabaseOAuthProviders).toBe('google');
});

it('requires Sign in with Apple next to other social providers in iOS release builds', () => {
  const ios = { EAS_BUILD_PLATFORM: 'ios', EAS_BUILD_PROFILE: 'production' };
  expect(() => assertIosAppleSignInOffered({ ...ios, EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS: 'google' })).toThrow(/apple/);
  expect(() => assertIosAppleSignInOffered({ ...ios, EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS: 'google' })).toThrow(/apple/);
  expect(() => assertIosAppleSignInOffered({ ...ios, EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS: 'google, apple' })).not.toThrow();
  expect(() => assertIosAppleSignInOffered(ios)).not.toThrow();
  expect(() => assertIosAppleSignInOffered({ ...ios, EAS_BUILD_PLATFORM: 'android', EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS: 'google' })).not.toThrow();
});

it('enables the Sign in with Apple entitlement for iOS', () => {
  const config = createExpoConfig({});
  expect(config.ios?.usesAppleSignIn).toBe(true);
  expect(config.plugins).toContain('expo-apple-authentication');
});

import { Platform } from 'react-native';

import {
  buildAuthenticatedImageSource,
  getFallbackImageSource,
  markImageVariantFailed,
  resetFailedImageVariants,
} from '@/lib/images';

const mockStaticWebsite = { isStaticWebsite: false };

jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' } }));
jest.mock('@/lib/static-website', () => ({
  get isStaticWebsite() {
    return mockStaticWebsite.isStaticWebsite;
  },
}));

beforeEach(() => {
  mockStaticWebsite.isStaticWebsite = false;
  resetFailedImageVariants();
});

test('keeps browser photo previews local without backend authentication headers', () => {
  expect(buildAuthenticatedImageSource('blob:http://localhost:8081/local-photo', 'token')).toEqual({
    uri: 'blob:http://localhost:8081/local-photo',
    cacheKey: 'blob:http://localhost:8081/local-photo',
  });
});

test('appends ?w=<width>, sets Accept header, and updates cacheKey for backend V4 and V2 attachment content URLs', () => {
  expect(
    buildAuthenticatedImageSource('/odata/v4/api/Attachments(abc-123)/content', 'token', { width: 128 })
  ).toEqual({
    uri: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=128',
    cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=128',
    headers: { Authorization: 'Basic token', Accept: 'image/avif,image/webp,*/*' },
  });

  expect(
    buildAuthenticatedImageSource(
      'https://legacy.example.com/odata/v2/api/Attachments/abc-123/content?v=1',
      'token',
      { width: 256 }
    )
  ).toEqual({
    uri: 'http://localhost:4004/odata/v2/api/Attachments/abc-123/content?v=1&w=256',
    cacheKey: 'http://localhost:4004/odata/v2/api/Attachments/abc-123/content?v=1&w=256',
    headers: { Authorization: 'Basic token', Accept: 'image/avif,image/webp,*/*' },
  });

  expect(
    buildAuthenticatedImageSource('/odata/v4/api/Attachments(abc-123)/content', 'token', { width: 1024 })
  ).toEqual({
    uri: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=1024',
    cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=1024',
    headers: { Authorization: 'Basic token', Accept: 'image/avif,image/webp,*/*' },
  });
});

test('does not append width or Accept header to non-attachment or external URLs and keeps unauthenticated requests header-free', () => {
  expect(
    buildAuthenticatedImageSource('/odata/v4/api/Attachments(abc-123)/content', 'token')
  ).toEqual({
    uri: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content',
    cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content',
    headers: { Authorization: 'Basic token', Accept: 'image/avif,image/webp,*/*' },
  });

  expect(
    buildAuthenticatedImageSource('/odata/v4/api/Attachments(abc-123)/content', null, { width: 128 })
  ).toEqual({
    uri: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=128',
    cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=128',
  });

  expect(
    buildAuthenticatedImageSource('https://cdn.example.com/photos/avatar.jpg', 'token', { width: 128 })
  ).toEqual({
    uri: 'https://cdn.example.com/photos/avatar.jpg',
    cacheKey: 'https://cdn.example.com/photos/avatar.jpg',
  });

  expect(
    buildAuthenticatedImageSource('/static/banner.png', 'token', { width: 128 })
  ).toEqual({
    uri: 'http://localhost:4004/static/banner.png',
    cacheKey: 'http://localhost:4004/static/banner.png',
    headers: { Authorization: 'Basic token' },
  });
});

test('omits custom Accept header on web while preserving width variant query parameters', () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  try {
    expect(
      buildAuthenticatedImageSource('/odata/v4/api/Attachments(abc-123)/content', 'token', { width: 256 })
    ).toEqual({
      uri: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=256',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(abc-123)/content?w=256',
      headers: { Authorization: 'Basic token' },
    });
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  }
});

test('redirects website stampbox thumbnails up to 256px to w256 WebP variants and keeps originals for larger views', () => {
  const regularOriginal = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/87-volkmarskeller.jpg';
  const regularVariant = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/w256/87-volkmarskeller.jpg.webp';
  const specialOriginal = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/special/special-9900.webp';
  const specialVariant = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/w256/special/special-9900.webp.webp';

  expect(buildAuthenticatedImageSource(regularOriginal, 'token', { width: 128 })).toEqual({
    uri: regularVariant,
    cacheKey: regularVariant,
  });
  expect(buildAuthenticatedImageSource(specialOriginal, 'token', { width: 256 })).toEqual({
    uri: specialVariant,
    cacheKey: specialVariant,
  });

  // Detail and full-size views keep loading the original.
  expect(buildAuthenticatedImageSource(regularOriginal, 'token', { width: 257 })).toEqual({
    uri: regularOriginal,
    cacheKey: regularOriginal,
  });
  expect(buildAuthenticatedImageSource(regularOriginal, 'token', { width: 1024 })).toEqual({
    uri: regularOriginal,
    cacheKey: regularOriginal,
  });
  expect(buildAuthenticatedImageSource(specialOriginal, 'token')).toEqual({
    uri: specialOriginal,
    cacheKey: specialOriginal,
  });
});

test('only redirects exact website host and stampbox image paths', () => {
  const untouched = [
    'http://www.harzer-wander-buddy.de/assets/images/stampboxes/87-volkmarskeller.jpg',
    'https://www.harzer-wander-buddy.de:8443/assets/images/stampboxes/87-volkmarskeller.jpg',
    'https://evil.harzer-wander-buddy.de/assets/images/stampboxes/87-volkmarskeller.jpg',
    'https://www.harzer-wander-buddy.de/assets/images/logo.png',
    'https://www.harzer-wander-buddy.de/assets/images/stampboxes/w256/87-volkmarskeller.jpg.webp',
    'https://www.harzer-wander-buddy.de/assets/images/stampboxes/../logo.png',
    'https://www.harzer-wander-buddy.de/assets/images/stampboxes/readme.txt',
  ];

  for (const uri of untouched) {
    expect(buildAuthenticatedImageSource(uri, 'token', { width: 128 })).toEqual({
      uri,
      cacheKey: uri,
    });
  }
});

test('redirects relative stampbox thumbnails on the static website build and resolves their original fallback', () => {
  mockStaticWebsite.isStaticWebsite = true;

  const variantSource = buildAuthenticatedImageSource(
    '/assets/images/stampboxes/124-koete-am-heidenstieg.jpg',
    null,
    { width: 128 }
  );
  expect(variantSource).toEqual({
    uri: '/assets/images/stampboxes/w256/124-koete-am-heidenstieg.jpg.webp',
    cacheKey: '/assets/images/stampboxes/w256/124-koete-am-heidenstieg.jpg.webp',
  });
  expect(getFallbackImageSource(variantSource)).toEqual({
    uri: '/assets/images/stampboxes/124-koete-am-heidenstieg.jpg',
    cacheKey: '/assets/images/stampboxes/124-koete-am-heidenstieg.jpg',
  });
  expect(
    buildAuthenticatedImageSource('/assets/images/stampboxes/124-koete-am-heidenstieg.jpg', null, { width: 1024 })
  ).toEqual({
    uri: '/assets/images/stampboxes/124-koete-am-heidenstieg.jpg',
    cacheKey: '/assets/images/stampboxes/124-koete-am-heidenstieg.jpg',
  });
});

test('remembers failed variants so subsequent renders request the original directly', () => {
  const original = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/87-volkmarskeller.jpg';
  const variant = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/w256/87-volkmarskeller.jpg.webp';

  markImageVariantFailed(variant);

  expect(buildAuthenticatedImageSource(original, 'token', { width: 128 })).toEqual({
    uri: original,
    cacheKey: original,
  });
  expect(getFallbackImageSource({ uri: variant, cacheKey: variant })).toEqual({
    uri: original,
    cacheKey: original,
  });
  expect(getFallbackImageSource({ uri: original, cacheKey: original })).toBeNull();
});

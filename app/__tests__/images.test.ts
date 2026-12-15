import { Platform } from 'react-native';

import { buildAuthenticatedImageSource } from '@/lib/images';

jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' } }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));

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

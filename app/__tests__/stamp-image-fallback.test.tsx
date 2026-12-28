import { onlineManager } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';

import { StampImage } from '@/components/stamp-image';
import { UncollectedStampArtwork } from '@/components/uncollected-stamp-artwork';
import { buildAuthenticatedImageSource, resetFailedImageVariants } from '@/lib/images';

const mockGetCachePathAsync = jest.fn<Promise<string | null>, [string]>();
const mockPrefetch = jest.fn<Promise<boolean>, [string, unknown?]>();

jest.mock('expo-image', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockImage = Object.assign(
    (props: object) => React.createElement(View, props),
    {
      getCachePathAsync: (...args: [string]) => mockGetCachePathAsync(...args),
      prefetch: (...args: [string, unknown?]) => mockPrefetch(...args),
    }
  );
  return { Image: MockImage };
});
jest.mock('react-native-svg/filter-image', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    FilterImage: (props: object) => React.createElement(View, props),
  };
});
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' } }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));

const ORIGINAL_URI = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/87-volkmarskeller.jpg';
const VARIANT_URI = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/w256/87-volkmarskeller.jpg.webp';

beforeEach(() => {
  resetFailedImageVariants();
  mockGetCachePathAsync.mockReset();
  mockPrefetch.mockReset();
});

test('StampImage falls back to original on variant 404 and skips the missing variant on later renders', async () => {
  const onError = jest.fn();
  const source = buildAuthenticatedImageSource(ORIGINAL_URI, null, { width: 128 });
  const first = await render(<StampImage cachePolicy="disk" onError={onError} source={source} testID="thumb" />);

  expect(first.getByTestId('thumb').props.source).toEqual({
    uri: VARIANT_URI,
    cacheKey: VARIANT_URI,
  });

  await fireEvent(first.getByTestId('thumb'), 'error', { error: '404 Not Found' });

  expect(onError).not.toHaveBeenCalled();
  expect(first.getByTestId('thumb').props.source).toEqual({
    uri: ORIGINAL_URI,
    cacheKey: ORIGINAL_URI,
  });
  await first.unmount();

  // Subsequent renders immediately use the original without retrying the missing variant.
  const secondSource = buildAuthenticatedImageSource(ORIGINAL_URI, null, { width: 128 });
  const second = await render(<StampImage cachePolicy="disk" source={secondSource} testID="thumb-2" />);
  expect(second.getByTestId('thumb-2').props.source).toEqual({
    uri: ORIGINAL_URI,
    cacheKey: ORIGINAL_URI,
  });
});

test('UncollectedStampArtwork falls back to original on native when variant prefetch fails and caches the failure', async () => {
  mockGetCachePathAsync.mockImplementation(async (cacheKey) =>
    cacheKey === ORIGINAL_URI ? '/cache/original-87.jpg' : null
  );
  mockPrefetch.mockImplementation(async (url) => url === ORIGINAL_URI);

  const source = buildAuthenticatedImageSource(ORIGINAL_URI, null, { width: 128 });
  if (typeof source === 'string') throw new Error('Expected object source');

  const first = await render(<UncollectedStampArtwork source={source} style={{ width: 64, height: 64 }} />);
  await waitFor(() => {
    expect(first.getByTestId('stamp-artwork-uncollected').props.source).toEqual({
      uri: 'file:///cache/original-87.jpg',
    });
  });

  expect(mockPrefetch).toHaveBeenCalledTimes(1);
  expect(mockPrefetch).toHaveBeenCalledWith(VARIANT_URI, { headers: undefined, cachePolicy: 'disk' });
  expect(mockGetCachePathAsync).toHaveBeenCalledWith(ORIGINAL_URI);
  await first.unmount();

  // Second mount must not retry the failed variant URI.
  mockPrefetch.mockClear();
  const secondSource = buildAuthenticatedImageSource(ORIGINAL_URI, null, { width: 128 });
  if (typeof secondSource === 'string') throw new Error('Expected object source');
  const second = await render(<UncollectedStampArtwork source={secondSource} style={{ width: 64, height: 64 }} />);
  await waitFor(() => {
    expect(second.getByTestId('stamp-artwork-uncollected').props.source).toEqual({
      uri: 'file:///cache/original-87.jpg',
    });
  });
  expect(mockPrefetch).not.toHaveBeenCalled();
});

test('UncollectedStampArtwork keeps showing a disk-cached original offline and retries the variant once back online', async () => {
  onlineManager.setOnline(false);
  try {
    mockGetCachePathAsync.mockImplementation(async (cacheKey) =>
      cacheKey === ORIGINAL_URI ? '/disk-cache/87-volkmarskeller.jpg' : null
    );
    mockPrefetch.mockRejectedValue(new Error('Offline'));

    const source = buildAuthenticatedImageSource(ORIGINAL_URI, null, { width: 128 });
    if (typeof source === 'string') throw new Error('Expected object source');

    const tree = await render(<UncollectedStampArtwork source={source} style={{ width: 64, height: 64 }} />);
    await waitFor(() => {
      expect(tree.getByTestId('stamp-artwork-uncollected').props.source).toEqual({
        uri: 'file:///disk-cache/87-volkmarskeller.jpg',
      });
    });
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  } finally {
    onlineManager.setOnline(true);
  }

  // Offline failures must not poison the session cache once connectivity returns.
  expect(buildAuthenticatedImageSource(ORIGINAL_URI, null, { width: 128 })).toEqual({
    uri: VARIANT_URI,
    cacheKey: VARIANT_URI,
  });
});

test('UncollectedStampArtwork falls back to original on web error', async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  try {
    const source = buildAuthenticatedImageSource(ORIGINAL_URI, null, { width: 128 });
    if (typeof source === 'string') throw new Error('Expected object source');

    const tree = await render(<UncollectedStampArtwork source={source} style={{ width: 64, height: 64 }} />);
    expect(tree.getByTestId('stamp-artwork-uncollected').props.source).toEqual({
      uri: VARIANT_URI,
      cacheKey: VARIANT_URI,
    });

    await fireEvent(tree.getByTestId('stamp-artwork-uncollected'), 'error');
    expect(tree.getByTestId('stamp-artwork-uncollected').props.source).toEqual({
      uri: ORIGINAL_URI,
      cacheKey: ORIGINAL_URI,
    });
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  }
});

import { renderHook } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';

import { useAppendOnlyMarkers } from '@/lib/append-only-markers';

const Pin = (_props: { selected?: boolean }) => null;
const pins = (ids: string, selected?: string) =>
  [...ids].map((id) => <Pin key={id} selected={id === selected} />);

afterEach(() => jest.restoreAllMocks());

// iOS crashes when a marker mounted before others is removed again.
it('adds new and reselected markers behind the mounted ones', () => {
  const { result, rerender } = renderHook(
    ({ markers }: { markers: ReturnType<typeof pins> }) => useAppendOnlyMarkers(markers).map(({ key }) => key).join(''),
    { initialProps: { markers: pins('abc') } }
  );
  expect(result.current).toBe('abc');

  rerender({ markers: pins('abc', 'a') });
  expect(result.current).toBe('bca');

  // The map window adds x and drops b while a stays selected.
  rerender({ markers: pins('axc', 'a') });
  expect(result.current).toBe('cax');

  rerender({ markers: pins('axc') });
  expect(result.current).toBe('cxa');
});

it('keeps the given order on Android', () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const { result, rerender } = renderHook(
    ({ markers }: { markers: ReturnType<typeof pins> }) => useAppendOnlyMarkers(markers).map(({ key }) => key).join(''),
    { initialProps: { markers: pins('abc') } }
  );
  rerender({ markers: pins('xabc', 'a') });
  expect(result.current).toBe('xabc');
});

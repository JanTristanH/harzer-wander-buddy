import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { fullMapLatitudeDelta, useRouteDirectionArrows } from '@/components/maps/route-direction-arrows';
import type { TourRouteSegment } from '@/lib/tour-route';

jest.mock('@/components/maps/map-primitives', () => ({ Polyline: () => null }));

const route = (longitude: number): TourRouteSegment[] => [
  { mode: 'walk', coordinates: [{ latitude: 51.7, longitude: 10.6 }, { latitude: 51.7, longitude }] },
];
const os = Platform.OS;
afterEach(() => { Platform.OS = os; });

it.each(['ios', 'android'] as const)('%s keeps arrows above a route that changes', async (platform) => {
  Platform.OS = platform;
  const { result, rerender } = await renderHook(
    ({ segments }: { segments: TourRouteSegment[] }) => useRouteDirectionArrows(segments, 0.02, 400),
    { initialProps: { segments: route(10.62) } }
  );
  const [outline, color] = result.current.arrows;
  expect(outline.props.zIndex).toBe(1);
  expect(color.props.zIndex).toBe(2);

  await rerender({ segments: route(10.621) });
  const [changed] = result.current.arrows;
  // Replaced arrows can stay invisible on iOS, so the same line has to be raised by a prop.
  expect(changed.key).toBe(outline.key);
  if (platform === 'ios') expect(changed.props.miterLimit).not.toBe(outline.props.miterLimit);
  else expect(changed.props.miterLimit).toBeUndefined();
});

it('scales the region above the sheet to the full map on native maps only', () => {
  Platform.OS = 'android';
  expect(fullMapLatitudeDelta(0.02, 600, 300)).toBeCloseTo(0.04);
  expect(fullMapLatitudeDelta(0.02, 600, 700)).toBe(0.02);
  Platform.OS = 'web';
  expect(fullMapLatitudeDelta(0.02, 600, 300)).toBe(0.02);
});

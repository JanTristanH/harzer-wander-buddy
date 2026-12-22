import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { TourRouteMap } from '@/components/tour-planner-ui';
import type { HikingRouteResult } from '@/lib/api';
import { getPreGeneratedMapMarkerImageSource } from '@/lib/map-marker-images';

const mockFit = jest.fn();
jest.mock('@/components/maps/map-primitives', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: React.forwardRef(function MapView(props: object, ref: unknown) {
      React.useImperativeHandle(ref, () => ({ fitToCoordinates: mockFit }));
      return React.createElement(View, { ...props, testID: 'map' });
    }),
    Marker: View,
    Polyline: View,
  };
});

const route = {
  path: [{ rank: 1, travelTime: {
    fromPoi: 'a', toPoi: 'b', positionString: '10.6;51.7;0;10.61;51.72;0',
  } }],
} as HikingRouteResult;

test.each([
  ['android', 'ready', 45],
  ['android', 'layout', 45],
  ['ios', 'ready', 45],
  // Only the web map ignores its permanent padding during a fit.
  ['web', 'ready', 375],
] as const)('%s fits once after both events (%s first)', async (platform, first, bottom) => {
  const os = Platform.OS;
  jest.useFakeTimers();
  Platform.OS = platform;
  try {
    mockFit.mockClear();
    await render(<TourRouteMap route={route} points={[]} stampsById={new Map()} fullHeight sheetHeight={330} animate={false} />);
    const map = screen.getByTestId('map');
    const ready = async () => await fireEvent(map, 'mapReady');
    const layout = async (width = 360) => await fireEvent(map, 'layout', { nativeEvent: { layout: { height: 600, width } } });
    await layout(0);
    const steps = first === 'ready' ? [ready, layout] : [layout, ready];
    await steps[0]();
    await act(async () => jest.advanceTimersByTime(50));
    expect(mockFit).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Ganze Route anzeigen'));
    expect(mockFit).not.toHaveBeenCalled();
    await steps[1]();
    await act(async () => jest.advanceTimersByTime(50));
    expect(mockFit).toHaveBeenCalledTimes(1);
    expect(map.props.mapPadding.bottom).toBe(330);
    expect(mockFit.mock.calls[0][1].edgePadding.bottom).toBe(bottom);
    await fireEvent.press(screen.getByLabelText('Ganze Route anzeigen'));
    expect(mockFit).toHaveBeenCalledTimes(2);
  } finally {
    Platform.OS = os;
    jest.useRealTimers();
  }
});

test.each([
  ['ios', 300, 2],
  ['web', 300, 1],
  // Before the first layout the sheet can be taller than the map.
  ['ios', 700, 1],
] as const)('%s scales arrows to the map area above a %i px sheet', async (platform, sheetHeight, scale) => {
  const os = Platform.OS;
  Platform.OS = platform;
  try {
    await render(<TourRouteMap route={route} points={[]} stampsById={new Map()} fullHeight sheetHeight={sheetHeight} animate={false} />);
    const map = screen.getByTestId('map');
    await fireEvent(map, 'layout', { nativeEvent: { layout: { height: 600, width: 360 } } });
    await fireEvent(map, 'regionChangeComplete', { latitudeDelta: 0.02 });
    const arrow = map.queryAll((node) => node.props.strokeColor === '#ffffff' && node.props.strokeWidth === 7)[0];
    const [left, , right] = arrow.props.coordinates;
    const longitudeScale = Math.cos(51.7 * Math.PI / 180);
    // The open side of a chevron is 12.6 px wide.
    expect(Math.hypot(left.latitude - right.latitude, (left.longitude - right.longitude) * longitudeScale))
      .toBeCloseTo(12.6 * scale * 0.02 / 600, 7);
  } finally {
    Platform.OS = os;
  }
});

test('sheet changes preserve a manually moved camera until an explicit fit or route change', async () => {
  jest.useFakeTimers();
  try {
    mockFit.mockClear();
    const collapse = jest.fn();
    const view = (height: number, id = 'a') => (
      <TourRouteMap route={{ ...route, id }} points={[]} stampsById={new Map()} fullHeight
        sheetHeight={height} animate={false} onShowRoute={height === 330 ? collapse : undefined} />
    );
    const { rerender } = await render(view(330));
    const map = screen.getByTestId('map');
    const flush = async () => await act(async () => { jest.advanceTimersByTime(50); });
    await fireEvent(map, 'mapReady');
    await fireEvent(map, 'layout', { nativeEvent: { layout: { height: 420, width: 360 } } });
    await flush();
    expect(mockFit).not.toHaveBeenCalled();
    await fireEvent(map, 'layout', { nativeEvent: { layout: { height: 600, width: 360 } } });
    await flush();
    expect(mockFit).toHaveBeenCalledTimes(1);
    await fireEvent(map, 'regionChangeComplete', { latitudeDelta: 0.003 });
    for (const height of [167, 193, 330]) {
      await rerender(view(height));
      await flush();
      expect(map.props.mapPadding.bottom).toBe(height);
      expect(mockFit).toHaveBeenCalledTimes(1);
    }
    await fireEvent.press(screen.getByLabelText('Ganze Route anzeigen'));
    expect(collapse).toHaveBeenCalledTimes(1);
    await rerender(view(167));
    await flush();
    expect(mockFit).toHaveBeenCalledTimes(2);
    await rerender(view(167, 'b'));
    await flush();
    expect(mockFit).toHaveBeenCalledTimes(3);
  } finally {
    jest.useRealTimers();
  }
});

test('guest stamp stops use the same pin image and anchor as the main map', async () => {
  const points = [
    { ID: 'a', name: 'Stempel 205', poiType: 'stamp', stampNumber: '205', latitude: 51.7, longitude: 10.6 },
    { ID: 'b', name: 'Sonderstempel', poiType: 'stamp', stampNumber: '9900', latitude: 51.72, longitude: 10.61 },
  ] as React.ComponentProps<typeof TourRouteMap>['points'];
  await render(<TourRouteMap route={route} points={points} stampsById={new Map()} animate={false} />);
  const stamp = screen.getByLabelText('Stempel 205');
  expect(stamp.props.image).toBe(getPreGeneratedMapMarkerImageSource({ kind: 'open-stamp', label: '205' }));
  expect(screen.getByLabelText('Sonderstempel').props.image)
    .toBe(getPreGeneratedMapMarkerImageSource({ kind: 'special-open-stamp', label: '9900' }));
  expect(stamp.props.anchor).toEqual({ x: 0.5, y: 1 });
  expect(screen.queryByText('205')).toBeNull();
});

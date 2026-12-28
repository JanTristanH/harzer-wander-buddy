import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Themes } from '@/constants/theme';
import { ThemeContext } from '@/hooks/use-theme';
import { setMapSchemePreference } from '@/lib/map-scheme-preference';
import MapView, { Marker, Polyline } from '@/components/maps/map-primitives.native';

let mockMapsBlocked = false;
const mockRecord = jest.fn();
const mockRedraw = jest.fn();
const mockMounted = jest.fn();
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 62, right: 0, bottom: 34, left: 0 }) }));
jest.mock('@/lib/offline-map-storage', () => ({ listOfflineMaps: async () => [] }));
jest.mock('@/lib/preview-diagnostics', () => ({
  get isPreviewMapBlocked() { return mockMapsBlocked; },
  recordPreviewEvent: (...args: unknown[]) => mockRecord(...args),
}));
beforeEach(() => { mockMapsBlocked = false; mockRecord.mockClear(); });

// Jest factories load these inside the hoisted mock.
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: View,
    Marker: React.forwardRef(function MockNativeMarker(props: object, ref: unknown) {
      React.useImperativeHandle(ref, () => ({ redraw: mockRedraw }));
      React.useEffect(() => { mockMounted(); }, []);
      return <View {...props} testID="native-marker" />;
    }),
    Polyline: View,
  };
});

/* eslint-enable @typescript-eslint/no-require-imports */

afterEach(() => jest.restoreAllMocks());

const coordinate = { latitude: 51.8, longitude: 10.6 };
const baseImage = { uri: 'normal-pin.png' };

it('replaces images and custom children with the selected pin, and restores them on dismissal', async () => {
  const onPress = jest.fn();
  const props = { coordinate, image: baseImage, onPress, zIndex: 20, tracksViewChanges: false };
  const child = <View testID="group-number" />;
  const view = await render(<Marker {...props}>{child}</Marker>);
  expect(view.getByTestId('group-number')).toBeTruthy();
  await view.rerender(<Marker {...props} selected>{child}</Marker>);
  const selected = view.getByTestId('native-marker');
  expect(selected.props.image).not.toEqual(baseImage);
  expect(selected.props.zIndex).toBeGreaterThan(10000);
  expect(selected.props.tracksViewChanges).toBe(false);
  expect(view.queryByTestId('group-number')).toBeNull();
  await fireEvent.press(selected);
  expect(onPress).toHaveBeenCalledTimes(1);
  await view.rerender(<Marker {...props}>{child}</Marker>);
  expect(view.getByTestId('native-marker').props.image).toEqual(baseImage);
  expect(view.getByTestId('native-marker').props.zIndex).toBe(20);
  expect(view.getByTestId('group-number')).toBeTruthy();
});

it('uses tour accessibility selection and hides its badge until the stop is deselected', async () => {
  const view = await render(<Marker coordinate={coordinate} selectionOverlay accessibilityState={{ selected: true }}>
    <View testID="tour-order" />
  </Marker>);
  expect(view.queryByTestId('native-marker')).toBeNull();
  await view.rerender(<Marker coordinate={coordinate} selectionOverlay accessibilityState={{ selected: false }}>
    <View testID="tour-order" />
  </Marker>);
  expect(view.getByTestId('tour-order')).toBeTruthy();
  await view.rerender(<Marker coordinate={coordinate} image={baseImage} accessibilityState={{ selected: true }} />);
  expect(view.getByTestId('native-marker').props.image).not.toEqual(baseImage);
});

it('does not create the native map or its markers when a preview Maps key is missing', async () => {
  mockMapsBlocked = true;
  const screen = await render(<MapView testID="native-map"><Marker coordinate={coordinate} /></MapView>);
  expect(screen.getByText('Karte in dieser Preview nicht verfügbar')).toBeTruthy();
  expect(screen.queryByTestId('native-map')).toBeNull();
  expect(screen.queryByTestId('native-marker')).toBeNull();
  expect(mockRecord).toHaveBeenCalledWith('map.blocked_missing_key');
});

it('keeps the group label and notice visible on a selected stamp', async () => {
  const view = await render(<Marker coordinate={coordinate} selected noticeBadge pinType="special">
    <View testID="group-number" />
  </Marker>);
  expect(view.getByTestId('group-number')).toBeTruthy();
  expect(view.getByText('⚡')).toBeTruthy();
  expect(view.getByTestId('native-marker').props.image).toBeUndefined();
});

it('enlarges the parking bitmap on selection and restores it on dismissal', async () => {
  const props = { coordinate, image: baseImage, pinType: 'parking' as const };
  const view = await render(<Marker {...props} selected />);
  expect(view.getByTestId('native-marker').props.image).toBeUndefined();
  const image = view.container.queryAll((node) => Boolean(node.props.source))[0];
  expect(image.props.source).toEqual(baseImage);
  expect(image.props.style).toMatchObject({ width: 54 });
  await view.rerender(<Marker {...props} />);
  expect(view.getByTestId('native-marker').props.image).toEqual(baseImage);
});

it.each(['load', 'error'])('keeps the normal pin on Android until the enlarged bitmap is drawn (%s)', async (event) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback) => { callback(0); return 0; });
  const props = { coordinate, image: baseImage, pinType: 'regular' as const };
  const bitmap = () => view.container.queryAll((node) => Boolean(node.props.source))[0];
  mockMounted.mockClear();
  const view = await render(<Marker {...props} />);
  for (let selection = 1; selection < 3; selection++) {
    await view.rerender(<Marker {...props} selected />);
    const [normal, enlarged] = view.getAllByTestId('native-marker');
    expect(normal.props.image).toEqual(baseImage);
    expect(enlarged.props.opacity).toBe(0);
    // A fading bitmap would still be transparent when it is redrawn on load.
    expect(bitmap().props.fadeDuration).toBe(0);
    mockRedraw.mockClear();
    await fireEvent(bitmap(), event);
    expect(mockRedraw).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('native-marker').props.opacity).toBeUndefined();
    expect(bitmap().props.style).toMatchObject({ width: 54 });
    // Neither the normal nor the enlarged pin is created again while they are exchanged.
    expect(mockMounted).toHaveBeenCalledTimes(selection * 2);
    await view.rerender(<Marker {...props} />);
    expect(view.getByTestId('native-marker').props.image).toEqual(baseImage);
    expect(mockMounted).toHaveBeenCalledTimes(selection * 2 + 1);
  }
});

it('never inserts a second marker on iOS', async () => {
  const view = await render(<Marker coordinate={coordinate} image={baseImage} pinType="regular" selected />);
  expect(view.getAllByTestId('native-marker')).toHaveLength(1);
});

// On iOS, a marker that moves its siblings makes React Native reset their native frames.
it.each([
  ['image', 0, { image: baseImage }],
  ['image with notice', 56, { image: baseImage, noticeBadge: true }],
  ['selected', 66, { image: baseImage, selected: true }],
  ['selected group', 66, { selected: true, children: <View /> }],
  ['group', 56, { children: <View /> }],
  ['tour badge', 62, { appendOnly: 62, children: <View /> }],
  ['external place', 0, { pinType: undefined, pinColor: '#8d5f34' }],
])('takes up no space in an append-only list: %s', async (_name, height, props) => {
  const view = await render(<Marker coordinate={coordinate} pinType="regular" appendOnly {...props} />);
  const marker = view.getByTestId('native-marker');
  const style = StyleSheet.flatten(marker.props.style);
  expect(style).toMatchObject({ position: 'static', alignSelf: 'flex-start' });
  expect(Number(style.height) + Number(style.marginBottom)).toBe(0);
  expect(style.height).toBe(height);
});

it('keeps the layout of append-only markers on Android', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const view = await render(<Marker coordinate={coordinate} pinType="regular" appendOnly><View /></Marker>);
  expect(StyleSheet.flatten(view.getByTestId('native-marker').props.style) ?? {}).toEqual({});
});

// React Native lists static children first, so a mixed list would insert new markers before the lines.
it('positions lines like append-only markers on iOS only', async () => {
  const line = <Polyline testID="line" coordinates={[coordinate]} />;
  const view = await render(line);
  expect(StyleSheet.flatten(view.getByTestId('line').props.style)).toMatchObject({ position: 'static', height: 0 });
  await view.unmount();
  jest.replaceProperty(Platform, 'OS', 'android');
  expect(StyleSheet.flatten((await render(line)).getByTestId('line').props.style) ?? {}).toEqual({});
});

describe('dark design', () => {
  const map = (theme: typeof Themes.light, mapView?: 'standard' | 'satellite') => (
    <ThemeContext.Provider value={theme}><MapView mapView={mapView} testID="map" /></ThemeContext.Provider>
  );

  it('gives Google the night style, and an empty one to bring the light map back', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const view = await render(map(Themes.dark));
    const native = view.getByTestId('map');
    expect(native.props.customMapStyle).not.toHaveLength(0);
    await view.rerender(map(Themes.dark, 'satellite'));
    expect(native.props.customMapStyle).toEqual([]);
    await view.rerender(map(Themes.light));
    expect(native.props.customMapStyle).toEqual([]);
    expect(view.getByTestId('map')).toBe(native);
  });

  it('covers the light empty Google map until its first tiles, but never for long', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    try {
      const view = await render(map(Themes.dark));
      expect(view.getByTestId('dark-map-cover')).toBeTruthy();
      await act(async () => { view.getByTestId('map').props.onMapLoaded(); });
      expect(view.queryByTestId('dark-map-cover')).toBeNull();
      await view.unmount();

      const slow = await render(map(Themes.dark));
      await act(async () => { jest.advanceTimersByTime(2500); });
      expect(slow.queryByTestId('dark-map-cover')).toBeNull();
      await slow.unmount();

      expect((await render(map(Themes.light))).queryByTestId('dark-map-cover')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('switches Apple Maps, unless the user keeps the map light', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const view = await render(map(Themes.dark));
    expect(view.getByTestId('map').props.userInterfaceStyle).toBe('dark');
    expect(view.getByTestId('map').props.customMapStyle).toBeUndefined();
    await act(async () => { await setMapSchemePreference('light'); });
    expect(view.getByTestId('map').props.userInterfaceStyle).toBe('light');
    await act(async () => { await setMapSchemePreference('auto'); });
  });

  it('draws a light edge around the selected pin on a dark map', async () => {
    const pin = (theme: typeof Themes.light) => (
      <ThemeContext.Provider value={theme}><MapView><Marker coordinate={coordinate} image={baseImage} pinType="regular" selected /></MapView></ThemeContext.Provider>
    );
    const stroke = (view: Awaited<ReturnType<typeof render>>) => JSON.stringify(view.toJSON()).match(/"stroke":\{[^}]*\}/)?.[0];
    const view = await render(pin(Themes.light));
    const light = stroke(view);
    expect(light).toBeDefined();
    await view.rerender(pin(Themes.dark));
    expect(stroke(view)).not.toBe(light);
  });
});

// MapKit adds the safe area to the padding, Google Maps and the web map do not.
it.each([
  ['ios', true, 200, 166],
  ['ios', true, 0, 0],
  ['ios', false, 200, 200],
  ['android', true, 200, 200],
] as const)('keeps the credits just above a sheet (%s, from screen edge: %s, sheet %i)', async (os, paddingFromScreenEdge, sheet, bottom) => {
  jest.replaceProperty(Platform, 'OS', os);
  const view = await render(<MapView mapPadding={{ top: 0, right: 0, bottom: sheet, left: 0 }}
    paddingFromScreenEdge={paddingFromScreenEdge} testID="native-map" />);
  expect(view.getByTestId('native-map').props.mapPadding).toEqual({ top: 0, right: 0, bottom, left: 0 });
});

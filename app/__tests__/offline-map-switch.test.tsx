import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { View } from 'react-native';

import MapView, { Marker, Polyline } from '@/components/maps/map-primitives.native';
import { ConnectivityProvider } from '@/lib/connectivity';
import type { MapViewChoice } from '@/lib/map-view-preference';
import { boundsAround } from '@/lib/offline-maps';

let mockNet = { isConnected: true, isInternetReachable: true };
let mockPacks: object[] = [];
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: jest.fn(), fetch: jest.fn() }, useNetInfo: () => mockNet }));
jest.mock('@/lib/offline-map-store', () => ({ useOfflineMaps: () => ({ packs: mockPacks, loaded: true }) }));
jest.mock('@/lib/offline-map-storage', () => ({ offlineMapDirectory: (pack: { id: string }) => ({ uri: `file:///maps/${pack.id}` }) }));
jest.mock('@/lib/preview-diagnostics', () => ({ isPreviewMapBlocked: false, recordPreviewEvent: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
/* eslint-disable @typescript-eslint/no-require-imports, react/display-name */
jest.mock('react-native-maps', () => {
  const { View } = require('react-native');
  const component = (testID: string) => (props: object) => <View {...props} testID={testID} />;
  return { __esModule: true, default: component('online-map'), Marker: component('online-marker'), Polyline: component('online-line') };
});
jest.mock('@maplibre/maplibre-react-native', () => {
  const { View } = require('react-native');
  const component = (testID?: string) => (props: { id?: string }) => <View {...props} testID={testID ?? props.id} />;
  return { Map: component('offline-map'), Camera: component('camera'), GeoJSONSource: component(), Images: () => null, Layer: () => null,
    Marker: (props: object) => <View {...props} testID="offline-view-marker" />, UserLocation: () => null, useCurrentPosition: () => undefined };
}, { virtual: true });
/* eslint-enable @typescript-eslint/no-require-imports, react/display-name */

const initialRegion = { latitude: 51.79, longitude: 10.63, latitudeDelta: 0.1, longitudeDelta: 0.1 };
const moved = { latitude: 51.8, longitude: 10.61, latitudeDelta: 0.02, longitudeDelta: 0.02 };
const onPress = jest.fn();
const onMapPress = jest.fn();
const onRegionChange = jest.fn();
const screen = (selected = false, region = initialRegion, mapView?: MapViewChoice) => (
  <ConnectivityProvider>
    <MapView initialRegion={region} mapView={mapView} onPress={onMapPress} onRegionChange={onRegionChange}>
      <Polyline coordinates={[initialRegion, moved]} zIndex={1} strokeColor="#ffffff" strokeWidth={7} />
      <Polyline coordinates={[initialRegion, moved]} strokeColor="#2e6b4b" strokeWidth={5} />
      <Marker coordinate={moved} image={{ uri: 'pin.png' }} onPress={onPress} selected={selected} pinType="regular" />
      <Marker coordinate={moved} onPress={onPress}><View testID="badge" /></Marker>
    </MapView>
  </ConnectivityProvider>
);
const features = (view: Awaited<ReturnType<typeof render>>, id: string) => view.getByTestId(id).props.data.features;
async function wait(ms: number) {
  await act(async () => { jest.advanceTimersByTime(ms); });
  await act(async () => {}); // Markers register after the new map was mounted.
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
  mockNet = { isConnected: true, isInternetReachable: true };
  mockPacks = [{ id: 'map-1', name: 'Brocken', bounds: boundsAround(51.789, 10.635), bytes: 1, tileCount: 1, createdAt: '2026-12-01', minZoom: 8 }];
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

it('keeps the region, markers, selection and route when the network goes away and returns', async () => {
  const view = await render(screen());
  await fireEvent(view.getByTestId('online-map'), 'regionChangeComplete', moved, {});
  // Wi-Fi without internet access counts as no network.
  mockNet = { isConnected: true, isInternetReachable: false };
  await view.rerender(screen(true));
  expect(view.queryByTestId('offline-map')).toBeNull();
  await wait(1500);

  expect(view.queryByTestId('online-map')).toBeNull();
  await fireEvent(view.getByTestId('offline-map-surface'), 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  await wait(0);
  // A SurfaceView leaves black or gray edges on Android once the online map is back.
  expect(view.getByTestId('offline-map').props.androidView).toBe('texture');
  const { center, zoom } = view.getByTestId('camera').props.initialViewState;
  expect(center).toEqual([expect.closeTo(moved.longitude), expect.closeTo(moved.latitude)]);
  // A live change folds an open sheet, so the new map must not report its own start as one.
  const pan = () => fireEvent(view.getByTestId('offline-map'), 'regionIsChanging', { nativeEvent: { center, zoom, userInteraction: true } });
  await pan();
  expect(onRegionChange).not.toHaveBeenCalled();
  // The slightly different region it settles on must not move the map with every switch.
  await fireEvent(view.getByTestId('offline-map'), 'regionDidChange', { nativeEvent: { center: [center[0], center[1] - 0.001], zoom, userInteraction: false } });
  await wait(2500);
  await pan();
  expect(onRegionChange).toHaveBeenCalledTimes(1);
  const [pin] = features(view, 'hwb-pins');
  expect(pin.properties.selected).toBe(true);
  expect(features(view, 'hwb-lines').map((line: GeoJSON.Feature) => line.properties!.width)).toEqual([5, 7]);
  expect(view.getByTestId('badge')).toBeTruthy();
  const stopPropagation = jest.fn();
  const pressPin = () => fireEvent(view.getByTestId('hwb-pins'), 'press', { nativeEvent: { features: [pin] }, stopPropagation });
  // Android also passes taps on the search results or buttons above the map to MapLibre.
  await pressPin();
  await fireEvent.press(view.getByTestId('offline-view-marker'));
  await fireEvent(view.getByTestId('offline-map'), 'press', { nativeEvent: { lngLat: [10.6, 51.8] } });
  expect(onPress).not.toHaveBeenCalled();
  expect(onMapPress).not.toHaveBeenCalled();
  await fireEvent(view.getByTestId('offline-map-surface'), 'touchStart');
  await pressPin();
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(stopPropagation).toHaveBeenCalled();
  // MapLibre reports a tap on an order badge for the map below it as well, which would deselect the stop.
  await fireEvent(view.getByTestId('offline-map-surface'), 'touchStart');
  await fireEvent.press(view.getByTestId('offline-view-marker'));
  await fireEvent(view.getByTestId('offline-map'), 'press', { nativeEvent: { lngLat: [10.6, 51.8] } });
  expect(onPress).toHaveBeenCalledTimes(2);
  expect(onMapPress).not.toHaveBeenCalled();

  mockNet = { isConnected: true, isInternetReachable: true };
  await view.rerender(screen(true));
  await wait(6000);
  expect(view.getByTestId('online-map').props.initialRegion).toEqual(moved);
});

it('keeps the shown region when the map has not reported one and the screen has another by now', async () => {
  const view = await render(screen());
  // The tour editor's full screen map settles once more while it closes, after this map appeared.
  mockNet = { isConnected: true, isInternetReachable: false };
  await view.rerender(screen(false, { ...initialRegion, latitudeDelta: 0.4 }));
  await wait(1500);
  await fireEvent(view.getByTestId('offline-map-surface'), 'layout', { nativeEvent: { layout: { width: 400, height: 400 } } });
  await wait(0);
  expect(view.getByTestId('camera').props.initialViewState.zoom).toBeGreaterThan(10);
});

it('does not jump between the maps on a weak signal', async () => {
  const view = await render(screen());
  for (let i = 0; i < 4; i++) {
    mockNet = { isConnected: true, isInternetReachable: false };
    await view.rerender(screen());
    await wait(1000);
    mockNet = { isConnected: true, isInternetReachable: true };
    await view.rerender(screen());
    await wait(1000);
  }
  expect(view.getByTestId('online-map')).toBeTruthy();
});

it('explains an empty map without network and without a saved area', async () => {
  mockPacks = [];
  mockNet = { isConnected: false, isInternetReachable: false };
  const view = await render(screen());
  await wait(1500);
  expect(view.getByTestId('online-map')).toBeTruthy();
  expect(view.getByTestId('offline-map-notice')).toBeTruthy();
});

it('changes the online map type without replacing the map or its markers', async () => {
  const view = await render(screen());
  const map = view.getByTestId('online-map');
  expect(map.props.mapType).toBe('standard');
  for (const [mapView, mapType] of [['satellite', 'hybrid'], ['terrain', 'terrain']] as const) {
    await view.rerender(screen(false, initialRegion, mapView));
    expect(view.getByTestId('online-map')).toBe(map);
    expect(map.props.mapType).toBe(mapType);
  }
});

it('keeps a chosen offline map when the network returns, at the same region', async () => {
  const view = await render(screen());
  await fireEvent(view.getByTestId('online-map'), 'regionChangeComplete', moved, {});
  await view.rerender(screen(true, initialRegion, 'offline'));
  await fireEvent(view.getByTestId('offline-map-surface'), 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  await wait(0);
  expect(view.getByTestId('camera').props.initialViewState.center).toEqual([expect.closeTo(moved.longitude), expect.closeTo(moved.latitude)]);
  expect(features(view, 'hwb-pins')[0].properties.selected).toBe(true);

  mockNet = { isConnected: false, isInternetReachable: false };
  await view.rerender(screen(true, initialRegion, 'offline'));
  await wait(1500);
  mockNet = { isConnected: true, isInternetReachable: true };
  await view.rerender(screen(true, initialRegion, 'offline'));
  await wait(6000);
  expect(view.getByTestId('offline-map-surface')).toBeTruthy();
  await view.rerender(screen(true));
  expect(view.getByTestId('online-map').props.initialRegion).toEqual(moved);
});

it('returns to the chosen satellite map after the network was gone', async () => {
  const view = await render(screen(false, initialRegion, 'satellite'));
  mockNet = { isConnected: false, isInternetReachable: false };
  await view.rerender(screen(false, initialRegion, 'satellite'));
  await wait(1500);
  expect(view.getByTestId('offline-map-surface')).toBeTruthy();
  mockNet = { isConnected: true, isInternetReachable: true };
  await view.rerender(screen(false, initialRegion, 'satellite'));
  await wait(6000);
  expect(view.getByTestId('online-map').props.mapType).toBe('hybrid');
});

it('shows the standard map when the chosen offline map was deleted', async () => {
  mockPacks = [];
  const view = await render(screen(false, initialRegion, 'offline'));
  expect(view.getByTestId('online-map').props.mapType).toBe('standard');
});

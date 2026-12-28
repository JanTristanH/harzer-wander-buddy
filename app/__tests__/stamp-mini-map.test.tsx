import { fireEvent, render } from '@testing-library/react-native';
import * as Location from 'expo-location';
import React from 'react';

import { StampMiniMap } from '@/components/stamp-mini-map';

let mockFocused = true;
jest.mock('@/lib/offline-map-storage', () => ({ listOfflineMaps: async () => [] }));
jest.mock('expo-router/react-navigation', () => ({ useIsFocused: () => mockFocused }));

let mockMapsBlocked = false;
jest.mock('@/lib/preview-diagnostics', () => ({
  get isPreviewMapBlocked() { return mockMapsBlocked; },
  recordPreviewEvent: jest.fn(),
}));
jest.mock('expo-location', () => ({ requestForegroundPermissionsAsync: jest.fn() }));
jest.mock('@/lib/map-marker-images', () => ({
  getPreGeneratedMapMarkerImageSource: () => 1,
  getPreGeneratedMapMarkerFallbackImageSource: () => 1,
}));
jest.mock('react-native-maps', () => {
  // Jest factories load these inside the hoisted mock.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const React = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    __esModule: true,
    default: React.forwardRef(function MockMap(props: object, _ref: unknown) {
      return <View {...props} testID="native-map" />;
    }),
    Marker: React.forwardRef(function MockMarker(props: object, _ref: unknown) {
      return <View {...props} testID="native-marker" />;
    }),
    Polyline: View,
  };
});

const stamp = { ID: 's1', number: '9', name: 'Brockenhaus', latitude: 51.799, longitude: 10.616, hasVisited: false };
const hidden = { includeHiddenElements: true };

beforeEach(() => { mockMapsBlocked = false; mockFocused = true; });

it('shows the stamp on a still map, opens the full map on tap and never asks for the location', async () => {
  const onPress = jest.fn();
  const view = await render(<StampMiniMap isOffline={false} onPress={onPress} stamp={stamp} />);

  const map = view.getByTestId('native-map', hidden);
  expect(map.props).toMatchObject({
    initialRegion: { latitude: 51.799, longitude: 10.616 },
    liteMode: true, scrollEnabled: false, zoomEnabled: false, rotateEnabled: false, pitchEnabled: false,
  });
  expect(map.props.showsUserLocation).toBeFalsy();
  expect(view.getByTestId('native-marker', hidden).props.coordinate).toEqual({ latitude: 51.799, longitude: 10.616 });

  await fireEvent.press(view.getByRole('button', { name: 'Lage von Brockenhaus auf der Karte öffnen' }));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
});

it('explains missing coordinates once the details are loaded', async () => {
  const missing = { ...stamp, latitude: undefined };
  const view = await render(<StampMiniMap isLoading isOffline={false} onPress={jest.fn()} stamp={missing} />);
  expect(view.queryByText(/keine Koordinaten/)).toBeNull();
  await view.rerender(<StampMiniMap isOffline={false} onPress={jest.fn()} stamp={missing} />);
  expect(view.getByText('Für diese Stempelstelle liegen keine Koordinaten vor.')).toBeTruthy();
  expect(view.queryByTestId('native-map', hidden)).toBeNull();
});

it('replaces the map with a hint while offline and restores it afterwards', async () => {
  const view = await render(<StampMiniMap isOffline onPress={jest.fn()} stamp={stamp} />);
  expect(view.getByText('Die Kartenvorschau ist offline nicht verfügbar.')).toBeTruthy();
  expect(view.queryByTestId('native-map', hidden)).toBeNull();
  await view.rerender(<StampMiniMap isOffline={false} onPress={jest.fn()} stamp={stamp} />);
  expect(view.getByTestId('native-map', hidden)).toBeTruthy();
});

it('keeps a compact hint when the preview build has no Maps key', async () => {
  mockMapsBlocked = true;
  const view = await render(<StampMiniMap isOffline={false} onPress={jest.fn()} stamp={stamp} />);
  expect(view.getByText('Die Kartenvorschau ist in dieser App-Version nicht verfügbar.')).toBeTruthy();
  expect(view.queryByTestId('native-map', hidden)).toBeNull();
});

it('releases the map while another screen covers the detail and restores it on return', async () => {
  const props = { isOffline: false, onPress: jest.fn(), stamp };
  const view = await render(<StampMiniMap {...props} />);
  expect(view.getByTestId('native-map', hidden)).toBeTruthy();
  mockFocused = false;
  await view.rerender(<StampMiniMap {...props} />);
  expect(view.queryByTestId('native-map', hidden)).toBeNull();
  mockFocused = true;
  await view.rerender(<StampMiniMap {...props} />);
  expect(view.getByTestId('native-map', hidden)).toBeTruthy();
});

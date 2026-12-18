import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { TourRouteMap } from '@/components/tour-planner-ui';
import type { HikingRouteResult } from '@/lib/api';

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

test.each(['ready', 'layout'])('Android fits once after both events (%s first)', async first => {
  const os = Platform.OS;
  jest.useFakeTimers();
  Platform.OS = 'android';
  try {
    mockFit.mockClear();
    render(<TourRouteMap route={route} points={[]} stampsById={new Map()} fullHeight sheetHeight={330} animate={false} />);
    const map = screen.getByTestId('map');
    const ready = () => fireEvent(map, 'mapReady');
    const layout = () => fireEvent(map, 'layout', { nativeEvent: { layout: { height: 600, width: 360 } } });
    const steps = first === 'ready' ? [ready, layout] : [layout, ready];
    steps[0]();
    await act(async () => jest.advanceTimersByTime(50));
    expect(mockFit).not.toHaveBeenCalled();
    steps[1]();
    await act(async () => jest.advanceTimersByTime(50));
    expect(mockFit).toHaveBeenCalledTimes(1);
    expect(map.props.mapPadding.bottom).toBe(330);
    expect(mockFit.mock.calls[0][1].edgePadding.bottom).toBe(45);
    fireEvent.press(screen.getByLabelText('Ganze Route anzeigen'));
    expect(mockFit).toHaveBeenCalledTimes(2);
  } finally {
    Platform.OS = os;
    jest.useRealTimers();
  }
});

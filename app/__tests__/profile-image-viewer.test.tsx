import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react-native';
import { Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { ProfileImageViewer } from '@/components/profile-image-viewer';

// Execute both sides of the worklet bridge before the next gesture or assertion.
jest.mock('react-native-worklets', () => {
  const run = (callback: (...args: unknown[]) => unknown, ...args: unknown[]) => callback(...args);
  return { ...jest.requireActual('react-native-worklets'), scheduleOnUI: run, scheduleOnRN: run };
});
// The default mock creates a fresh shared value on every render; keep it like the real hook does.
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock');
  const { useRef } = require('react');
  return {
    ...mock,
    useReducedMotion: () => false,
    useSharedValue: (init: unknown) => {
      const value = useRef(null);
      value.current ??= mock.useSharedValue(init);
      return value.current;
    },
  };
});
const mockBuildAuthenticatedImageSource = jest.fn(
  (uri: string, token: string, options?: { width?: number }) => ({
    uri: options?.width ? `${uri}?w=${options.width}` : uri,
    headers: { Authorization: `Bearer ${token}` },
  })
);
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('@/lib/images', () => ({
  buildAuthenticatedImageSource: (uri: string, token: string, options?: { width?: number }) =>
    mockBuildAuthenticatedImageSource(uri, token, options),
}));
const openViewer = async () => {
  await fireEvent.press(screen.getByLabelText('Profilbild groß ansehen'));
  await fireEvent(screen.getByTestId('zoomable-photo'), 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  await fireEvent(screen.getByTestId('full-profile-image'), 'load', { source: { width: 512, height: 512 } });
  // Gesture handlers pick up the measured frame in a microtask.
  await act(async () => {});
};
const zoomState = () => screen.getByLabelText('Profilbild').props.accessibilityValue;

test('zooms with the shared photo view and resets on reopening', async () => {
  mockBuildAuthenticatedImageSource.mockClear();
  await render(
    <ProfileImageViewer uri="/photo.jpg">
      <Text>Avatar</Text>
    </ProfileImageViewer>
  );
  await openViewer();
  expect(mockBuildAuthenticatedImageSource).toHaveBeenCalledWith('/photo.jpg', 'token', { width: 1024 });
  expect(screen.getByTestId('full-profile-image').props.source).toEqual({
    uri: '/photo.jpg?w=1024',
    headers: { Authorization: 'Bearer token' },
  });
  expect(zoomState()).toEqual({ text: 'Originalgröße' });

  await act(async () => {
    fireGestureHandler(getByGestureTestId('zoomable-photo-pinch'), [
      { state: State.BEGAN, scale: 1, focalX: 200, focalY: 400 },
      { state: State.ACTIVE, scale: 1, focalX: 200, focalY: 400 },
      { state: State.ACTIVE, scale: 2, focalX: 200, focalY: 400 },
      { state: State.END, scale: 2, focalX: 200, focalY: 400 },
    ]);
  });
  expect(zoomState()).toEqual({ text: 'Vergrößert' });

  await fireEvent.press(screen.getByLabelText('Bild schließen'));
  expect(screen.queryByTestId('full-profile-image')).toBeNull();
  await openViewer();
  expect(zoomState()).toEqual({ text: 'Originalgröße' });
});

test('starts over when the picture changes behind the open view', async () => {
  const element = (uri?: string) => (
    <ProfileImageViewer uri={uri}>
      <Text>Avatar</Text>
    </ProfileImageViewer>
  );
  await render(element('/photo.jpg'));
  await openViewer();
  await fireEvent(screen.getByLabelText('Profilbild'), 'accessibilityTap');
  expect(zoomState()).toEqual({ text: 'Vergrößert' });
  await fireEvent(screen.getByTestId('full-profile-image'), 'error', { error: 'broken' });

  await screen.rerender(element('/new.jpg'));
  expect(zoomState()).toEqual({ text: 'Originalgröße' });
  expect(screen.getByLabelText('Profilbild wird geladen')).toBeTruthy();
  expect(screen.queryByText('Erneut versuchen')).toBeNull();
  expect(screen.getByTestId('full-profile-image').props.source).toMatchObject({ uri: '/new.jpg?w=1024' });

  await screen.rerender(element());
  expect(screen.queryByLabelText('Bild schließen')).toBeNull();
});

test('shows the cached avatar while loading and offers a retry after an error or a stalled request', async () => {
  // Faking these would let React Native's StatusBar hang Jest on Node 22, see login-screen.test.tsx.
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
  await render(
    <ProfileImageViewer uri="/photo.jpg">
      <Text>Avatar</Text>
    </ProfileImageViewer>
  );
  await fireEvent.press(screen.getByLabelText('Profilbild groß ansehen'));
  expect(screen.getByLabelText('Profilbild wird geladen')).toBeTruthy();
  expect(screen.getByTestId('full-profile-image').props.placeholder).toMatchObject({ uri: '/photo.jpg?w=256' });

  await fireEvent(screen.getByTestId('full-profile-image'), 'error', { error: 'timeout' });
  expect(screen.queryByLabelText('Profilbild wird geladen')).toBeNull();
  await fireEvent.press(screen.getByText('Erneut versuchen'));
  expect(screen.getByLabelText('Profilbild wird geladen')).toBeTruthy();

  await act(async () => { jest.advanceTimersByTime(15_000); });
  await fireEvent.press(screen.getByText('Erneut versuchen'));
  await fireEvent(screen.getByTestId('full-profile-image'), 'load', { source: { width: 512, height: 512 } });
  expect(screen.queryByLabelText('Profilbild wird geladen')).toBeNull();
  expect(screen.queryByText('Erneut versuchen')).toBeNull();
  jest.useRealTimers();
});

import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react-native';
import { Text, StyleSheet, PanResponder } from 'react-native';
import { ProfileImageViewer } from '@/components/profile-image-viewer';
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
test('opens a clean photo view, pinches to zoom and resets on reopening', async () => {
  mockBuildAuthenticatedImageSource.mockClear();
  jest.spyOn(PanResponder, 'create').mockImplementation(
    (config) =>
      ({
        panHandlers: {
          onResponderGrant: (event: any) => config.onPanResponderGrant?.(event, {} as any),
          onResponderRelease: (event: any) => config.onPanResponderRelease?.(event, { dx: 0, dy: 0 } as any),
        onResponderMove: (event: any) =>
            config.onPanResponderMove?.(event, { dx: 0, dy: 0 } as any),
        },
      }) as any
  );
  await render(
    <ProfileImageViewer uri="/photo.jpg">
      <Text>Avatar</Text>
    </ProfileImageViewer>
  );
  await fireEvent.press(screen.getByLabelText('Profilbild groß ansehen'));
  expect(mockBuildAuthenticatedImageSource).toHaveBeenCalledWith('/photo.jpg', 'token', undefined);
  expect(screen.getByTestId('full-profile-image').props.source).toEqual({
    uri: '/photo.jpg',
    headers: { Authorization: 'Bearer token' },
  });
  expect(screen.queryByLabelText('Vergrößern')).toBeNull();
  expect(screen.queryByLabelText('Verkleinern')).toBeNull();
  expect(screen.queryByLabelText('Zoom zurücksetzen')).toBeNull();
  await fireEvent(screen.getByTestId('profile-image-gestures'), 'responderGrant', {
    nativeEvent: {
      touches: [
        { pageX: 0, pageY: 0 },
        { pageX: 100, pageY: 0 },
      ],
    },
  });
  await fireEvent(screen.getByTestId('profile-image-gestures'), 'responderMove', {
    nativeEvent: {
      touches: [
        { pageX: 0, pageY: 0 },
        { pageX: 200, pageY: 0 },
      ],
    },
  });
  expect(
    StyleSheet.flatten(screen.getByTestId('full-profile-image').props.style).transform
  ).toContainEqual({ scale: 2 });
  await fireEvent.press(screen.getByLabelText('Bild schließen'));
  expect(screen.queryByTestId('full-profile-image')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Profilbild groß ansehen'));
  expect(
    StyleSheet.flatten(screen.getByTestId('full-profile-image').props.style).transform
  ).toContainEqual({ scale: 1 });
  await fireEvent(screen.getByTestId('profile-image-gestures'), 'responderGrant', { nativeEvent: { touches: [{ pageX: 0, pageY: 0 }] } });
  await fireEvent(screen.getByTestId('profile-image-gestures'), 'responderRelease', {});
  await fireEvent(screen.getByTestId('profile-image-gestures'), 'responderRelease', {});
  expect(StyleSheet.flatten(screen.getByTestId('full-profile-image').props.style).transform).toContainEqual({ scale: 2 });
  jest.restoreAllMocks();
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
  await fireEvent(screen.getByTestId('full-profile-image'), 'load', {});
  expect(screen.queryByLabelText('Profilbild wird geladen')).toBeNull();
  expect(screen.queryByText('Erneut versuchen')).toBeNull();
  jest.useRealTimers();
});

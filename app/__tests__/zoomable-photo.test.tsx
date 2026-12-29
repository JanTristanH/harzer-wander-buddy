import React from 'react';
import { Image, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { ZoomablePhoto } from '@/components/zoomable-photo';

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

const photoElement = () => <ZoomablePhoto uri="file:///spread.jpg" accessibilityLabel="Foto 1 in Großansicht" />;

async function renderPhoto() {
  // A 4:3 spread is shown 400 × 300 inside the 400 × 800 frame.
  jest.spyOn(Image, 'getSize').mockImplementation((_uri, success) => success(4000, 3000));
  await render(photoElement());
  const photo = screen.getByLabelText('Foto 1 in Großansicht');
  await fireEvent(photo, 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  // Gesture handlers pick up the measured frame in a microtask.
  await act(async () => {});
  return photo;
}

async function doubleTap(x: number, y: number) {
  await act(async () => {
    fireGestureHandler(getByGestureTestId('zoomable-photo-double-tap'), [
      { state: State.BEGAN, x, y },
      { state: State.ACTIVE, x, y },
      { state: State.END, x, y },
    ]);
  });
  await act(async () => {});
}

const containedImage = () => screen.container.queryAll((node) => node.props.resizeMode === 'contain')[0];

function photoTransform() {
  return StyleSheet.flatten(containedImage().parent?.props.style).transform;
}

test('shows the photo contained and unzoomed at first', async () => {
  const photo = await renderPhoto();
  expect(photo.props.accessibilityValue).toEqual({ text: 'Originalgröße' });
  expect(photoTransform()).toEqual([{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  const box = StyleSheet.flatten(containedImage().parent?.props.style);
  expect(box).toMatchObject({ width: 400, height: 300 });
});

test('double tap zooms into the tapped point and a second double tap resets', async () => {
  const photo = await renderPhoto();
  await doubleTap(320, 400);
  expect(photo.props.accessibilityValue).toEqual({ text: 'Vergrößert' });
  expect(photoTransform()).toEqual([{ translateX: -180 }, { translateY: 0 }, { scale: 2.5 }]);

  await doubleTap(200, 400);
  expect(photo.props.accessibilityValue).toEqual({ text: 'Originalgröße' });
  expect(photoTransform()).toEqual([{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
});

test('screen reader activation toggles the zoom', async () => {
  const photo = await renderPhoto();
  await fireEvent(photo, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
  expect(photo.props.accessibilityValue).toEqual({ text: 'Vergrößert' });
});

test('VoiceOver double tap toggles the zoom', async () => {
  const photo = await renderPhoto();
  await fireEvent(photo, 'accessibilityTap');
  expect(photo.props.accessibilityValue).toEqual({ text: 'Vergrößert' });
  await fireEvent(photo, 'accessibilityTap');
  expect(photo.props.accessibilityValue).toEqual({ text: 'Originalgröße' });
});

test('a smaller frame pulls a zoomed photo back inside its edges', async () => {
  const photo = await renderPhoto();
  await doubleTap(380, 400);
  const before = photoTransform()[0].translateX;
  await fireEvent(photo, 'layout', { nativeEvent: { layout: { width: 300, height: 800 } } });
  await screen.rerender(photoElement());
  // 300 wide frame: photo 300 × 225 at 2.5× allows at most (750 - 300) / 2 = 225.
  expect(photoTransform()[0].translateX).toBe(-225);
  expect(Math.abs(before)).toBeGreaterThan(225);
});

test('pinch zooms around the fingers and dragging stays inside the photo', async () => {
  const photo = await renderPhoto();
  await act(async () => {
    fireGestureHandler(getByGestureTestId('zoomable-photo-pinch'), [
      { state: State.BEGAN, scale: 1, focalX: 300, focalY: 400 },
      { state: State.ACTIVE, scale: 1, focalX: 300, focalY: 400 },
      { state: State.ACTIVE, scale: 2, focalX: 300, focalY: 400 },
      { state: State.END, scale: 2, focalX: 300, focalY: 400 },
    ]);
  });
  await act(async () => {});
  expect(photo.props.accessibilityValue).toEqual({ text: 'Vergrößert' });
  expect(photoTransform()).toEqual([{ translateX: -100 }, { translateY: 0 }, { scale: 2 }]);

  await act(async () => {
    fireGestureHandler(getByGestureTestId('zoomable-photo-pan'), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 50, translationY: -100 },
      { state: State.ACTIVE, translationX: 900, translationY: -100 },
      { state: State.END, translationX: 900, translationY: -100 },
    ]);
  });
  // The mocked animated style is only evaluated on render.
  await screen.rerender(photoElement());
  // At 2× the spread is 800 × 600: it may move 200 sideways but still fits vertically.
  expect(photoTransform()).toEqual([{ translateX: 200 }, { translateY: 0 }, { scale: 2 }]);
});

test('an image passed as child keeps the frame size and is bounded by its own aspect ratio', async () => {
  const getSize = jest.spyOn(Image, 'getSize').mockClear();
  const element = (aspect: number) => (
    <ZoomablePhoto accessibilityLabel="Profilbild" aspect={aspect}>
      <Image testID="child-image" source={{ uri: 'https://example.test/photo' }} />
    </ZoomablePhoto>
  );
  await render(element(0));
  await fireEvent(screen.getByLabelText('Profilbild'), 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  await screen.rerender(element(1));
  await act(async () => {});
  expect(getSize).not.toHaveBeenCalled();
  // A square photo is 1000 × 1000 at 2.5×: 300 sideways and 100 up or down at most.
  await doubleTap(400, 800);
  await screen.rerender(element(1));
  const layer = StyleSheet.flatten(screen.getByTestId('child-image').parent?.props.style);
  expect(layer.transform).toEqual([{ translateX: -300 }, { translateY: -100 }, { scale: 2.5 }]);
  expect(layer).toMatchObject({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 });
});

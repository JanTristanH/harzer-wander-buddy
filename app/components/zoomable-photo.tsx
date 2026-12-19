import { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { clampZoom, containSize, toggleZoom, UNZOOMED, zoomAround, type PhotoZoom } from '@/lib/photo-zoom';

/**
 * Local photo that can be inspected closely: pinch to zoom, double tap to zoom in or reset,
 * drag to move while zoomed. Inside a React Native `Modal`, wrap it in a `GestureHandlerRootView`.
 */
export function ZoomablePhoto({ uri, accessibilityLabel }: { uri: string; accessibilityLabel: string }) {
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [aspect, setAspect] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    // Without the aspect ratio the bounds fall back to the frame, so a failure only loosens them.
    Image.getSize(uri, (width, height) => setAspect(width / height), () => {});
  }, [uri]);
  const photo = containSize(frame, aspect);
  const { width: photoWidth, height: photoHeight } = photo;
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);

  // Where the last gesture or animation is heading; layout changes clamp this, not an in-between animation frame.
  const target = useSharedValue<PhotoZoom>(UNZOOMED);
  // A new frame or late aspect ratio can shrink the allowed offset; pull the photo back inside.
  // Read, clamp and write on the UI thread, in order with gestures, so a reset started meanwhile is never overwritten.
  useEffect(() => {
    const bounds = { width: photoWidth, height: photoHeight };
    scheduleOnUI((frameSize: typeof frame) => {
      'worklet';
      const goal = target.get();
      const next = clampZoom(goal, frameSize, bounds);
      if (next.x !== goal.x || next.y !== goal.y) {
        target.set(next);
        x.set(withTiming(next.x));
        y.set(withTiming(next.y));
      }
    }, frame);
  }, [frame, photoWidth, photoHeight, target, x, y]);

  function current(): PhotoZoom {
    'worklet';
    return { scale: scale.get(), x: x.get(), y: y.get() };
  }
  function apply(next: PhotoZoom, animate: boolean) {
    'worklet';
    target.set(next);
    scale.set(animate ? withTiming(next.scale) : next.scale);
    x.set(animate ? withTiming(next.x) : next.x);
    y.set(animate ? withTiming(next.y) : next.y);
  }
  function settle() {
    'worklet';
    scheduleOnRN(setZoomed, scale.get() > 1.01);
  }
  function toggle(focalX: number, focalY: number) {
    'worklet';
    const next = toggleZoom(current(), focalX, focalY, frame, photo);
    apply(next, true);
    return next.scale > 1;
  }

  const pinch = Gesture.Pinch()
    .withTestId('zoomable-photo-pinch')
    .onChange(({ scaleChange, focalX, focalY }) => {
      const zoom = current();
      const next = zoomAround(zoom, zoom.scale * scaleChange, focalX - frame.width / 2, focalY - frame.height / 2);
      apply(clampZoom(next, frame, photo), false);
    })
    .onEnd(settle);
  // Follow the centre of all fingers: on Android Pan otherwise tracks the last finger and drifts while pinching.
  const pan = Gesture.Pan()
    .withTestId('zoomable-photo-pan')
    .averageTouches(true)
    .onChange(({ changeX, changeY }) => {
      const zoom = current();
      apply(clampZoom({ ...zoom, x: zoom.x + changeX, y: zoom.y + changeY }, frame, photo), false);
    });
  const doubleTap = Gesture.Tap()
    .withTestId('zoomable-photo-double-tap')
    .numberOfTaps(2)
    .onEnd(({ x: tapX, y: tapY }, success) => {
      if (success) scheduleOnRN(setZoomed, toggle(tapX - frame.width / 2, tapY - frame.height / 2));
    });
  const gesture = Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan));

  function toggleFromAccessibility() {
    setZoomed(toggle(0, 0));
  }
  // Web: focusable with Tab, Enter or Space toggles the zoom.
  const webKeyboard =
    Platform.OS === 'web'
      ? ({
          focusable: true,
          onKeyDown: (event: { key: string; preventDefault: () => void }) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            toggleFromAccessibility();
          },
        } as object)
      : {};

  const transform = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gesture} touchAction="none">
      <View
        testID="zoomable-photo"
        style={styles.frame}
        collapsable={false}
        onLayout={({ nativeEvent }) => setFrame({ width: nativeEvent.layout.width, height: nativeEvent.layout.height })}
        accessible
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ text: zoomed ? 'Vergrößert' : 'Originalgröße' }}
        accessibilityHint={zoomed ? 'Doppeltippen setzt die Ansicht zurück.' : 'Doppeltippen vergrößert das Foto.'}
        accessibilityActions={[{ name: 'activate', label: zoomed ? 'Zurücksetzen' : 'Vergrößern' }]}
        onAccessibilityAction={toggleFromAccessibility}
        onAccessibilityTap={toggleFromAccessibility}
        {...webKeyboard}>
        <Animated.View style={[photo, transform]}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});

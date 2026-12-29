import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { StepSliderHeader } from '@/components/step-slider-header';
import { usePlannerColors } from '@/components/tour-planner-ui';
import {
  nearestStepIndex,
  sliderPosition,
  SLIDER_HEIGHT,
  SLIDER_THUMB,
  type StepSliderProps,
} from '@/lib/step-slider';

/** The thumb follows the finger; only whole steps cross from the UI thread to React. */
export function StepSlider({ label, value, values, format, onChange, testID }: StepSliderProps) {
  const planner = usePlannerColors();
  const last = values.length - 1;
  const index = nearestStepIndex(values, value);
  const width = useSharedValue(0);
  const position = useSharedValue(index / last);
  const dragging = useSharedValue(false);
  useEffect(() => {
    if (!dragging.get()) position.set(index / last);
  }, [dragging, index, last, position]);
  const commit = (next: number) => onChange(values[next]);
  const moveTo = (x: number) => {
    'worklet';
    const previous = Math.round(position.get() * last);
    position.set(sliderPosition(x, width.get()));
    const next = Math.round(position.get() * last);
    if (next !== previous) scheduleOnRN(commit, next);
  };
  const settle = () => {
    'worklet';
    dragging.set(false);
    position.set(Math.round(position.get() * last) / last);
  };
  // A vertical swipe that starts on the slider scrolls the page and keeps the value.
  const pan = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .onStart((event) => {
      dragging.set(true);
      moveTo(event.x);
    })
    .onUpdate((event) => moveTo(event.x))
    .onFinalize(() => {
      if (dragging.get()) settle();
    });
  // Android would otherwise accept a short vertical swipe as a tap.
  const tap = Gesture.Tap().maxDeltaY(10).onEnd((event) => {
    moveTo(event.x);
    settle();
  });
  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: position.get() * Math.max(0, width.get() - SLIDER_THUMB) }],
  }));
  const fill = useAnimatedStyle(() => ({
    width: SLIDER_THUMB / 2 + position.get() * Math.max(0, width.get() - SLIDER_THUMB),
  }));
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: last, now: index, text: format(value) }}
      accessibilityActions={[
        { name: 'increment', label: 'Mehr' },
        { name: 'decrement', label: 'Weniger' },
      ]}
      onAccessibilityAction={(event) => {
        const next = index + (event.nativeEvent.actionName === 'increment' ? 1 : -1);
        if (next >= 0 && next <= last) commit(next);
      }}>
      <StepSliderHeader label={label} value={format(value)} />
      <GestureDetector gesture={Gesture.Race(pan, tap)}>
        <View
          collapsable={false}
          style={styles.touch}
          onLayout={(event) => width.set(event.nativeEvent.layout.width)}>
          <View style={[styles.track, { backgroundColor: planner.inputBorder }]} />
          <Animated.View style={[styles.track, { backgroundColor: planner.button }, fill]} />
          <Animated.View
            style={[styles.thumb, { backgroundColor: planner.button, borderColor: planner.surface }, thumb]}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  touch: { height: SLIDER_HEIGHT, justifyContent: 'center' },
  track: { position: 'absolute', left: 0, width: '100%', height: 6, borderRadius: 3 },
  thumb: { width: SLIDER_THUMB, height: SLIDER_THUMB, borderRadius: SLIDER_THUMB / 2, borderWidth: 3 },
});

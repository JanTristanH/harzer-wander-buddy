import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const SETTLE = { duration: 220, reduceMotion: ReduceMotion.System };
const FLICK_VELOCITY = 500;
const FLICK_DISTANCE = 24;
const EDGE_RESISTANCE = 0.25;

/**
 * Horizontal paging between tabs that follows the finger during the swipe.
 * `position` is the fractional page index (e.g. 0.4 while dragging from page 0 to 1).
 */
export function useSwipePager({
  count,
  index,
  onIndexChange,
  testID,
}: {
  count: number;
  index: number;
  onIndexChange: (index: number) => void;
  testID?: string;
}) {
  const position = useSharedValue(index);
  const width = useSharedValue(0);
  const start = useSharedValue(index);

  useEffect(() => {
    position.set(withTiming(index, SETTLE));
  }, [index, position]);

  const last = count - 1;
  const gesture = Gesture.Pan()
    .maxPointers(1)
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .onBegin(() => {
      cancelAnimation(position);
      start.set(position.get());
    })
    .onUpdate(({ translationX }) => {
      const w = width.get();
      if (w <= 0) return;
      const next = start.get() - translationX / w;
      const overshoot = next < 0 ? next : next > last ? next - last : 0;
      position.set(next - overshoot * (1 - EDGE_RESISTANCE));
    })
    .onFinalize(({ translationX, velocityX }, success) => {
      if (!success) {
        position.set(withTiming(index, SETTLE));
        return;
      }
      const from = Math.round(start.get());
      let target = Math.round(position.get());
      if (Math.abs(velocityX) > FLICK_VELOCITY && Math.abs(translationX) >= FLICK_DISTANCE) {
        target = from + (velocityX < 0 ? 1 : -1);
      }
      // One page per swipe, never past the first or last tab.
      target = Math.max(0, from - 1, Math.min(last, from + 1, target));
      position.set(
        withTiming(target, SETTLE, (finished) => {
          if (finished && target !== index) scheduleOnRN(onIndexChange, target);
        }),
      );
    });
  if (testID) gesture.withTestId(testID);

  return { gesture, position, width };
}

/** Renders all pages side by side and shifts them with the pager position. */
export function SwipePagerPages({
  index,
  pages,
  pageStyle,
  position,
  style,
  width,
}: {
  index: number;
  pages: ReactNode[];
  pageStyle?: StyleProp<ViewStyle>;
  position: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  width: SharedValue<number>;
}) {
  const [heights, setHeights] = useState<number[]>([]);
  const row = useAnimatedStyle(() => ({
    transform: [{ translateX: -position.get() * width.get() }],
  }));

  return (
    <View
      onLayout={({ nativeEvent }) => width.set(nativeEvent.layout.width)}
      style={[styles.clip, style, heights[index] ? { height: heights[index] } : null]}>
      <Animated.View style={[styles.row, { width: `${pages.length * 100}%` }, row]}>
        {pages.map((page, pageIndex) => {
          const active = pageIndex === index;
          return (
            <View
              key={pageIndex}
              accessibilityElementsHidden={!active}
              aria-hidden={!active}
              importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
              onLayout={({ nativeEvent }) => {
                const height = nativeEvent.layout.height;
                setHeights((current) => {
                  if (current[pageIndex] === height) return current;
                  const next = [...current];
                  next[pageIndex] = height;
                  return next;
                });
              }}
              pointerEvents={active ? 'auto' : 'none'}
              style={[{ width: `${100 / pages.length}%` }, pageStyle]}>
              {page}
            </View>
          );
        })}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  row: {
    alignItems: 'flex-start',
    flexDirection: 'row',
  },
});

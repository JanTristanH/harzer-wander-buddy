import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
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
  // The page the pager is settling on; it can run ahead of `index` until the animation ends.
  const target = useSharedValue(index);
  const dragging = useSharedValue(false);

  const indexRef = useRef(index);
  indexRef.current = index;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const commit = useCallback((next: number) => {
    if (next !== indexRef.current) onIndexChangeRef.current(next);
  }, []);

  useEffect(() => {
    target.set(index);
    position.set(withTiming(index, SETTLE));
  }, [index, position, target]);

  const last = count - 1;
  const settle = (next: number) => {
    'worklet';
    target.set(next);
    position.set(
      withTiming(next, SETTLE, (finished) => {
        if (finished) scheduleOnRN(commit, next);
      }),
    );
  };

  const gesture = Gesture.Pan()
    .maxPointers(1)
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    // Take over a running settle animation only once the swipe is really horizontal.
    .onStart(() => {
      cancelAnimation(position);
      start.set(position.get());
      dragging.set(true);
    })
    .onUpdate(({ translationX }) => {
      const w = width.get();
      if (w <= 0) return;
      const next = start.get() - translationX / w;
      const overshoot = next < 0 ? next : next > last ? next - last : 0;
      position.set(next - overshoot * (1 - EDGE_RESISTANCE));
    })
    .onFinalize(({ translationX, velocityX }, success) => {
      if (!dragging.get()) return;
      dragging.set(false);
      const from = target.get();
      if (!success) {
        settle(from);
        return;
      }
      const offset = position.get() - from;
      let direction = Math.abs(offset) >= 0.5 ? Math.sign(offset) : 0;
      if (Math.abs(velocityX) > FLICK_VELOCITY && Math.abs(translationX) >= FLICK_DISTANCE) {
        direction = velocityX < 0 ? 1 : -1;
      }
      // One page per swipe, never past the first or last tab.
      settle(Math.max(0, Math.min(last, from + direction)));
    });
  if (testID) gesture.withTestId(testID);

  return { gesture, position, width };
}

function PagerPage({
  active,
  children,
  onHeight,
  style,
}: {
  active: boolean;
  children: ReactNode;
  onHeight: (height: number) => void;
  style: StyleProp<ViewStyle>;
}) {
  const ref = useRef<View>(null);

  // aria-hidden does not take buttons out of the keyboard tab order on the web; inert does.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = ref.current as unknown as HTMLElement | null;
    if (node) node.inert = !active;
  }, [active]);

  return (
    <View
      ref={ref}
      accessibilityElementsHidden={!active}
      aria-hidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
      pointerEvents={active ? 'auto' : 'none'}
      style={style}>
      {children}
    </View>
  );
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
  const heights = useSharedValue<number[]>([]);
  const row = useAnimatedStyle(() => ({
    transform: [{ translateX: -position.get() * width.get() }],
  }));
  // Blend the heights of the two visible pages so neither is cut off during the transition.
  const clip = useAnimatedStyle(() => {
    const measured = heights.get();
    const at = Math.max(0, Math.min(pages.length - 1, position.get()));
    const lower = Math.floor(at);
    const upper = Math.ceil(at);
    const from = measured[lower];
    const to = measured[upper];
    if (!from || !to) return {};
    return { height: from + (to - from) * (at - lower) };
  });

  return (
    <Animated.View
      onLayout={({ nativeEvent }) => width.set(nativeEvent.layout.width)}
      style={[styles.clip, style, clip]}>
      <Animated.View style={[styles.row, { width: `${pages.length * 100}%` }, row]}>
        {pages.map((page, pageIndex) => (
          <PagerPage
            key={pageIndex}
            active={pageIndex === index}
            onHeight={(height) => {
              const current = heights.get();
              if (current[pageIndex] === height) return;
              const next = [...current];
              next[pageIndex] = height;
              heights.set(next);
            }}
            style={[{ width: `${100 / pages.length}%` }, pageStyle]}>
            {page}
          </PagerPage>
        ))}
      </Animated.View>
    </Animated.View>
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

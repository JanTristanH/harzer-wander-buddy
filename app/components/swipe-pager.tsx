import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle, type ViewInstance } from 'react-native';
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
  // Every tap, swipe or external index change starts a new transition. A commit queued for
  // the JS thread only applies while its transition is still the latest one.
  const generation = useSharedValue(0);

  const indexRef = useRef(index);
  indexRef.current = index;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const commit = useCallback(
    (next: number, transition: number) => {
      if (transition !== generation.get()) return;
      if (next !== indexRef.current) onIndexChangeRef.current(next);
    },
    [generation],
  );

  const last = count - 1;
  const settle = (next: number) => {
    'worklet';
    const page = Math.max(0, Math.min(last, next));
    const transition = generation.get() + 1;
    generation.set(transition);
    target.set(page);
    position.set(
      withTiming(page, SETTLE, (finished) => {
        if (finished) scheduleOnRN(commit, page, transition);
      }),
    );
  };

  // Follow index changes made outside the pager, but never undo a newer target.
  useEffect(() => {
    if (target.get() !== index) settle(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new index starts a transition
  }, [index]);

  const gesture = Gesture.Pan()
    .maxPointers(1)
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    // Take over a running settle animation only once the swipe is really horizontal.
    .onStart(() => {
      generation.set(generation.get() + 1);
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
      if (!success) {
        settle(target.get());
        return;
      }
      // Measure from the page the finger picked up, not from where an interrupted animation was heading.
      const from = Math.max(0, Math.min(last, Math.round(start.get())));
      const offset = position.get() - from;
      let direction = Math.abs(offset) >= 0.5 ? Math.sign(offset) : 0;
      if (Math.abs(velocityX) > FLICK_VELOCITY && Math.abs(translationX) >= FLICK_DISTANCE) {
        // A flick against the drag direction cancels the swipe.
        direction = Math.sign(velocityX) === Math.sign(translationX) ? (velocityX < 0 ? 1 : -1) : 0;
      }
      // One page per swipe, never past the first or last tab.
      settle(Math.max(0, Math.min(last, from + direction)));
    });
  if (testID) gesture.withTestId(testID);

  // Taps go through here so they also retarget a settle animation that has not committed yet.
  const goTo = (next: number) => settle(next);

  return { gesture, goTo, position, width };
}

function PagerPage({
  active,
  children,
  onHeight,
  panelProps,
  style,
}: {
  active: boolean;
  children: ReactNode;
  onHeight?: (height: number) => void;
  panelProps?: Record<string, unknown>;
  style: StyleProp<ViewStyle>;
}) {
  const ref = useRef<ViewInstance>(null);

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
      onLayout={onHeight ? ({ nativeEvent }) => onHeight(nativeEvent.layout.height) : undefined}
      pointerEvents={active ? 'auto' : 'none'}
      style={style}
      {...panelProps}>
      {children}
    </View>
  );
}

/**
 * Animated styles for a filter chip that belongs to a swipe pager: the active fill fades in
 * with the swipe position, the label colour switches at the midpoint to keep its contrast.
 */
export function usePagerChipStyles(
  position: SharedValue<number>,
  index: number,
  colors: { active: string; inactive: string },
) {
  const { active, inactive } = colors;
  const fill = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - Math.abs(position.get() - index)),
  }));
  const label = useAnimatedStyle(() => ({
    color: Math.abs(position.get() - index) < 0.5 ? active : inactive,
  }));
  return { fill, label };
}

/**
 * Renders all pages side by side and shifts them with the pager position.
 * By default the pager takes the height of the visible page. With `fill` it fills the height
 * it is given instead, so every page can be its own scroll container.
 */
export function SwipePagerPages({
  fill = false,
  index,
  pages,
  pagePanelProps,
  pageStyle,
  position,
  style,
  width,
}: {
  fill?: boolean;
  index: number;
  pages: ReactNode[];
  /** Extra props per page, e.g. the tab panel role and its label for assistive technology. */
  pagePanelProps?: (pageIndex: number) => Record<string, unknown>;
  pageStyle?: StyleProp<ViewStyle>;
  position: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  width: SharedValue<number>;
}) {
  const pageCount = pages.length;
  // Collect measurements on the JS side and publish a fresh snapshot, so batched layout
  // events cannot overwrite each other with a stale copy of the shared array.
  const measured = useRef<number[]>([]);
  const heights = useSharedValue<number[]>([]);
  const row = useAnimatedStyle(() => ({
    transform: [{ translateX: -position.get() * width.get() }],
  }));
  // Blend the heights of the two visible pages so neither is cut off during the transition.
  const clip = useAnimatedStyle(() => {
    if (fill) return {};
    const snapshot = heights.get();
    const at = Math.max(0, Math.min(pageCount - 1, position.get()));
    const lower = Math.floor(at);
    const upper = Math.ceil(at);
    const from = snapshot[lower];
    const to = snapshot[upper];
    if (!from || !to) return {};
    return { height: from + (to - from) * (at - lower) };
  });

  return (
    <Animated.View
      onLayout={({ nativeEvent }) => width.set(nativeEvent.layout.width)}
      style={[styles.clip, fill && styles.fill, style, clip]}>
      <Animated.View style={[styles.row, fill && styles.rowFill, { width: `${pageCount * 100}%` }, row]}>
        {pages.map((page, pageIndex) => (
          <PagerPage
            key={pageIndex}
            active={pageIndex === index}
            onHeight={
              fill
                ? undefined
                : (height) => {
                    if (measured.current[pageIndex] === height) return;
                    measured.current[pageIndex] = height;
                    heights.set([...measured.current]);
                  }
            }
            panelProps={pagePanelProps?.(pageIndex)}
            style={[{ width: `${100 / pageCount}%` }, fill && styles.pageFill, pageStyle]}>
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
  fill: {
    flex: 1,
  },
  pageFill: {
    height: '100%',
  },
  row: {
    alignItems: 'flex-start',
    flexDirection: 'row',
  },
  rowFill: {
    alignItems: 'stretch',
    height: '100%',
  },
});

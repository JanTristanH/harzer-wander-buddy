import React, { useEffect, useImperativeHandle, useState, type ReactNode, type Ref } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedProps,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from '@/components/safe-area';
import { scheduleOnRN } from 'react-native-worklets';

import { BuddyColors, Layout } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';

export type TourSheetPosition = 'peek' | 'middle' | 'full';
export type TourSheetRef = { moveTo: (position: TourSheetPosition) => void };

export type TourSheetProps = {
  ref?: Ref<TourSheetRef>;
  /** Fills the area behind the sheet. `showRoute` first uncovers the map, if needed. */
  map: (state: { sheetHeight: number; showRoute?: () => void }) => ReactNode;
  /** Short context next to the handle. */
  label?: string;
  /** Pinned below the handle; `compact` while the web sheet is pulled down. */
  summary: (compact: boolean) => ReactNode;
  /** Scrollable details. */
  children: ReactNode;
  footer: (compact: boolean) => ReactNode;
  /** Resets the scroll position when it changes. */
  contentKey?: string;
  /** Drop the details instead of squeezing them while the web sheet is pulled down. */
  hideContentWhenCompact?: boolean;
  /** Clears the map, e.g. for the search, without losing the sheet's position. */
  hidden?: boolean;
};

/**
 * Map with a draggable sheet, shared by the tour view, the suggestions and the tour editor.
 * It reaches the bottom edge of the screen and keeps its actions above the safe area.
 */
export function TourSheet({ ref, map, label, summary, children, footer, contentKey, hidden = false }: TourSheetProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(700);
  const [visible, setVisible] = useState(350);
  const [handleHeight, setHandleHeight] = useState(52);
  const [summaryHeight, setSummaryHeight] = useState(160);
  const [footerHeight, setFooterHeight] = useState(115);
  const maximum = Math.max(240, height - 24);
  const peek = Math.min(handleHeight + footerHeight, maximum);
  const minimumSummary = Math.min(Math.max(290, summaryHeight + footerHeight + 12), maximum);
  const middle = Math.max(minimumSummary, Math.min(390, height * 0.55));
  const y = useSharedValue(maximum - middle);
  const start = useSharedValue(0);
  const collapsed = visible < middle - 0.5;
  // Only remeasurements should reposition the sheet without a spring.
  const selected = React.useRef<TourSheetPosition>('middle');
  useEffect(() => {
    const target = selected.current === 'peek' ? peek : selected.current === 'full' ? maximum : middle;
    setVisible(target);
    y.set(maximum - target);
  }, [middle, maximum, peek, y]);
  const settle = (next: number) => {
    selected.current = next === 0 ? 'full' : next === maximum - peek ? 'peek' : 'middle';
    setVisible(maximum - next);
  };
  const move = (next: number) => {
    y.set(
      withSpring(next, {
        duration: 300,
        dampingRatio: 0.8,
        overshootClamping: true,
        reduceMotion: ReduceMotion.System,
      }),
    );
    settle(next);
  };
  useImperativeHandle(ref, () => ({
    moveTo: (position) => move(position === 'full' ? 0 : maximum - (position === 'peek' ? peek : middle)),
  }));
  const drag = (distance: number) => {
    'worklet';
    y.set(Math.max(0, Math.min(maximum - peek, start.get() + distance)));
  };
  const release = (velocity: number, furthest = Infinity) => {
    'worklet';
    const projected = Math.min(furthest, y.get() + velocity * 0.12);
    const targets = [0, maximum - middle, maximum - peek];
    let target = targets[0];
    for (const candidate of targets)
      if (Math.abs(candidate - projected) < Math.abs(target - projected)) target = candidate;
    y.set(
      withSpring(target, {
        duration: 300,
        dampingRatio: 0.8,
        velocity,
        overshootClamping: true,
        reduceMotion: ReduceMotion.System,
      }),
    );
    scheduleOnRN(settle, target);
  };
  const gesture = Gesture.Pan()
    .onBegin(() => {
      start.set(y.get());
    })
    .onUpdate((event) => {
      drag(event.translationY);
    })
    .onEnd((event) => {
      release(event.velocityY);
    });
  // Pulling the list down past its first line moves the sheet. From then on the
  // finger moves only the sheet, so the list never scrolls underneath it.
  const offset = useSharedValue(0);
  const pulling = useSharedValue(false);
  const origin = useSharedValue(0);
  const last = useSharedValue(0);
  // New content remounts the list at its first line without a scroll event.
  useEffect(() => {
    offset.set(0);
  }, [offset, contentKey]);
  const onScroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.y);
  });
  const listProps = useAnimatedProps(() => ({ scrollEnabled: !pulling.get() }));
  const pull = Gesture.Pan()
    .withTestId('tour-sheet-pull')
    .activeOffsetY([-8, 8])
    // Leaves sideways swipes to rows inside the list, e.g. the editor's nearby stamps.
    .failOffsetX([-12, 12])
    .onStart((event) => {
      last.set(event.translationY);
    })
    .onUpdate((event) => {
      if (!pulling.get() && offset.get() <= 0 && event.translationY > last.get()) {
        pulling.set(true);
        origin.set(last.get());
        start.set(y.get());
      }
      last.set(event.translationY);
      if (pulling.get()) drag(event.translationY - origin.get());
    })
    .onFinalize((event, success) => {
      if (!pulling.get()) return;
      pulling.set(false);
      // A flick that belongs to scrolling must not skip the middle position.
      // Halfway, because a second flick may start before the spring has settled.
      const opened = start.get() < (maximum - middle) / 2;
      release(success ? event.velocityY : 0, opened ? Math.max(y.get(), maximum - middle) : undefined);
    });
  const listGesture = Gesture.Simultaneous(pull, Gesture.Native());
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  // Opacity keeps the measured heights, so the sheet returns exactly where it was.
  const hiddenProps = {
    accessibilityElementsHidden: hidden,
    importantForAccessibility: hidden ? 'no-hide-descendants' : 'auto',
    pointerEvents: hidden ? 'none' : 'auto',
  } as const;
  const detailProps = {
    accessibilityElementsHidden: collapsed,
    importantForAccessibility: collapsed ? 'no-hide-descendants' : 'auto',
  } as const;

  return (
    <View
      testID="tour-map-sheet"
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        {map({
          sheetHeight: collapsed ? peek : middle,
          showRoute: collapsed || peek === middle ? undefined : () => move(maximum - peek),
        })}
      </View>
      <Animated.View
        {...hiddenProps}
        testID="tour-bottom-sheet"
        style={[styles.sheet, { height: maximum }, style, hidden && styles.hidden]}>
        <View onLayout={(event) => setSummaryHeight(event.nativeEvent.layout.height)}>
          <GestureDetector gesture={gesture}>
            <Animated.View>
              <Pressable
                testID="tour-sheet-handle"
                onLayout={(event) => setHandleHeight(event.nativeEvent.layout.height)}
                accessibilityRole="adjustable"
                accessibilityLabel="Höhe der Touren-Details"
                accessibilityValue={{ min: Math.round(peek), max: Math.round(maximum), now: Math.round(visible) }}
                accessibilityActions={[
                  { name: 'increment', label: 'Details aufklappen' },
                  { name: 'decrement', label: 'Karte anzeigen' },
                ]}
                onAccessibilityAction={(event) =>
                  move(event.nativeEvent.actionName === 'increment' ? 0 : maximum - peek)
                }
                onPress={() => move(collapsed ? maximum - middle : visible < maximum - 30 ? 0 : maximum - peek)}
                style={styles.handle}>
                <View style={styles.grabber} />
                <Text style={styles.label}>{label ?? 'Tour & Stationen'}</Text>
              </Pressable>
            </Animated.View>
          </GestureDetector>
          {/* `collapsed` flips while the first heights are measured. Without collapsable={false}, Android
              drops and recreates this view each time, which can blank the whole app
              (https://github.com/react/react-native/issues/60018). */}
          <View {...detailProps} collapsable={false} testID="tour-sheet-summary" style={styles.summary}>{summary(false)}</View>
        </View>
        <GestureDetector key={contentKey} gesture={listGesture}>
          <Animated.ScrollView
            {...detailProps}
            testID="tour-sheet-list"
            animatedProps={listProps}
            onScroll={onScroll}
            scrollEventThrottle={16}
            // Android swallows taps until its overscroll effect has been drawn to
            // the end, which never happens once the collapsed list has no height.
            overScrollMode="never"
            keyboardShouldPersistTaps="handled"
            style={{ height: Math.max(0, visible - summaryHeight - footerHeight), flexGrow: 0 }}
            contentContainerStyle={styles.content}>
            {children}
          </Animated.ScrollView>
        </GestureDetector>
      </Animated.View>
      <View
        {...hiddenProps}
        testID="tour-sheet-footer"
        onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
        style={[styles.footer, { paddingBottom: Math.max(12, insets.bottom) }, hidden && styles.hidden]}>
        {footer(false)}
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  root: { flex: 1, overflow: 'hidden' },
  sheet: {
    position: 'absolute', bottom: 0, width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center',
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    backgroundColor: colors.fill('#fff'), elevation: 10,
    shadowColor: BuddyColors.titleText, shadowOffset: { width: 0, height: -5 }, shadowOpacity: 0.12, shadowRadius: 16,
  },
  hidden: { opacity: 0 },
  handle: { minHeight: 48, padding: 12, alignItems: 'center', justifyContent: 'center' },
  grabber: { width: 42, height: 4, borderRadius: 4, backgroundColor: colors.fill('#c7d2c3'), marginBottom: 8 },
  label: { fontSize: 12, color: colors.buddy.hint },
  summary: { paddingHorizontal: 22 },
  content: { paddingHorizontal: 22, paddingBottom: 20 },
  // Above the sheet (elevation 10 on Android), so the actions stay in place while it moves.
  footer: {
    position: 'absolute', bottom: 0, width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center',
    paddingHorizontal: 22, paddingTop: 12, gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.buddy.border,
    backgroundColor: colors.fill('#fff'), elevation: 11,
  },
}));

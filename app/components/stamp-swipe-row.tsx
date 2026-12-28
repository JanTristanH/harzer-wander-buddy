import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import { resistedOffset } from '@/hooks/use-carousel-edge';
import { useEffect, type PropsWithChildren } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const ACTIONS_WIDTH = 156;

type Props = PropsWithChildren<{
  enabled: boolean;
  open: boolean;
  /** Steps back while another row shows its actions. */
  dimmed?: boolean;
  onOpenChange: (open: boolean) => void;
  onStamp?: () => void;
  onRemove?: () => void;
  testID: string;
}>;

export function StampSwipeRow({ children, enabled, open, dimmed = false, onOpenChange, onStamp, onRemove, testID }: Props) {
  const colors = useTheme();
  const styles = useStyles();
  const width = useSharedValue(0);
  const offset = useSharedValue(0);
  const focus = useSharedValue(1);
  const canStamp = Boolean(onStamp);
  const restingOffset = open ? ACTIONS_WIDTH : 0;

  useEffect(() => {
    offset.set(withTiming(restingOffset));
  }, [offset, restingOffset]);

  useEffect(() => {
    focus.set(withTiming(dimmed ? 0.6 : 1, { duration: 200 }));
  }, [dimmed, focus]);

  const pan = Gesture.Pan()
    .withTestId(testID)
    .enabled(enabled)
    .maxPointers(1)
    .activeOffsetX(open ? [-12, 12] : -12)
    .failOffsetY([-10, 10])
    .onUpdate(({ translationX }) => {
      const max = canStamp ? width.get() : ACTIONS_WIDTH;
      const next = restingOffset - translationX;
      // Past either end the card keeps following the finger, but with growing resistance.
      offset.set(next < 0 ? resistedOffset(next) : next > max ? max + resistedOffset(next - max) : next);
    })
    .onEnd(({ translationX }, success) => {
      if (!success) return;
      const distance = restingOffset - translationX;
      const fullSwipe = onStamp && width.get() > 0 &&
        distance >= Math.max(ACTIONS_WIDTH + 32, width.get() * 0.72);
      const reveal = !fullSwipe && distance >= ACTIONS_WIDTH / 2;
      offset.set(withTiming(reveal ? ACTIONS_WIDTH : 0));
      scheduleOnRN(onOpenChange, reveal);
      if (fullSwipe) scheduleOnRN(onStamp);
    })
    .onFinalize((_event, success) => {
      if (!success) offset.set(withTiming(restingOffset));
    });

  const card = useAnimatedStyle(() => ({
    opacity: focus.get(),
    transform: [{ translateX: -offset.get() }],
  }));
  // Reveal only the part of the action layer the card has moved away from. The card is
  // translucent while pressed (also at the start of every list scroll and during the
  // closing animation) and would otherwise let the covered action bubbles shine through.
  const revealedActions = useAnimatedStyle(() => ({
    width: Math.min(Math.max(offset.get(), 0), ACTIONS_WIDTH),
  }));
  const fullSwipeBackground = useAnimatedStyle(() => ({
    width: Math.max(offset.get(), 0),
    opacity: canStamp && offset.get() >= Math.max(ACTIONS_WIDTH + 32, width.get() * 0.72) ? 1 : 0,
  }));

  return (
    <View style={styles.row} onLayout={({ nativeEvent }) => width.set(nativeEvent.layout.width)} testID={testID}>
      {enabled ? (
        <Animated.View
          pointerEvents={open ? 'box-none' : 'none'}
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
          aria-hidden={!open}
          testID={`${testID}-actions`}
          style={[styles.actionsReveal, revealedActions]}>
          <View pointerEvents="box-none" style={styles.actions}>
            <SwipeAction label="Stempel entfernen" icon="minus" kind="remove" open={open} onPress={onRemove} />
            <SwipeAction label="Stempeln" icon="check" kind="stamp" open={open} onPress={onStamp} />
          </View>
        </Animated.View>
      ) : null}
      {enabled && canStamp ? (
        <Animated.View pointerEvents="none" style={[styles.fullSwipe, fullSwipeBackground]}>
          <Feather name="check" size={24} color={colors.ink('#fff')} />
        </Animated.View>
      ) : null}
      <GestureDetector gesture={pan} touchAction="pan-y">
        <Animated.View style={[styles.card, card]}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

function SwipeAction({ label, icon, kind, open, onPress }: {
  label: string;
  icon: 'check' | 'minus';
  kind: 'stamp' | 'remove';
  open: boolean;
  onPress?: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  // Closed actions stay out of reach for touch, keyboard (RN Web keeps tabindex) and
  // screen readers; the card offers the same actions as accessibility actions.
  const disabled = !open || !onPress;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      focusable={!disabled}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={styles.action}>
      <View style={[styles.bubble, onPress ? styles[kind] : styles.disabledBubble]}>
        <Feather name={icon} size={22} color={!onPress ? colors.ink('#666b62') : kind === 'remove' ? '#fff' : colors.ink('#fff')} />
      </View>
      <Text style={[styles.label, !onPress && styles.disabledLabel]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { flex: 1, overflow: 'hidden', borderRadius: 18 },
  card: { flex: 1 },
  actionsReveal: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    overflow: 'hidden',
  },
  actions: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: ACTIONS_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
  },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 76 },
  bubble: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  stamp: { backgroundColor: colors.fill('#2e6b4b') },
  remove: { backgroundColor: '#9a3c30' },
  disabledBubble: { backgroundColor: colors.fill('#e1e0da') },
  label: { color: colors.ink('#283b2e'), fontSize: 12, lineHeight: 14, minHeight: 28, fontWeight: '600', textAlign: 'center' },
  disabledLabel: { color: colors.ink('#666b62') },
  fullSwipe: {
    position: 'absolute', top: 0, bottom: 0, right: 0,
    backgroundColor: colors.fill('#2e6b4b'), alignItems: 'flex-end', justifyContent: 'center', paddingRight: 26,
  },
}));

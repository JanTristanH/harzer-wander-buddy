import Feather from '@expo/vector-icons/Feather';
import { useEffect, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const ACTIONS_WIDTH = 156;

type Props = PropsWithChildren<{
  enabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStamp?: () => void;
  onRemove?: () => void;
  testID: string;
}>;

export function StampSwipeRow({ children, enabled, open, onOpenChange, onStamp, onRemove, testID }: Props) {
  const width = useSharedValue(0);
  const offset = useSharedValue(0);
  const canStamp = Boolean(onStamp);
  const restingOffset = open ? ACTIONS_WIDTH : 0;

  useEffect(() => {
    offset.set(withTiming(restingOffset));
  }, [offset, restingOffset]);

  const pan = Gesture.Pan()
    .withTestId(testID)
    .enabled(enabled)
    .maxPointers(1)
    .activeOffsetX(open ? [-12, 12] : -12)
    .failOffsetY([-10, 10])
    .onUpdate(({ translationX }) => {
      const max = canStamp ? width.get() : ACTIONS_WIDTH;
      offset.set(Math.min(max, Math.max(0, restingOffset - translationX)));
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
    transform: [{ translateX: -offset.get() }],
  }));
  // Hide the action layer while the card covers it. The card is translucent while
  // pressed (also at the start of every list scroll) and would otherwise let the
  // coloured action bubbles shine through.
  const actionsVisibility = useAnimatedStyle(() => ({
    opacity: offset.get() > 0 ? 1 : 0,
  }));
  const fullSwipeBackground = useAnimatedStyle(() => ({
    width: offset.get(),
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
          style={[styles.actions, actionsVisibility]}>
          <SwipeAction label="Stempel entfernen" icon="minus" kind="remove" open={open} onPress={onRemove} />
          <SwipeAction label="Stempeln" icon="check" kind="stamp" open={open} onPress={onStamp} />
        </Animated.View>
      ) : null}
      {enabled && canStamp ? (
        <Animated.View pointerEvents="none" style={[styles.fullSwipe, fullSwipeBackground]}>
          <Feather name="check" size={24} color="#fff" />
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!onPress}
      focusable={open && Boolean(onPress)}
      accessibilityState={{ disabled: !onPress }}
      onPress={onPress}
      style={styles.action}>
      <View style={[styles.bubble, onPress ? styles[kind] : styles.disabledBubble]}>
        <Feather name={icon} size={22} color={onPress ? '#fff' : '#666b62'} />
      </View>
      <Text style={[styles.label, !onPress && styles.disabledLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, overflow: 'hidden', borderRadius: 18 },
  card: { flex: 1 },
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
  stamp: { backgroundColor: '#2e6b4b' },
  remove: { backgroundColor: '#9a3c30' },
  disabledBubble: { backgroundColor: '#e1e0da' },
  label: { color: '#283b2e', fontSize: 12, lineHeight: 14, minHeight: 28, fontWeight: '600', textAlign: 'center' },
  disabledLabel: { color: '#666b62' },
  fullSwipe: {
    position: 'absolute', top: 0, bottom: 0, right: 0,
    backgroundColor: '#2e6b4b', alignItems: 'flex-end', justifyContent: 'center', paddingRight: 26,
  },
});

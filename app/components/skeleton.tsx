import React, { useEffect } from 'react';
import { Animated, Easing, Platform, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';
import { useMotionPreference } from '@/hooks/motion-preference';

type SkeletonTone = 'base' | 'muted' | 'strong';

function resolveToneColor(tone: SkeletonTone) {
  switch (tone) {
    case 'muted':
      return '#ECE6DA';
    case 'strong':
      return '#DDD5C7';
    case 'base':
    default:
      return '#E6E0D4';
  }
}

// All blocks on screen share one loop, so they breathe in sync and cost one animation.
const breath = new Animated.Value(1);
let blocks = 0;
let loop: Animated.CompositeAnimation | null = null;

function useBreath() {
  const reduced = useMotionPreference();
  useEffect(() => {
    if (reduced) return;
    if (++blocks === 1) {
      const step = (toValue: number) => Animated.timing(breath, {
        toValue, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web',
        isInteraction: false,
      });
      loop = Animated.loop(Animated.sequence([step(0.55), step(1)]), { iterations: -1 });
      loop.start();
    }
    return () => {
      if (--blocks) return;
      loop?.stop();
      breath.setValue(1);
    };
  }, [reduced]);
  return reduced ? null : { opacity: breath };
}

export function SkeletonBlock({
  width = '100%',
  height = 14,
  radius = 10,
  tone = 'base',
  style,
}: {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  tone?: SkeletonTone;
  style?: StyleProp<ViewStyle>;
}) {
  const breathing = useBreath();
  return (
    <Animated.View
      style={[
        styles.block,
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: resolveToneColor(tone),
        },
        style,
        breathing,
      ]}
    />
  );
}

export function SkeletonCircle({
  size,
  tone = 'base',
  style,
}: {
  size: number;
  tone?: SkeletonTone;
  style?: StyleProp<ViewStyle>;
}) {
  return <SkeletonBlock height={size} radius={size / 2} style={style} tone={tone} width={size} />;
}

const styles = StyleSheet.create({
  block: {
    overflow: 'hidden',
  },
});

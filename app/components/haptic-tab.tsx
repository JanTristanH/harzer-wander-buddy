import { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { PlatformPressable } from '@react-navigation/elements';
import { Platform } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useMotionPreference } from '@/hooks/motion-preference';
import { triggerHaptic } from '@/lib/haptics-preferences';

const AnimatedPressable = Animated.createAnimatedComponent(PlatformPressable);

export function HapticTab(props: BottomTabBarButtonProps) {
  const scale = useSharedValue(1);
  const reducedMotion = useMotionPreference();
  const feedback = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));
  const selected = props['aria-selected'] ?? props.accessibilityState?.selected;

  return (
    <AnimatedPressable
      {...props}
      style={[props.style, feedback]}
      pressOpacity={reducedMotion ? 0.8 : props.pressOpacity}
      onPressIn={(event) => {
        if (!reducedMotion) scale.set(withTiming(0.95, { duration: 85 }));
        props.onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (!reducedMotion) scale.set(withSpring(1, { duration: 230, dampingRatio: 0.72 }));
        props.onPressOut?.(event);
      }}
      onPress={(ev) => {
        if (Platform.OS !== 'web' && !selected) {
          void triggerHaptic('tabChange').catch(() => {
            // Keep tab navigation robust when haptics are unavailable.
          });
        }
        props.onPress?.(ev);
      }}
    />
  );
}

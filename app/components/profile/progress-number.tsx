import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, type StyleProp, Text, type TextStyle } from 'react-native';
import { useMotionPreference } from '@/hooks/motion-preference';

export function ProfileProgressNumber({
  value,
  suffix = '',
  style,
}: {
  value: number;
  suffix?: string;
  style?: StyleProp<TextStyle>;
}) {
  const [displayValue, setDisplayValue] = useState(value);
  const progress = useRef(new Animated.Value(value)).current;
  const reduceMotion = useMotionPreference();

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(value);
      setDisplayValue(value);
      return;
    }

    const listener = progress.addListener(({ value: next }) => setDisplayValue(Math.round(next)));
    const animation = Animated.timing(progress, {
      toValue: value,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
      progress.removeListener(listener);
    };
  }, [progress, reduceMotion, value]);

  return (
    <Text accessibilityLabel={`${value}${suffix}`} style={[style, { fontVariant: ['tabular-nums'] }]}>
      {displayValue}{suffix}
    </Text>
  );
}

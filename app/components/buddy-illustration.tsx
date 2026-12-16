import { Image, type ImageProps } from 'expo-image';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform } from 'react-native';

import { useReduceMotion } from '@/hooks/use-reduce-motion';

export function BuddyIllustration({ source, style }: Pick<ImageProps, 'source' | 'style'>) {
  const reduced = useReduceMotion();
  const progress = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }

    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 1500,
      easing: Easing.linear,
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reduced, source]);

  const inputRange = [0, 0.18, 0.42, 0.68, 0.84, 1];
  return (
    <Animated.View style={{ alignSelf: 'center', transform: [
      { translateY: progress.interpolate({ inputRange, outputRange: [0, 2, -7, 0, -2, 0] }) },
      { rotate: progress.interpolate({ inputRange, outputRange: ['0deg', '-3deg', '4deg', '-2deg', '1deg', '0deg'] }) },
    ] }}>
      <Image accessible={false} contentFit="contain" source={source} style={style} />
    </Animated.View>
  );
}

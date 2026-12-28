import { useEffect, useRef } from 'react';
import { Animated, Platform, type GestureResponderEvent } from 'react-native';
import { useMotionPreference } from './motion-preference';

export function resistedOffset(distance: number) {
  'worklet';
  return 64 * distance / (128 + Math.abs(distance));
}

/** iOS provides rubber-banding. Android needs a transform outside the paged list. */
export function useCarouselEdge(index: number, count: number, zoomed: boolean) {
  const reduced = useMotionPreference();
  const x = useRef(new Animated.Value(0)).current;
  const start = useRef<{ x: number; index: number } | null>(null);
  const enabled = !reduced && !zoomed && count > 1;
  useEffect(() => {
    start.current = null;
    x.setValue(0);
    return () => x.stopAnimation();
  }, [enabled, count, x]);

  function release() {
    if (!start.current) return;
    start.current = null;
    Animated.spring(x, { toValue: 0, stiffness: 320, damping: 36, useNativeDriver: true }).start();
  }

  return {
    bounces: enabled,
    offset: x,
    handlers: Platform.OS !== 'android' || !enabled ? {} : {
      onTouchStart: ({ nativeEvent }: GestureResponderEvent) => {
        if (nativeEvent.touches.length !== 1) return release();
        start.current = { x: nativeEvent.pageX, index };
      },
      onTouchMove: ({ nativeEvent }: GestureResponderEvent) => {
        const origin = start.current;
        if (!origin || origin.index !== index) return release();
        const dx = nativeEvent.pageX - origin.x;
        const outward = index === 0 && dx > 0 || index === count - 1 && dx < 0;
        x.setValue(outward ? resistedOffset(dx) : 0);
      },
      onTouchEnd: release,
      onTouchCancel: release,
    },
  };
}

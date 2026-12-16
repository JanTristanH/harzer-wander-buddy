import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, type PressableProps, type ViewProps } from 'react-native';
import { useMotionPreference } from '@/hooks/motion-preference';

const native = Platform.OS !== 'web';
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function MotionButton({ style, disabled, onPressIn, onPressOut, ...props }:
  Omit<PressableProps, 'style'> & Pick<ViewProps, 'style'>) {
  const scale = useRef(new Animated.Value(1)).current;
  const reduced = useMotionPreference();
  useEffect(() => {
    if (disabled || reduced) scale.setValue(1);
    return () => scale.stopAnimation();
  }, [disabled, reduced, scale]);

  function animate(pressed: boolean) {
    if (disabled || reduced) return;
    Animated.timing(scale, {
      toValue: pressed ? 0.97 : 1, duration: pressed ? 100 : 150,
      easing: Easing.out(Easing.quad), useNativeDriver: native,
    }).start();
  }

  if (reduced) return <Pressable {...props} disabled={disabled} onPressIn={onPressIn} onPressOut={onPressOut}
    style={({ pressed }) => [style, pressed && !disabled && { opacity: 0.85 }]} />;

  return <AnimatedPressable {...props} disabled={disabled}
    onPressIn={event => { animate(true); onPressIn?.(event); }}
    onPressOut={event => { animate(false); onPressOut?.(event); }}
    style={[style, { transform: [{ scale }] }]} />;
}

export function useStepMotion(index: number) {
  const previous = useRef(index);
  const x = useRef(new Animated.Value(0)).current;
  const reduced = useMotionPreference();
  useLayoutEffect(() => {
    const direction = Math.sign(index - previous.current);
    previous.current = index;
    x.setValue(reduced ? 0 : direction * 28);
    if (!direction || reduced) return;
    const animation = Animated.timing(x, {
      toValue: 0, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: native,
    });
    animation.start();
    return () => animation.stop();
  }, [index, reduced, x]);
  return { transform: [{ translateX: x }] };
}

export function DialogCard({ style, ...props }: ViewProps) {
  const progress = useRef(new Animated.Value(1)).current;
  const reduced = useMotionPreference();
  useLayoutEffect(() => {
    if (reduced) return progress.setValue(1);
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: native,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reduced]);
  return <Animated.View {...props} style={[style, { opacity: progress, transform: [
    { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
  ] }]} />;
}

export function Expandable({ open, children }: React.PropsWithChildren<{ open: boolean }>) {
  const reduced = useMotionPreference();
  const [mounted, setMounted] = React.useState(open);
  const [height, setHeight] = React.useState(0);
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;
  useLayoutEffect(() => {
    if (open) setMounted(true);
    if (reduced) {
      progress.setValue(open ? 1 : 0);
      setMounted(open);
      return;
    }
    if (!height) {
      if (!open) setMounted(false);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: open ? 1 : 0, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    });
    animation.start(({ finished }) => { if (finished && !open) setMounted(false); });
    return () => animation.stop();
  }, [open, height, progress, reduced]);
  if (!mounted) return null;
  return <Animated.View aria-hidden={!open} pointerEvents={open ? 'auto' : 'none'}
    style={{ overflow: 'hidden', height: reduced ? undefined : Animated.multiply(progress, height) }}>
    <Animated.View style={{ flexShrink: 0 }} onLayout={event => setHeight(event.nativeEvent.layout.height)}>
      {children}
    </Animated.View>
  </Animated.View>;
}

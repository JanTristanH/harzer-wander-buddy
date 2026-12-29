import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, View, type PressableProps, type ViewProps } from 'react-native';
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
    // Not on the native driver: when the layout changes meanwhile, as with the keyboard of a focused
    // field, React commits its own value again. That is still 0, and the dialog would stay invisible.
    const animation = Animated.timing(progress, {
      toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: false,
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
    {/* In flow, native layout limits the content to the height of its parent. That starts at 0, so it
        would measure 0 and never open. Out of flow it keeps its natural height. */}
    <View style={reduced ? undefined : { position: 'absolute', top: 0, left: 0, right: 0 }}
      onLayout={event => setHeight(event.nativeEvent.layout.height)}>
      {children}
    </View>
  </Animated.View>;
}

/**
 * Grows or shrinks the same surface when `trigger` changes, masking its content meanwhile.
 * Other content changes resize immediately. At rest nothing is clipped, so children may overflow.
 */
export function ResizeTransition({ trigger, onHeightChange, style, children }: React.PropsWithChildren<{
  trigger: unknown; onHeightChange?: (height: number) => void; style?: ViewProps['style'];
}>) {
  const reduced = useMotionPreference();
  const height = useRef(new Animated.Value(0)).current;
  const measured = useRef(0);
  const previous = useRef(trigger);
  // Layout events can arrive before the state update renders, so they read this ref.
  const active = useRef(false);
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [resizing, setResizing] = React.useState(false);

  const settle = React.useCallback(() => {
    clearTimeout(fallback.current);
    active.current = false;
    setResizing(false);
  }, []);

  useLayoutEffect(() => {
    if (previous.current === trigger) return;
    previous.current = trigger;
    height.stopAnimation();
    if (reduced || !measured.current) return settle();
    if (!active.current) height.setValue(measured.current);
    active.current = true;
    setResizing(true);
    // An unchanged height never reports a new layout.
    clearTimeout(fallback.current);
    fallback.current = setTimeout(settle, 400);
  }, [trigger, reduced, height, settle]);
  useEffect(() => () => {
    clearTimeout(fallback.current);
    height.stopAnimation();
  }, [height]);

  function handleHeight(next: number) {
    if (next === measured.current) return;
    measured.current = next;
    onHeightChange?.(next);
    if (!active.current) return;
    clearTimeout(fallback.current);
    Animated.timing(height, {
      toValue: next, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    }).start(({ finished }) => { if (finished) settle(); });
  }

  return <Animated.View style={resizing ? { height, overflow: 'hidden' } : undefined}>
    <View style={[{ flexShrink: 0 }, style]} onLayout={event => handleHeight(event.nativeEvent.layout.height)}>
      {children}
    </View>
  </Animated.View>;
}

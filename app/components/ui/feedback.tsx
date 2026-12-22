import Feather from '@expo/vector-icons/Feather';
import { useLayoutEffect, useRef, useState, type ComponentProps, type PropsWithChildren } from 'react';
import { Animated, Easing, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { useMotionPreference } from '@/hooks/motion-preference';

const web = Platform.OS === 'web';
type Icon = { name: ComponentProps<typeof Feather>['name'] | null; color: string };

/** Crossfades between two states of the same icon. `name={null}` is the empty state, e.g. of a checkbox. */
export function IconSwap({ name, color, size, style }: Icon & { size: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useMotionPreference();
  const progress = useRef(new Animated.Value(1)).current;
  const shown = useRef<Icon>({ name, color });
  const [outgoing, setOutgoing] = useState<Icon | null>(null);

  useLayoutEffect(() => {
    const previous = shown.current;
    shown.current = { name, color };
    if (previous.name === name) return;
    if (reduced) {
      progress.setValue(1);
      setOutgoing(null);
      return;
    }
    setOutgoing(previous);
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: !web,
    }).start(({ finished }) => { if (finished) setOutgoing(null); });
  }, [name, color, progress, reduced]);
  useLayoutEffect(() => () => progress.stopAnimation(), [progress]);

  const layer = (from: number, to: number) => ({
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] }),
    transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.6 + 0.4 * from, 0.6 + 0.4 * to] }) }],
    // React Native cannot blur views on iOS, so native platforms crossfade with scale only.
    ...(web && outgoing ? {
      filter: progress.interpolate({ inputRange: [0, 1], outputRange: [`blur(${4 * (1 - from)}px)`, `blur(${4 * (1 - to)}px)`] }),
    } : null),
  });

  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      {name ? <Animated.View style={layer(0, 1)}><Feather color={color} name={name} size={size} /></Animated.View> : null}
      {outgoing?.name ? (
        <Animated.View aria-hidden style={[{ position: 'absolute' }, layer(1, 0)]}>
          <Feather color={outgoing.color} name={outgoing.name} size={size} />
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Pulses once when `value` rises: false → true for a confirmed state, or a growing count. */
export function ConfirmPulse({ value, style, children }: PropsWithChildren<{
  value: boolean | number; style?: StyleProp<ViewStyle>;
}>) {
  const reduced = useMotionPreference();
  const scale = useRef(new Animated.Value(1)).current;
  const previous = useRef(Number(value));
  useLayoutEffect(() => {
    const rises = Number(value) > previous.current;
    previous.current = Number(value);
    if (!rises || reduced) return;
    const animation = Animated.sequence([
      Animated.timing(scale, { toValue: 1.12, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: !web }),
      Animated.timing(scale, { toValue: 1, duration: 190, easing: Easing.out(Easing.cubic), useNativeDriver: !web }),
    ]);
    animation.start();
    return () => { animation.stop(); scale.setValue(1); };
  }, [value, reduced, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

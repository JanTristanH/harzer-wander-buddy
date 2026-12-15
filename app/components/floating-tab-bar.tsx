import { BottomTabBar, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useLocale } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useMotionPreference } from '@/hooks/motion-preference';

function TabHighlight({ index, count, inset }: { index: number; count: number; inset: number }) {
  const { direction } = useLocale();
  const [width, setWidth] = useState(0);
  const selected = useSharedValue(index);
  const reducedMotion = useMotionPreference();
  const slot = width / count;
  const travel = direction === 'rtl' ? -slot : slot;

  useEffect(() => {
    selected.set(reducedMotion ? index : withTiming(index, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
    }));
  }, [index, reducedMotion, selected]);

  const position = useAnimatedStyle(() => ({
    transform: [{ translateX: selected.get() * travel }],
  }));

  return (
    <View
      pointerEvents="none"
      aria-hidden
      style={[styles.track, { left: inset, right: inset }]}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {slot > 8 && (
        <Animated.View
          testID="floating-tab-highlight"
          style={[styles.highlight, { width: slot - 8 }, position]}
        />
      )}
    </View>
  );
}

export function FloatingTabBar(props: BottomTabBarProps) {
  const { descriptors, insets, state } = props;
  const key = state.routes[state.index].key;
  const active = descriptors[key];

  return (
    <BottomTabBar
      {...props}
      descriptors={{
        ...descriptors,
        [key]: {
          ...active,
          options: {
            ...active.options,
            tabBarBackground: () => (
              <TabHighlight
                index={state.index}
                count={state.routes.length}
                inset={Math.max(insets.left, insets.right)}
              />
            ),
          },
        },
      }}
    />
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', top: 6, bottom: 6 },
  highlight: {
    position: 'absolute',
    start: 4,
    top: 0,
    bottom: 0,
    borderRadius: 18,
    backgroundColor: '#e6eee4',
  },
});

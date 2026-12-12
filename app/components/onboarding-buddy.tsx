import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';

const bear = require('@/assets/images/onboarding-bear.png');

type Props = {
  icon: ComponentProps<typeof Feather>['name'];
  cue: string;
  hero?: boolean;
  demo?: boolean;
  stamps?: number;
};

export function OnboardingBuddy({ icon, cue, hero = false, demo = false, stamps = 2 }: Props) {
  const [reducedMotion, setReducedMotion] = useState(true);
  const progress = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
      const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
      const syncPreference = () => setReducedMotion(preference.matches);
      syncPreference();
      preference.addEventListener('change', syncPreference);
      return () => preference.removeEventListener('change', syncPreference);
    }

    let active = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReducedMotion(enabled);
    }).catch(() => {});
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    progress.setValue(reducedMotion ? 1 : 0);
    if (reducedMotion) return;

    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: demo ? 1800 : hero ? 2550 : 550,
      easing: hero ? Easing.linear : demo ? Easing.inOut(Easing.sin) : Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [cue, demo, hero, progress, reducedMotion]);

  const illustration = icon === 'map-pin' || icon === 'compass' ? require('@/assets/images/buddy/telescope.png')
    : icon === 'users' ? require('@/assets/images/buddy/onBenchWithLetter.png')
    : icon === 'edit-3' ? require('@/assets/images/buddy/emptyNotebook.png')
    : icon === 'award' ? require('@/assets/images/buddy/stamp-success-badge.png')
    : bear;

  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[styles.scene, hero && styles.hero, demo && styles.demo]}>
      {hero ? (
        <View style={styles.welcome}>
          <View style={styles.halo} />
          <Animated.View style={[styles.sun, { transform: [
            { translateY: progress.interpolate({ inputRange: [0, 0.45, 1], outputRange: [22, 0, 0] }) },
          ] }]} />
          <Animated.View style={[styles.heroBear, {
            transformOrigin: '50% 94%',
            transform: [
              { translateY: progress.interpolate({
                inputRange: [0, 0.1, 0.18, 0.22, 0.26, 0.34, 0.7, 0.78, 0.82, 0.86, 0.94, 1],
                outputRange: [0, 0, -11, -13, -11, 0, 0, -6, -7, -6, 0, 0],
              }) },
              { rotate: progress.interpolate({
                inputRange: [0, 0.1, 0.22, 0.36, 0.49, 0.56, 0.7, 0.82, 0.94, 1],
                outputRange: ['0deg', '-2deg', '4deg', '0deg', '-6deg', '-6deg', '0deg', '3deg', '-1deg', '0deg'],
              }) },
              { scaleY: progress.interpolate({
                inputRange: [0, 0.1, 0.18, 0.31, 0.35, 0.41, 0.53, 0.66, 0.7, 0.78, 0.91, 0.95, 1],
                outputRange: [1, 0.95, 1, 1, 0.96, 1, 0.96, 1, 0.97, 1, 1, 0.97, 1],
              }) },
            ],
          }]}>
            <Image source={bear} contentFit="contain" style={StyleSheet.absoluteFill} />
          </Animated.View>
          {trail.map(([left, top], index) => {
            const start = 0.18 + index * 0.085;
            return <Animated.View key={index} style={[styles.dot, { left, top,
              opacity: progress.interpolate({ inputRange: [start, start + 0.12], outputRange: [0, 1], extrapolate: 'clamp' }),
            }]} />;
          })}
          <Animated.View style={[styles.pin, {
            opacity: progress.interpolate({ inputRange: [0, 0.72, 0.9, 1], outputRange: [0, 0, 1, 1] }),
            transform: [{ translateY: progress.interpolate({ inputRange: [0, 0.72, 0.94, 1], outputRange: [-9, -9, 0, 0] }) }],
          }]}>
            <Feather name="map-pin" size={27} color="#315B43" />
          </Animated.View>
        </View>
      ) : demo ? (
        <View style={styles.route}>
          <View style={styles.routeLoop} />
          <View style={[styles.landmark, styles.start]}><Feather name="flag" size={14} color="#315B43" /></View>
          <Animated.View style={[styles.landmark, styles.stampOne, {
            transform: [{ scale: progress.interpolate({ inputRange: [0, 0.32, 0.42, 1], outputRange: [0.8, 0.8, 1.35, 1] }) }],
          }]}><Feather name="award" size={14} color="#315B43" /></Animated.View>
          {stamps > 1 ? <Animated.View style={[styles.landmark, styles.stampTwo, {
            transform: [{ scale: progress.interpolate({ inputRange: [0, 0.64, 0.74, 1], outputRange: [0.8, 0.8, 1.35, 1] }) }],
          }]}><Feather name="award" size={14} color="#315B43" /></Animated.View> : null}
          <Text style={styles.startLabel}>Start & Rückweg</Text>
          <Text style={styles.stampLabel}>{stamps === 1 ? '1 Stempelstelle' : '2 Stempelstellen'}</Text>
          <Animated.View style={[styles.routeBuddy, { transform: [
            { translateX: progress.interpolate({ inputRange: [0, 0.32, 0.64, 1], outputRange: [0, 87, 172, 0] }) },
            { translateY: progress.interpolate({ inputRange: [0, 0.32, 0.64, 1], outputRange: [0, -26, 19, 0] }) },
          ] }]}>
            <Image source={bear} contentFit="contain" style={styles.routeBear} />
          </Animated.View>
        </View>
      ) : (
        <>
          <View style={styles.backdrop} />
          <Animated.View style={{
            opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] }),
            transform: [
              { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [7, 0] }) },
              { scale: progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.86, 1.05, 1] }) },
            ],
          }}>
            <Image source={illustration} contentFit="contain" style={styles.bear} />
            <Animated.View style={[styles.badge, {
              transform: [{ scale: progress.interpolate({ inputRange: [0, 0.4, 0.8, 1], outputRange: [0, 0, 1.15, 1] }) }],
            }]}>
              <Feather name={icon} size={15} color="#294D3B" />
            </Animated.View>
          </Animated.View>
        </>
      )}
    </View>
  );
}

const trail = [[187, 131], [199, 135], [212, 134], [223, 127], [228, 115], [226, 102], [220, 91]];

const styles = StyleSheet.create({
  scene: { height: 83, alignItems: 'center', justifyContent: 'center' },
  hero: { height: 190 },
  demo: { height: 140, backgroundColor: '#E8EFDF', borderRadius: 24 },
  route: { width: 248, height: 140 },
  routeLoop: {
    position: 'absolute', top: 26, left: 22, width: 202, height: 72, borderRadius: 55,
    borderWidth: 2, borderStyle: 'dashed', borderColor: '#6A8A65',
  },
  landmark: {
    position: 'absolute', width: 26, height: 26, borderRadius: 13,
    backgroundColor: '#FFFEF9', borderWidth: 1, borderColor: '#B9C9AC',
    alignItems: 'center', justifyContent: 'center',
  },
  start: { left: 12, top: 60 },
  stampOne: { left: 100, top: 14 },
  stampTwo: { left: 210, top: 62 },
  startLabel: { position: 'absolute', left: 7, bottom: 12, color: '#315B43', fontSize: 11 },
  stampLabel: { position: 'absolute', right: 7, bottom: 12, color: '#315B43', fontSize: 11 },
  routeBuddy: { position: 'absolute', left: 13, top: 33 },
  routeBear: { width: 47, height: 48 },
  backdrop: {
    position: 'absolute', width: 82, height: 72, borderRadius: 40, backgroundColor: '#DEE7D4',
  },
  bear: { width: 78, height: 77 },
  welcome: { width: 260, height: 190 },
  halo: { position: 'absolute', left: 39, top: 10, width: 174, height: 174, borderRadius: 87, backgroundColor: '#DEE9D4' },
  sun: { position: 'absolute', left: 35, top: 32, width: 46, height: 46, borderRadius: 23, backgroundColor: '#F6C772' },
  heroBear: { position: 'absolute', left: 31, top: 8, width: 183, height: 183 },
  dot: { position: 'absolute', width: 5, height: 5, borderRadius: 3, backgroundColor: '#547957' },
  pin: { position: 'absolute', left: 203, top: 57 },
  badge: {
    position: 'absolute', right: -9, bottom: 1, height: 30, width: 30, borderRadius: 15,
    backgroundColor: '#F3D9B6', borderColor: '#F7F5EF', borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
});

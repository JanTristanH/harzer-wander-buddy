import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { launchHandoff } from '@/components/launch-handoff';

const bear = require('@/assets/images/buddy/portrait.png');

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
    if (hero || reducedMotion) return;

    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: demo ? 1800 : 550,
      easing: demo ? Easing.inOut(Easing.sin) : Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [cue, demo, hero, progress, reducedMotion]);

  const heroRef = useRef<ViewInstance>(null);
  const heroHidden = useSyncExternalStore(launchHandoff.subscribe, launchHandoff.isHeroHidden, () => false);
  useEffect(() => {
    if (hero) return () => launchHandoff.heroGone();
  }, [hero]);

  const illustration = icon === 'map-pin' || icon === 'compass' ? require('@/assets/images/buddy/telescope.png')
    : icon === 'coffee' ? require('@/assets/images/buddy/coffee.png')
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
        <View ref={heroRef} onLayout={() => launchHandoff.heroLaidOut(heroRef.current)} style={styles.welcome}>
          {heroHidden ? null : (
            <Image
              source={reducedMotion
                ? require('@/assets/images/buddy/welcome.png')
                : require('@/assets/images/buddy/welcome-animation.webp')}
              contentFit="contain"
              onDisplay={launchHandoff.heroDisplayed}
              style={styles.welcome}
            />
          )}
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
            { translateY: progress.interpolate({ inputRange: [0, 0.32, 0.64, 1], outputRange: [0, -18, 19, 0] }) },
          ] }]}>
            <Image source={bear} contentFit="contain" style={styles.routeBear} />
          </Animated.View>
        </View>
      ) : (
        <>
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
  routeBuddy: { position: 'absolute', left: 8, top: 21 },
  routeBear: { width: 36, height: 36 },
  bear: { width: 102, height: 77 },
  welcome: { width: 260, height: 190 },
  badge: {
    position: 'absolute', right: -9, bottom: 1, height: 30, width: 30, borderRadius: 15,
    backgroundColor: '#F3D9B6', borderColor: '#F7F5EF', borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
});

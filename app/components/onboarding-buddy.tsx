import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import { Asset } from 'expo-asset';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Text, View, type ViewInstance } from 'react-native';

import { buddyIllustrations } from '@/components/buddy-illustration';
import { launchHandoff } from '@/components/launch-handoff';

const bear = require('@/assets/images/buddy/portrait.png');

const STAMP_ONE = { x: 113, y: 27 };
const STAMP_TWO = { x: 223, y: 75 };

// Buddy's way along the dashed loop below: clockwise from just above the flag, past both
// stamps and back along the lower line. `at` is the share of the way up to each point.
const LOOP = (() => {
  const radius = 35;
  const arc = (x: number, from: number, to: number) =>
    Array.from({ length: (to - from) / 15 + 1 }, (_, i) => {
      const angle = ((from + i * 15) * Math.PI) / 180;
      return { x: x + radius * Math.sin(angle), y: 62 - radius * Math.cos(angle) };
    });
  const points = [...arc(58, -45, 0), STAMP_ONE, ...arc(188, 0, 180), ...arc(58, 180, 315)];
  const way = [0];
  for (let i = 1; i < points.length; i++) {
    way.push(way[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return points.map((point, i) => ({ ...point, at: way[i] / way[way.length - 1] }));
})();

const loopX = { inputRange: LOOP.map(({ at }) => at), outputRange: LOOP.map(({ x }) => x) };
const loopY = { inputRange: loopX.inputRange, outputRange: LOOP.map(({ y }) => y) };

// A stamp pops when Buddy passes it.
function stampPop({ x, y }: { x: number; y: number }) {
  const distance = (point: { x: number; y: number }) => Math.hypot(point.x - x, point.y - y);
  const { at } = LOOP.reduce((best, point) => (distance(point) < distance(best) ? point : best));
  return { inputRange: [0, at, at + 0.1, 1], outputRange: [0.8, 0.8, 1.35, 1] };
}

type Props = {
  icon: ComponentProps<typeof Feather>['name'];
  cue: string;
  hero?: boolean;
  demo?: boolean;
  stamps?: number;
};

export function OnboardingBuddy({ icon, cue, hero = false, demo = false, stamps = 2 }: Props) {
  const colors = useTheme();
  const styles = useStyles();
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
      duration: demo ? 2600 : 550,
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

  // On the web the animations are downloads; without this the previous step's bear stays until they arrive.
  useEffect(() => {
    if (Platform.OS !== 'web' || hero || demo || reducedMotion) return;
    const { telescope, onBenchWithLetter } = buddyIllustrations;
    void Image.prefetch([telescope, onBenchWithLetter]
      .map(({ animation }) => Asset.fromModule(animation).uri)).catch(() => {});
  }, [demo, hero, reducedMotion]);

  const animated = icon === 'map-pin' || icon === 'compass' ? buddyIllustrations.telescope
    : icon === 'users' ? buddyIllustrations.onBenchWithLetter
    : icon === 'edit-3' ? buddyIllustrations.emptyNotebook
    : null;
  const still = animated ? animated.poster
    : icon === 'coffee' ? require('@/assets/images/buddy/coffee.png')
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
          <View style={[styles.landmark, styles.start]}><Feather name="flag" size={14} color={colors.ink('#315b43')} /></View>
          <Animated.View style={[styles.landmark, styles.stampOne, {
            transform: [{ scale: progress.interpolate(stampPop(STAMP_ONE)) }],
          }]}><Feather name="award" size={14} color={colors.ink('#315b43')} /></Animated.View>
          {stamps > 1 ? <Animated.View style={[styles.landmark, styles.stampTwo, {
            transform: [{ scale: progress.interpolate(stampPop(STAMP_TWO)) }],
          }]}><Feather name="award" size={14} color={colors.ink('#315b43')} /></Animated.View> : null}
          <Animated.View style={[styles.routeBuddy, { transform: [
            { translateX: progress.interpolate(loopX) },
            { translateY: progress.interpolate(loopY) },
          ] }]}>
            <Image source={bear} contentFit="contain" style={styles.routeBear} />
          </Animated.View>
          <View style={styles.captions}>
            <Text style={styles.caption}>Start & Rückweg</Text>
            <Text style={[styles.caption, styles.stampCaption]}>{stamps === 1 ? '1 Stempelstelle' : '2 Stempelstellen'}</Text>
          </View>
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
            <Image
              source={animated && !reducedMotion ? animated.animation : still}
              placeholder={still}
              placeholderContentFit="contain"
              contentFit="contain"
              style={styles.bear}
            />
            <Animated.View style={[styles.badge, {
              transform: [{ scale: progress.interpolate({ inputRange: [0, 0.4, 0.8, 1], outputRange: [0, 0, 1.15, 1] }) }],
            }]}>
              <Feather name={icon} size={15} color={colors.ink('#294d3b')} />
            </Animated.View>
          </Animated.View>
        </>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  scene: { height: 83, alignItems: 'center', justifyContent: 'center' },
  hero: { height: 190 },
  demo: { height: 'auto', backgroundColor: colors.fill('#e8efdf'), borderRadius: 24 },
  route: { width: 248, minHeight: 140, paddingTop: 108, paddingBottom: 12, justifyContent: 'flex-end' },
  routeLoop: {
    position: 'absolute', top: 26, left: 22, width: 202, height: 72, borderRadius: 55,
    borderWidth: 2, borderStyle: 'dashed', borderColor: colors.line('#6a8a65'),
  },
  landmark: {
    position: 'absolute', width: 26, height: 26, borderRadius: 13,
    backgroundColor: colors.fill('#fffef9'), borderWidth: 1, borderColor: colors.line('#b9c9ac'),
    alignItems: 'center', justifyContent: 'center',
  },
  start: { left: 12, top: 60 },
  stampOne: { left: 100, top: 14 },
  stampTwo: { left: 210, top: 62 },
  // Large text wraps to a second line below the drawing instead of overlapping.
  captions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, paddingHorizontal: 7 },
  caption: { color: colors.ink('#315b43'), fontSize: 11 },
  stampCaption: { marginLeft: 'auto' },
  // Centred on the point of the loop that the translation gives.
  routeBuddy: { position: 'absolute', left: -18, top: -18 },
  routeBear: { width: 36, height: 36 },
  bear: { width: 102, height: 77 },
  welcome: { width: 260, height: 190 },
  badge: {
    position: 'absolute', right: -9, bottom: 1, height: 30, width: 30, borderRadius: 15,
    backgroundColor: colors.fill('#f3d9b6'), borderColor: colors.line('#f7f5ef'), borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
}));

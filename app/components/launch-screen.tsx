import { Asset } from 'expo-asset';
import { Image } from 'expo-image';
import { useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, Text, useWindowDimensions, View, type ViewInstance, type ViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { launchHandoff } from '@/components/launch-handoff';
import { PageButton } from '@/components/page-shell';
import { BuddyColors, Fonts, LaunchBackground } from '@/constants/theme';
import { useMotionPreference } from '@/hooks/motion-preference';

const transition = require('@/assets/images/buddy/launch-transition.webp');
const native = Platform.OS !== 'web';
const FADE_MS = 240;
const MOVE_MS = 600;
const LEAVE_MS = 140;
/** The safe area moves the next screen down shortly after its first layout. */
const SETTLE_MS = 50;
/** Android reports a picture as displayed before it is drawn; the previous one stays below meanwhile. */
const SWAP_MS = 60;
/** Buddy never keeps the welcome picture waiting longer than this. */
const HANDOFF_TIMEOUT_MS = 1600;

// The transition turns this picture into the first frame of the welcome picture. Its size,
// length and the place of the launch picture inside come from scripts/generate-buddy-transition.mjs.
const PICTURE = 200;
const TRANSITION = { width: 960, height: 720, ms: 700, launch: { size: 703, left: 79, top: 35 } };
/** The welcome picture is 190 pt high, see onboarding-buddy.tsx. */
const HERO_UNIT = 190 / TRANSITION.height;
const HERO_SCALE = TRANSITION.launch.size * HERO_UNIT / PICTURE;
const HERO_OFFSET = {
  x: (TRANSITION.launch.left + (TRANSITION.launch.size - TRANSITION.width) / 2) * HERO_UNIT,
  y: (TRANSITION.launch.top + (TRANSITION.launch.size - TRANSITION.height) / 2) * HERO_UNIT,
};
const PICTURE_UNIT = PICTURE / TRANSITION.launch.size;
const MIN_GREETING_HEIGHT = 560;

// Keep the native splash until its identical JS copy is on screen (or another route is),
// so decoding the picture cannot flash. The timeout guarantees that it always goes away.
if (native) {
  SplashScreen.setOptions({ fade: true, duration: 200 });
  void SplashScreen.preventAutoHideAsync().catch(() => {});
  setTimeout(SplashScreen.hide, 1500);
}

function FadeIn({ style, children }: Pick<ViewProps, 'style' | 'children'>) {
  const reduced = useMotionPreference();
  const opacity = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: 1, duration: reduced ? 0 : FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: native,
    });
    animation.start();
    return () => animation.stop();
  }, [opacity, reduced]);
  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}

/** Only shown when restoring the session takes noticeably long. */
function DelayedSpinner() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 1000);
    return () => clearTimeout(timer);
  }, []);
  return visible
    ? <ActivityIndicator accessibilityLabel="Startet und stellt deine Sitzung wieder her" color={BuddyColors.primary} style={styles.spinner} />
    : null;
}

/**
 * Continues the native splash above the navigator. It stays mounted while the start
 * route hands over to the onboarding, so the picture never moves or reloads. First-time
 * guests (`/onboarding?intro=1`) leave it with "Los geht’s"; everyone else skips past it.
 */
export function LaunchScreenHost() {
  const router = useRouter();
  const rootSegment = (useSegments() as string[])[0];
  const { intro } = useGlobalSearchParams<{ intro?: string }>();
  const reduced = useMotionPreference();
  const { height } = useWindowDimensions();
  const opacity = useRef(new Animated.Value(1)).current;
  const [leaving, setLeaving] = useState(false);
  const loading = !rootSegment;
  const welcoming = rootSegment === 'onboarding' && intro === '1';

  const covering = loading || welcoming;
  useEffect(() => {
    if (!covering) SplashScreen.hide();
  }, [covering]);

  // On the web both animations are downloads; without this Buddy would arrive before them.
  useEffect(() => {
    if (native || !welcoming || reduced) return;
    void Image.prefetch([transition, require('@/assets/images/buddy/welcome-animation.webp')]
      .map((source) => Asset.fromModule(source).uri)).catch(() => {});
  }, [reduced, welcoming]);

  const pictureRef = useRef<ViewInstance>(null);
  const travel = useRef(new Animated.Value(0)).current;
  const pictureOpacity = useRef(new Animated.Value(1)).current;
  const [transforming, setTransforming] = useState(false);
  const transitionStarted = useRef<(() => void) | null>(null);
  const target = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;

  // Before paint, so neither picture can report before the listeners below exist.
  useLayoutEffect(() => {
    if (!leaving) {
      // Reset only once the faded picture is gone, or it would flash back.
      opacity.setValue(1);
      travel.setValue(0);
      pictureOpacity.setValue(1);
      setTransforming(false);
      return;
    }
    const animations: Animated.CompositeAnimation[] = [];
    const run = (animation: Animated.CompositeAnimation, done?: () => void) => {
      animations.push(animation);
      animation.start(({ finished }) => { if (finished) done?.(); });
    };
    const fade = (value: Animated.Value, toValue: number, duration: number) => Animated.timing(value, {
      toValue, duration, easing: Easing.out(Easing.quad), useNativeDriver: native,
    });
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (action: () => void, ms: number) => { timers.push(setTimeout(action, ms)); };
    let active = true;
    let measuring = false;
    let arrived = false;
    let transformed = false;
    const revealWhenReady = () => { if (arrived && transformed) launchHandoff.reveal(); };
    transitionStarted.current = () => {
      later(() => setTransforming(true), SWAP_MS);
      later(() => { transformed = true; revealWhenReady(); }, TRANSITION.ms);
    };
    launchHandoff.listen({
      onHero: (hero) => {
        if (measuring) return;
        measuring = true;
        later(() => active && hero.measureInWindow((heroX, heroY, heroWidth, heroHeight) => {
          pictureRef.current?.measureInWindow((x, y, width, height) => {
            if (!active || !heroWidth || !width) return;
            target.setValue({
              x: heroX + heroWidth / 2 - x - width / 2 + HERO_OFFSET.x,
              y: heroY + heroHeight / 2 - y - height / 2 + HERO_OFFSET.y,
            });
            run(Animated.timing(travel, {
              toValue: 1, duration: MOVE_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: native,
            }), () => { arrived = true; revealWhenReady(); });
          });
        }), SETTLE_MS);
      },
      // The welcome picture now covers the same spot with the same frame.
      onDisplay: () => later(() => setLeaving(false), SWAP_MS),
      onGone: () => {
        active = false;
        run(fade(pictureOpacity, 0, LEAVE_MS), () => setLeaving(false));
      },
    });
    run(fade(opacity, 0, FADE_MS));
    later(launchHandoff.reveal, HANDOFF_TIMEOUT_MS);
    later(() => setLeaving(false), HANDOFF_TIMEOUT_MS + 400);
    return () => {
      active = false;
      transitionStarted.current = null;
      timers.forEach(clearTimeout);
      animations.forEach((animation) => animation.stop());
      launchHandoff.end();
    };
  }, [leaving, opacity, pictureOpacity, target, travel]);

  if (!covering && !leaving) return null;
  // On short screens the greeting would run into the button; the picture must not move for it.
  const showGreeting = (welcoming || leaving) && height >= MIN_GREETING_HEIGHT;

  // On the web "box-none" would make the children touchable again despite the "none" around them.
  const touches = leaving ? 'none' : 'box-none';

  return (
    <View accessibilityViewIsModal={!leaving} pointerEvents={leaving ? 'none' : 'auto'} aria-hidden={leaving} style={styles.screen}>
      <Animated.View style={[styles.background, { opacity }]} />
      <Animated.View ref={pictureRef} style={{ opacity: pictureOpacity, transform: [
        { translateX: Animated.multiply(travel, target.x) },
        { translateY: Animated.multiply(travel, target.y) },
        { scale: travel.interpolate({ inputRange: [0, 1], outputRange: [1, HERO_SCALE] }) },
      ] }}>
        {/* expo-image on purpose: iOS recycles React Native image views, so a late load of this
            picture could end up in the paper grain of the next screen. */}
        <Image
          // The greeting names the app itself.
          accessibilityLabel={showGreeting ? '' : 'Harzer Wander Buddy'}
          accessible={!showGreeting}
          contentFit="contain"
          onDisplay={SplashScreen.hide}
          onError={SplashScreen.hide}
          priority="high"
          source={require('@/assets/images/splash-icon.png')}
          style={[styles.image, transforming && styles.replaced]}
        />
        {leaving ? (
          <Image
            accessible={false}
            contentFit="contain"
            onDisplay={() => transitionStarted.current?.()}
            source={transition}
            style={styles.transition}
          />
        ) : null}
      </Animated.View>
      <Animated.View pointerEvents={touches} style={[styles.content, { opacity }]}>
        {loading ? <DelayedSpinner /> : null}
        {showGreeting ? (
          <FadeIn style={styles.greeting}>
            <Text maxFontSizeMultiplier={1.3} style={styles.greetingLead}>Willkommen beim</Text>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.greetingName}>Harzer Wander Buddy</Text>
          </FadeIn>
        ) : null}
        {welcoming || leaving ? (
          <SafeAreaView edges={['right', 'bottom', 'left']} pointerEvents={touches} style={styles.dock}>
            <FadeIn style={styles.action}>
              <PageButton label="Los geht’s" onPress={() => {
                if (leaving) return;
                if (!reduced) {
                  launchHandoff.start();
                  setLeaving(true);
                }
                router.setParams({ intro: undefined });
              }} />
            </FadeIn>
          </SafeAreaView>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  background: { ...StyleSheet.absoluteFill, backgroundColor: LaunchBackground },
  content: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  // Same size and position as the expo-splash-screen plugin in app.json.
  image: { width: PICTURE, height: PICTURE },
  replaced: { opacity: 0 },
  // Shows the launch picture inside its first frame exactly where it already is.
  transition: {
    position: 'absolute',
    left: -TRANSITION.launch.left * PICTURE_UNIT,
    top: -TRANSITION.launch.top * PICTURE_UNIT,
    width: TRANSITION.width * PICTURE_UNIT,
    height: TRANSITION.height * PICTURE_UNIT,
  },
  spinner: { position: 'absolute', top: '50%', marginTop: 132 },
  greeting: { position: 'absolute', top: '50%', left: 28, right: 28, marginTop: 120, alignItems: 'center', gap: 2 },
  greetingLead: { color: BuddyColors.body, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  greetingName: { color: BuddyColors.titleText, fontFamily: Fonts.serif, fontSize: 28, lineHeight: 34, textAlign: 'center' },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  action: { width: '100%', maxWidth: 560, paddingHorizontal: 28, paddingBottom: 16 },
});

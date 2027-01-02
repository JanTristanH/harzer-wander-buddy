import { Asset } from 'expo-asset';
import { Image } from 'expo-image';
import { useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, Text, useWindowDimensions, View, type ViewInstance, type ViewProps } from 'react-native';
import { SafeAreaView } from '@/components/safe-area';

import { launchHandoff } from '@/components/launch-handoff';
import { PageButton } from '@/components/page-shell';
import { SlowLoadingText } from '@/components/slow-loading-text';
import { BuddyColors, Fonts, LaunchBackground, Themes } from '@/constants/theme';
import { useMotionPreference } from '@/hooks/motion-preference';
import { useAuth } from '@/lib/auth';
import { endColdStart, isColdStart } from '@/lib/cold-start';
import { loadLaunchAnimationPreference, useSkipsLaunchAnimation } from '@/lib/launch-animation-preference';
import { ThemeContext } from '@/hooks/use-theme';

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
const CLOSE_MS = 800;
/** The native splash may only leave once its copy is drawn; a start never waits longer for it. */
const PICTURE_TIMEOUT_MS = 400;
/** Building the first screen can block the UI thread; the circle would jump over the lost time. */
const CALM_MS = 48;
const CALM_TIMEOUT_MS = 600;
/** Without the animation the picture only stays until the first screen is drawn. */
const SKIP_TIMEOUT_MS = 200;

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
/** From this size on, the closing circle takes Buddy along instead of cutting into the picture. */
const BUDDY_CIRCLE = 250;

// Keep the native splash until its identical JS copy is on screen (or another route is),
// so decoding the picture cannot flash. The timeout guarantees that it always goes away.
if (native) {
  SplashScreen.setOptions({ fade: false, duration: 0 });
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
function StartProgress() {
  const { retryStart } = useAuth();
  const skipsAnimation = useSkipsLaunchAnimation();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 1000);
    return () => clearTimeout(timer);
  }, []);
  if (retryStart) {
    return (
      <SafeAreaView edges={['right', 'bottom', 'left']} style={styles.dock}>
        <View style={styles.action}>
          <Text accessibilityRole="alert" maxFontSizeMultiplier={1.3} style={styles.retryText}>
            Dein Konto konnte bei der schwachen Verbindung noch nicht geladen werden. Du bleibst angemeldet.
          </Text>
          <PageButton label="Erneut versuchen" onPress={retryStart} />
        </View>
      </SafeAreaView>
    );
  }
  return (
    <>
      {visible && skipsAnimation
        ? <Text accessibilityLabel="Startet und stellt deine Sitzung wieder her" maxFontSizeMultiplier={1.3} style={[styles.slow, styles.calm]}>Wird geladen …</Text>
        : visible ? <ActivityIndicator accessibilityLabel="Startet und stellt deine Sitzung wieder her" color={BuddyColors.primary} style={styles.spinner} />
        : null}
      <SlowLoadingText maxFontSizeMultiplier={1.3} slow="Deine Verbindung ist gerade schwach. Dein Konto wird noch geladen …" style={styles.slow} />
    </>
  );
}

/**
 * Continues the native splash above the navigator. It stays mounted while the start
 * route hands over to the onboarding, so the picture never moves or reloads. First-time
 * guests (`/onboarding?intro=1`) leave it with "Los geht’s"; for everyone else the picture
 * closes to a circle around Buddy, with the opened screen already usable below, or just
 * disappears when the animation is switched off in the settings.
 */
function LaunchScreen() {
  const router = useRouter();
  const rootSegment = (useSegments() as string[])[0];
  const { intro } = useGlobalSearchParams<{ intro?: string }>();
  const reduced = useMotionPreference();
  const { width, height } = useWindowDimensions();
  const opacity = useRef(new Animated.Value(1)).current;
  const [leaving, setLeaving] = useState(false);
  const loading = !rootSegment;
  const welcoming = rootSegment === 'onboarding' && intro === '1';

  const covering = loading || welcoming;
  // Only a cold start closes the circle, not a later visit to the start route or a new Android activity.
  // A web page opened directly already shows its static content; covering it again would flicker.
  const [launched, setLaunched] = useState(() => !isColdStart() || (!native && !loading));
  const closing = !covering && !leaving && !launched;
  useEffect(() => {
    if (!covering && !closing) SplashScreen.hide();
  }, [closing, covering]);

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

  const circle = useRef(new Animated.Value(1)).current;
  // The static web page is rendered without a window; the circle still has to hold Buddy there.
  const diameter = Math.ceil(Math.max(Math.hypot(width, height), BUDDY_CIRCLE * 2));
  const buddyShare = BUDDY_CIRCLE / diameter;
  // Dissolves while shrinking, so no speck is left in the middle.
  const dissolve = circle.interpolate({ inputRange: [buddyShare * 0.2, buddyShare], outputRange: [0, 1], extrapolate: 'clamp' });
  const [pictureShown, setPictureShown] = useState(!native);
  // Read while the session is restored, so the choice is normally known before the picture has to go.
  const skips = useSkipsLaunchAnimation();
  const [choiceKnown, setChoiceKnown] = useState(false);
  useEffect(() => {
    void loadLaunchAnimationPreference().then(setChoiceKnown);
  }, []);
  const showPicture = () => {
    SplashScreen.hide();
    setPictureShown(true);
  };

  const close = useEffectEvent(() => {
    const timing = (value: Animated.Value, duration: number, easing: (value: number) => number) =>
      Animated.timing(value, { toValue: 0, duration, easing, useNativeDriver: native });
    const animation = reduced
      ? Animated.parallel([opacity, pictureOpacity].map((value) => timing(value, FADE_MS, Easing.out(Easing.quad))))
      : timing(circle, CLOSE_MS, Easing.bezier(0.35, 0, 0.5, 1));
    animation.start(({ finished }) => { if (finished) setLaunched(true); });
    return animation;
  });
  useEffect(() => {
    // The first start has its own way out of the picture.
    if (welcoming) setLaunched(true);
  }, [welcoming]);
  useEffect(() => {
    if (!launched) return;
    endColdStart();
    // Now unmounted; a later visit to the start route has to be covered again.
    [opacity, pictureOpacity, circle].forEach((value) => value.setValue(1));
  }, [circle, launched, opacity, pictureOpacity]);
  useEffect(() => {
    if (!closing) return;
    const open = () => { SplashScreen.hide(); setLaunched(true); };
    if (!choiceKnown) {
      // Rather no animation than one that was switched off.
      const timer = setTimeout(open, PICTURE_TIMEOUT_MS);
      return () => clearTimeout(timer);
    }
    if (skips) {
      // Ends once the UI thread has drawn the first screen, so nothing unfinished flashes up.
      const drawn = Animated.timing(new Animated.Value(0), { toValue: 1, duration: CALM_MS, useNativeDriver: native });
      drawn.start(({ finished }) => { if (finished) open(); });
      const timer = setTimeout(open, SKIP_TIMEOUT_MS);
      return () => {
        clearTimeout(timer);
        drawn.stop();
      };
    }
    if (!pictureShown) {
      const timer = setTimeout(() => { SplashScreen.hide(); setPictureShown(true); }, PICTURE_TIMEOUT_MS);
      return () => clearTimeout(timer);
    }
    let animation: Animated.CompositeAnimation;
    const deadline = Date.now() + CALM_TIMEOUT_MS;
    // This invisible animation runs on the UI thread as well and only ends on time when that is free.
    const closeWhenCalm = () => {
      const started = Date.now();
      animation = Animated.timing(new Animated.Value(0), { toValue: 1, duration: CALM_MS, useNativeDriver: native });
      animation.start(({ finished }) => {
        if (!finished) return;
        const now = Date.now();
        if (now - started > CALM_MS * 2 && now < deadline) closeWhenCalm();
        else animation = close();
      });
    };
    closeWhenCalm();
    // A lost callback must not leave the picture on screen.
    const timer = setTimeout(() => setLaunched(true), CALM_TIMEOUT_MS + CLOSE_MS + 400);
    return () => {
      clearTimeout(timer);
      animation.stop();
    };
  }, [choiceKnown, closing, pictureShown, skips]);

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

  if (!covering && !leaving && !closing) return null;
  // On short screens the greeting would run into the button; the picture must not move for it.
  const showGreeting = (welcoming || leaving) && height >= MIN_GREETING_HEIGHT;

  // On the web "box-none" would make the children touchable again despite the "none" around them.
  const passive = leaving || closing;
  const touches = passive ? 'none' : 'box-none';

  return (
    // Not collapsable: these props change right after mounting, which can blank Android (React Native #60018).
    <View
      accessibilityViewIsModal={!passive}
      aria-hidden={passive}
      collapsable={false}
      pointerEvents={passive ? 'none' : 'auto'}
      style={[styles.screen, closing && styles.clipped]}
      testID="launch-screen"
    >
      {/* iOS takes this from the screen below, see app/_layout.tsx. */}
      {covering ? <StatusBar style="dark" /> : null}
      {closing ? (
        <Animated.View key="circle" style={[styles.circle, {
          width: diameter, height: diameter, marginLeft: -diameter / 2, marginTop: -diameter / 2, borderRadius: diameter / 2,
          opacity: Animated.multiply(opacity, dissolve), transform: [{ scale: circle }],
        }]} />
      ) : <Animated.View key="background" style={[styles.background, { opacity }]} />}
      <Animated.View ref={pictureRef} style={{ opacity: Animated.multiply(pictureOpacity, dissolve), transform: [
        { translateX: Animated.multiply(travel, target.x) },
        { translateY: Animated.multiply(travel, target.y) },
        { scale: travel.interpolate({ inputRange: [0, 1], outputRange: [1, HERO_SCALE] }) },
        { scale: circle.interpolate({ inputRange: [0, buddyShare], outputRange: [0, 1], extrapolate: 'clamp' }) },
      ] }}>
        {/* expo-image on purpose: iOS recycles React Native image views, so a late load of this
            picture could end up in the paper grain of the next screen. */}
        <Image
          // The greeting names the app itself.
          accessibilityLabel={showGreeting ? '' : 'Harzer Wander Buddy'}
          accessible={!showGreeting}
          contentFit="contain"
          onDisplay={showPicture}
          onError={showPicture}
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
        {loading ? <StartProgress /> : null}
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

/** Always light, like the native splash it continues. */
export function LaunchScreenHost() {
  return <ThemeContext.Provider value={Themes.light}><LaunchScreen /></ThemeContext.Provider>;
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clipped: { overflow: 'hidden' },
  circle: { position: 'absolute', left: '50%', top: '50%', backgroundColor: LaunchBackground },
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
  slow: { position: 'absolute', top: '50%', left: 28, right: 28, marginTop: 176, color: BuddyColors.body, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  calm: { marginTop: 132 },
  retryText: { marginBottom: 16, color: BuddyColors.body, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  greeting: { position: 'absolute', top: '50%', left: 28, right: 28, marginTop: 120, alignItems: 'center', gap: 2 },
  greetingLead: { color: BuddyColors.body, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  greetingName: { color: BuddyColors.titleText, fontFamily: Fonts.serif, fontSize: 28, lineHeight: 34, textAlign: 'center' },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  action: { width: '100%', maxWidth: 560, paddingHorizontal: 28, paddingBottom: 16 },
});

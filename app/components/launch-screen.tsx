import { Image } from 'expo-image';
import { useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, Text, useWindowDimensions, type ViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PageButton } from '@/components/page-shell';
import { BuddyColors, Fonts, LaunchBackground } from '@/constants/theme';
import { useMotionPreference } from '@/hooks/motion-preference';

const native = Platform.OS !== 'web';
const FADE_MS = 240;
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

  useEffect(() => {
    if (!leaving) {
      // Reset only once the faded picture is gone, or it would flash back.
      opacity.setValue(1);
      return;
    }
    const animation = Animated.timing(opacity, {
      toValue: 0, duration: FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: native,
    });
    animation.start(() => setLeaving(false));
    return () => animation.stop();
  }, [leaving, opacity]);

  if (!covering && !leaving) return null;
  // On short screens the greeting would run into the button; the picture must not move for it.
  const showGreeting = (welcoming || leaving) && height >= MIN_GREETING_HEIGHT;

  return (
    <Animated.View accessibilityViewIsModal={!leaving} pointerEvents={leaving ? 'none' : 'auto'} aria-hidden={leaving} style={[styles.screen, { opacity }]}>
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
        style={styles.image}
      />
      {loading ? <DelayedSpinner /> : null}
      {showGreeting ? (
        <FadeIn style={styles.greeting}>
          <Text maxFontSizeMultiplier={1.3} style={styles.greetingLead}>Willkommen beim</Text>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.greetingName}>Harzer Wander Buddy</Text>
        </FadeIn>
      ) : null}
      {welcoming || leaving ? (
        <SafeAreaView edges={['right', 'bottom', 'left']} pointerEvents="box-none" style={styles.dock}>
          <FadeIn style={styles.action}>
            <PageButton label="Los geht’s" onPress={() => {
              if (!reduced) setLeaving(true);
              router.setParams({ intro: undefined });
            }} />
          </FadeIn>
        </SafeAreaView>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: LaunchBackground,
  },
  // Same size and position as the expo-splash-screen plugin in app.json.
  image: { width: 200, height: 200 },
  spinner: { position: 'absolute', top: '50%', marginTop: 132 },
  greeting: { position: 'absolute', top: '50%', left: 28, right: 28, marginTop: 120, alignItems: 'center', gap: 2 },
  greetingLead: { color: BuddyColors.body, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  greetingName: { color: BuddyColors.titleText, fontFamily: Fonts.serif, fontSize: 28, lineHeight: 34, textAlign: 'center' },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  action: { width: '100%', maxWidth: 560, paddingHorizontal: 28, paddingBottom: 16 },
});

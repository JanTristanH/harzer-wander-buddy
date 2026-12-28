import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router/react-navigation';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Dimensions, Platform, Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';

import { Radii } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

export const HERO_AUTO_ADVANCE_MS = 8000;
// Longest time an animated move may take before positions count as a swipe again.
const OWN_MOVE_MS = 1000;
// Room around the slides, so the scroll view does not cut off their shadows.
const SHADOW_SPACE = 20;
// Browsers report no end of a scroll; moving the cards earlier would interrupt a swipe.
const WEB_REST_MS = 100;
// Height of the next card that shows above the current one.
const STACK_EDGE = 8;
const STACK_FADE_MS = 200;
/** Bottom padding of a card that leaves room for the dots inside it. */
export const HERO_DOTS_SPACE = 34;

/** `tone` is the background of the card: green or white. */
export type HeroSlide = { key: string; label: string; tone: 'dark' | 'light'; content: React.ReactNode };
/** Lives in the screen: the carousel unmounts while searching or selecting. */
export type HeroCarouselMemory = { index: number; isAutomatic: boolean };

/**
 * Swipeable cards of equal height. They change on their own until the user picks one, and never
 * with reduced motion or a screen reader.
 *
 * Several cards look like a stack: the edge of the next one shows above, the dots lie on the card.
 * They form a circle: a copy of the last one precedes the first, and a copy of the first
 * one follows the last. Once a copy rests in view, the carousel jumps to the identical real card.
 * Pages count the copies, indexes do not.
 */
export function HeroCarousel({ slides, memory, reducedMotion, bleed, isVisible }: {
  slides: HeroSlide[];
  memory: React.RefObject<HeroCarouselMemory>;
  reducedMotion: boolean;
  /** Horizontal page inset the slides scroll through. */
  bleed: number;
  isVisible: () => boolean;
}) {
  const styles = useStyles();
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Known before the first frame, so that the remembered card shows at once. The cards span the
  // window on phones; the layout corrects it beside a notch.
  const [width, setWidth] = useState(() => Platform.OS === 'web' ? 0 : Dimensions.get('window').width);
  const [index, setIndex] = useState(memory.current.index);
  const hasScreenReader = useScreenReader();
  // Set while the carousel moves itself, so the positions in between do not count as a swipe.
  const ownMove = useRef<{ page: number; until: number } | null>(null);
  const offset = useRef(0);
  const contentWidth = useRef(0);
  const touch = useRef({ isDown: false, at: 0 });
  const count = slides.length;
  const current = Math.min(index, count - 1);
  // Before the first layout the copies could not be scrolled out of view.
  const isCircle = count > 1 && width > 0;

  const select = useCallback((next: number) => {
    memory.current.index = next;
    setIndex(next);
  }, [memory]);
  const moveTo = useCallback((page: number, animated: boolean) => {
    // Without a distance to cover no scroll event would end the move, and the next swipe would be ignored.
    const isThere = Math.abs(offset.current - page * width) <= 1;
    ownMove.current = isThere ? null : { page, until: Date.now() + OWN_MOVE_MS };
    scrollRef.current?.scrollTo({ x: page * width, animated });
  }, [width]);
  const leaveCopy = () => {
    if (!isCircle) return;
    if (Math.abs(offset.current) <= 1) scrollRef.current?.scrollTo({ x: count * width, animated: false });
    else if (Math.abs(offset.current - (count + 1) * width) <= 1) scrollRef.current?.scrollTo({ x: width, animated: false });
  };
  // A quick next swipe on the web starts before the copy rests. Between a copy and its neighbour both
  // ends of the row look the same, so it goes on at the other end instead of running out of cards.
  const continueCircle = () => {
    if (!isCircle) return;
    const x = offset.current;
    const shift = x < width - 1 ? count * width : x > count * width + 1 ? -count * width : 0;
    if (!shift) return;
    ownMove.current = null;
    scrollRef.current?.scrollTo({ x: x + shift, animated: false });
  };
  const leaveCopyLatest = useRef(leaveCopy);
  useLayoutEffect(() => { leaveCopyLatest.current = leaveCopy; });
  const restTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(restTimer.current), []);
  const leaveCopyAtRest = () => {
    if (Platform.OS !== 'web') {
      leaveCopy();
      return;
    }
    clearTimeout(restTimer.current);
    restTimer.current = setTimeout(() => {
      if (!touch.current.isDown) leaveCopyLatest.current();
    }, WEB_REST_MS);
  };
  const stopAutomatic = () => {
    memory.current.isAutomatic = false;
  };

  useLayoutEffect(() => {
    if (Platform.OS === 'web') setWidth(scrollRef.current?.getBoundingClientRect?.().width ?? 0);
  }, []);
  // Rotation, a resized window or a slide loaded later keeps the same card in view.
  const restore = useCallback(() => {
    if (width > 0) moveTo(Math.min(memory.current.index, count - 1) + (count > 1 ? 1 : 0), false);
  }, [count, memory, moveTo, width]);
  useLayoutEffect(restore, [restore]);

  useFocusEffect(useCallback(() => {
    if (reducedMotion || hasScreenReader || count < 2 || width <= 0) return;
    const timer = setInterval(() => {
      const isTouched = touch.current.isDown || Date.now() - touch.current.at < HERO_AUTO_ADVANCE_MS;
      if (!memory.current.isAutomatic || isTouched || AppState.currentState !== 'active' || !isVisible()) return;
      select((current + 1) % count);
      // Page of the following card: after the last one the copy of the first.
      moveTo(current + 2, true);
    }, HERO_AUTO_ADVANCE_MS);
    return () => clearInterval(timer);
  }, [count, current, hasScreenReader, isVisible, memory, moveTo, reducedMotion, select, width]));
  // Leaving the screen can swallow the end of a touch, which would stop the cards for good.
  useFocusEffect(useCallback(() => () => { touch.current.isDown = false; }, []));

  const handleTouch = (isDown: boolean) => () => {
    touch.current = { isDown, at: Date.now() };
    if (Platform.OS !== 'web') return;
    if (isDown) continueCircle();
    else leaveCopyAtRest();
  };
  const handlePosition = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = nativeEvent.contentOffset.x;
    // A single card has nothing to choose; the remembered one returns with the others.
    // While the window is resized the browser moves the cards itself; the effect above restores them.
    if (!isCircle || Math.abs(nativeEvent.layoutMeasurement.width - width) > 1) return;
    const move = ownMove.current;
    if (move && Date.now() < move.until) {
      if (Math.abs(offset.current - move.page * width) > 1) return;
      ownMove.current = null;
    }
    const next = (Math.round(offset.current / width) - 1 + count) % count;
    if (next !== memory.current.index) {
      // The web reports no drag, but only a swipe gets here.
      stopAutomatic();
      select(next);
    }
    leaveCopyAtRest();
  };
  const renderSlide = (slide: HeroSlide) => (
    <View key={slide.key} style={[styles.slide, { paddingHorizontal: bleed }, width > 0 ? { width } : styles.unmeasured]}>
      {slide.content}
    </View>
  );
  const renderCopy = (slide: HeroSlide, side: string) => (
    <View
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      key={`${slide.key}-${side}`}
      ref={keepOutOfTabOrder}
      style={[styles.slide, { paddingHorizontal: bleed, width }]}>
      {slide.content}
    </View>
  );

  return (
    <View style={count > 1 && styles.stack}>
      {count > 1 ? <StackEdge reducedMotion={reducedMotion} tone={slides[(current + 1) % count].tone} /> : null}
      <ScrollView
        // Pulling past a copy would show the empty space behind it.
        bounces={false}
        contentContainerStyle={styles.content}
        directionalLockEnabled
        horizontal
        nestedScrollEnabled
        // Android limits a move to the width the cards had before.
        onContentSizeChange={(nextWidth) => {
          if (contentWidth.current === nextWidth) return;
          contentWidth.current = nextWidth;
          restore();
        }}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        // The last position can be missing among the scroll events.
        onMomentumScrollEnd={handlePosition}
        onScroll={handlePosition}
        onScrollBeginDrag={() => {
          ownMove.current = null;
          stopAutomatic();
        }}
        onTouchCancel={handleTouch(false)}
        onTouchEnd={handleTouch(false)}
        onTouchStart={handleTouch(true)}
        overScrollMode="never"
        pagingEnabled
        ref={scrollRef}
        scrollEnabled={count > 1}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        style={[styles.scroll, { marginHorizontal: -bleed }]}
        testID="hero-carousel">
        {isCircle ? renderCopy(slides[count - 1], 'before') : null}
        {slides.map(renderSlide)}
        {isCircle ? renderCopy(slides[0], 'after') : null}
      </ScrollView>
      {count > 1 ? (
        <View pointerEvents="box-none" style={styles.dots}>
          {slides.map((slide, position) => (
            <Pressable
              accessibilityLabel={`${slide.label}, Karte ${position + 1} von ${count}`}
              accessibilityRole="button"
              accessibilityState={{ selected: position === current }}
              aria-current={position === current}
              hitSlop={{ top: 12, bottom: 8 }}
              key={slide.key}
              onPress={() => {
                stopAutomatic();
                select(position);
                moveTo(position + 1, !reducedMotion);
              }}
              style={styles.dotTarget}>
              <View style={[styles.dot, slides[current].tone === 'dark' && styles.dotOnDark, position === current && styles.dotActive]} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The next card below the current one; decorative, the cards themselves scroll above it. */
function StackEdge({ tone, reducedMotion }: { tone: HeroSlide['tone']; reducedMotion: boolean }) {
  const colors = useTheme();
  const styles = useStyles();
  const dark = useRef(new Animated.Value(tone === 'dark' ? 1 : 0)).current;
  useEffect(() => {
    const animation = Animated.timing(dark, {
      toValue: tone === 'dark' ? 1 : 0, duration: reducedMotion ? 0 : STACK_FADE_MS, useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [dark, reducedMotion, tone]);
  return (
    <View pointerEvents="none" style={styles.edge}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: dark }]}>
        <LinearGradient colors={colors.app.progressGradient} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

/** Hidden from screen readers alone, the buttons of a copy could still be focused by keyboard. */
function keepOutOfTabOrder(copy: unknown) {
  if (Platform.OS === 'web') (copy as HTMLElement | null)?.setAttribute?.('inert', '');
}

function useScreenReader() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    // Browsers do not tell; react-native-web always answers "enabled".
    if (Platform.OS === 'web') return;
    let active = true;
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    void AccessibilityInfo.isScreenReaderEnabled().then(value => { if (active) setEnabled(value); }).catch(() => {});
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

const useStyles = themedStyles((colors) => ({
  scroll: { marginVertical: -SHADOW_SPACE },
  content: { paddingVertical: SHADOW_SPACE },
  // The web wraps every page in a snapping view, so stretching alone does not equal the heights.
  slide: { flexGrow: 1 },
  unmeasured: { width: '100%' },
  stack: { marginTop: STACK_EDGE },
  edge: {
    position: 'absolute', top: -STACK_EDGE, bottom: STACK_EDGE, left: 14, right: 14, overflow: 'hidden',
    // Darker than the white card itself, which would hardly stand out against the page.
    borderRadius: Radii.card, backgroundColor: colors.buddy.illustration,
  },
  // The first dot lines up with the text of the cards.
  dots: { position: 'absolute', bottom: 8, left: 13, flexDirection: 'row' },
  dotTarget: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.buddy.primary, opacity: 0.4 },
  dotOnDark: { backgroundColor: '#ffffff', opacity: 0.5 },
  dotActive: { width: 16, opacity: 1 },
}));

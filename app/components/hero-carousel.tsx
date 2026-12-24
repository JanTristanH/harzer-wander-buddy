import { useFocusEffect } from 'expo-router/react-navigation';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { BuddyColors } from '@/constants/theme';

export const HERO_AUTO_ADVANCE_MS = 8000;
// Longest time an animated move may take before positions count as a swipe again.
const OWN_MOVE_MS = 1000;
// Room around the slides, so the scroll view does not cut off their shadows.
const SHADOW_SPACE = 20;

export type HeroSlide = { key: string; label: string; content: React.ReactNode };
/** Lives in the screen: the carousel unmounts while searching or selecting. */
export type HeroCarouselMemory = { index: number; isAutomatic: boolean };

/**
 * Swipeable cards of equal height. They change on their own until the user picks one, and never
 * with reduced motion or a screen reader.
 */
export function HeroCarousel({ slides, memory, reducedMotion, bleed, isVisible }: {
  slides: HeroSlide[];
  memory: React.RefObject<HeroCarouselMemory>;
  reducedMotion: boolean;
  /** Horizontal page inset the slides scroll through. */
  bleed: number;
  isVisible: () => boolean;
}) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(memory.current.index);
  const hasScreenReader = useScreenReader();
  // Set while the carousel moves itself, so the positions in between do not count as a swipe.
  const ownMove = useRef<{ index: number; until: number } | null>(null);
  const offset = useRef(0);
  const touch = useRef({ isDown: false, at: 0 });
  const count = slides.length;
  const current = Math.min(index, count - 1);

  const select = useCallback((next: number) => {
    memory.current.index = next;
    setIndex(next);
  }, [memory]);
  const moveTo = useCallback((next: number, animated: boolean) => {
    // Without a distance to cover no scroll event would end the move, and the next swipe would be ignored.
    const isThere = Math.abs(offset.current - next * width) <= 1;
    ownMove.current = isThere ? null : { index: next, until: Date.now() + OWN_MOVE_MS };
    scrollRef.current?.scrollTo({ x: next * width, animated });
  }, [width]);
  const stopAutomatic = () => {
    memory.current.isAutomatic = false;
  };

  // Rotation, a resized window or a slide loaded later keeps the same card in view.
  useLayoutEffect(() => {
    if (width > 0) moveTo(Math.min(memory.current.index, count - 1), false);
  }, [count, memory, moveTo, width]);

  useFocusEffect(useCallback(() => {
    if (reducedMotion || hasScreenReader || count < 2 || width <= 0) return;
    const timer = setInterval(() => {
      const isTouched = touch.current.isDown || Date.now() - touch.current.at < HERO_AUTO_ADVANCE_MS;
      if (!memory.current.isAutomatic || isTouched || AppState.currentState !== 'active' || !isVisible()) return;
      const next = (current + 1) % count;
      select(next);
      moveTo(next, true);
    }, HERO_AUTO_ADVANCE_MS);
    return () => {
      clearInterval(timer);
      // Leaving the screen can swallow the end of a touch, which would stop the cards for good.
      touch.current.isDown = false;
    };
  }, [count, current, hasScreenReader, isVisible, memory, moveTo, reducedMotion, select, width]));

  const handleTouch = (isDown: boolean) => () => {
    touch.current = { isDown, at: Date.now() };
  };

  return (
    <View>
      <ScrollView
        contentContainerStyle={styles.content}
        directionalLockEnabled
        horizontal
        nestedScrollEnabled
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onScroll={({ nativeEvent }) => {
          offset.current = nativeEvent.contentOffset.x;
          // A single card has nothing to choose; the remembered one returns with the others.
          // While the window is resized the browser moves the cards itself; the effect above restores them.
          if (count < 2 || width <= 0 || Math.abs(nativeEvent.layoutMeasurement.width - width) > 1) return;
          const move = ownMove.current;
          if (move && Date.now() < move.until) {
            if (Math.abs(offset.current - move.index * width) <= 1) ownMove.current = null;
            return;
          }
          const next = Math.min(count - 1, Math.max(0, Math.round(offset.current / width)));
          if (next === memory.current.index) return;
          // The web reports no drag, but only a swipe gets here.
          stopAutomatic();
          select(next);
        }}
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
        {slides.map(slide => (
          <View key={slide.key} style={[styles.slide, { paddingHorizontal: bleed }, width > 0 ? { width } : styles.unmeasured]}>
            {slide.content}
          </View>
        ))}
      </ScrollView>
      {count > 1 ? (
        <View style={styles.dots}>
          {slides.map((slide, position) => (
            <Pressable
              accessibilityLabel={`${slide.label}, Karte ${position + 1} von ${count}`}
              accessibilityRole="button"
              accessibilityState={{ selected: position === current }}
              aria-current={position === current}
              hitSlop={{ top: 8, bottom: 8 }}
              key={slide.key}
              onPress={() => {
                stopAutomatic();
                select(position);
                moveTo(position, !reducedMotion);
              }}
              style={styles.dotTarget}>
              <View style={[styles.dot, position === current && styles.dotActive]} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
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

const styles = StyleSheet.create({
  scroll: { marginVertical: -SHADOW_SPACE },
  content: { paddingVertical: SHADOW_SPACE },
  // The web wraps every page in a snapping view, so stretching alone does not equal the heights.
  slide: { flexGrow: 1 },
  unmeasured: { width: '100%' },
  dots: { flexDirection: 'row', justifyContent: 'center', marginTop: 4, marginBottom: -8 },
  dotTarget: { minWidth: 44, height: 28, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BuddyColors.eyebrow, opacity: 0.4 },
  dotActive: { width: 22, backgroundColor: BuddyColors.primary, opacity: 1 },
});

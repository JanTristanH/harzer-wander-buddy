import { useFocusEffect } from 'expo-router/react-navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { BuddyColors } from '@/constants/theme';

export const HERO_AUTO_ADVANCE_MS = 8000;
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
  const [isAutomatic, setIsAutomatic] = useState(memory.current.isAutomatic);
  const [touches, setTouches] = useState(0);
  const hasScreenReader = useScreenReader();
  const automaticTarget = useRef<number | null>(null);
  const count = slides.length;
  const current = Math.min(index, count - 1);

  const select = useCallback((next: number) => {
    memory.current.index = next;
    setIndex(next);
  }, [memory]);
  const stopAutomatic = useCallback(() => {
    automaticTarget.current = null;
    memory.current.isAutomatic = false;
    setIsAutomatic(false);
  }, [memory]);

  // Rotation, a resized window or a slide loaded later keeps the same card in view.
  useEffect(() => {
    if (width > 0) scrollRef.current?.scrollTo({ x: Math.min(memory.current.index, count - 1) * width, animated: false });
  }, [count, memory, width]);

  useFocusEffect(useCallback(() => {
    if (!isAutomatic || reducedMotion || hasScreenReader || count < 2 || width <= 0) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' || !isVisible()) return;
      const next = (current + 1) % count;
      automaticTarget.current = next;
      scrollRef.current?.scrollTo({ x: next * width, animated: true });
    }, HERO_AUTO_ADVANCE_MS);
    return () => clearInterval(timer);
    // A touch restarts the wait, so a card does not move away under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, current, hasScreenReader, isAutomatic, isVisible, reducedMotion, touches, width]));

  return (
    <View>
      <ScrollView
        contentContainerStyle={styles.content}
        directionalLockEnabled
        horizontal
        nestedScrollEnabled
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onScroll={({ nativeEvent }) => {
          // While the window is resized the browser moves the cards itself; the effect above restores them.
          if (width <= 0 || Math.abs(nativeEvent.layoutMeasurement.width - width) > 1) return;
          const next = Math.min(count - 1, Math.max(0, Math.round(nativeEvent.contentOffset.x / width)));
          if (next === current) return;
          // The web reports no drag; any other change of the card is a swipe there.
          if (next !== automaticTarget.current) stopAutomatic();
          automaticTarget.current = null;
          select(next);
        }}
        onScrollBeginDrag={stopAutomatic}
        onTouchStart={() => setTouches(value => value + 1)}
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
                scrollRef.current?.scrollTo({ x: position * width, animated: !reducedMotion });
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
  dotTarget: { minWidth: 32, height: 28, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BuddyColors.eyebrow, opacity: 0.4 },
  dotActive: { width: 22, backgroundColor: BuddyColors.primary, opacity: 1 },
});

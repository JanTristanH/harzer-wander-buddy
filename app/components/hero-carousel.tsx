import { useFocusEffect } from 'expo-router/react-navigation';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Dimensions, Platform, Pressable, View, type ViewInstance } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { Radii } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';

export const HERO_AUTO_ADVANCE_MS = 8000;
// Room around the cards, so the clipped area does not cut off their shadows.
const SHADOW_SPACE = 20;
// Height of the next card that shows above the current one.
const STACK_EDGE = 8;
const BACK_SCALE = 0.92;
// Tints the card behind, so its edge stands out against the front card, and a white one against the page.
const BACK_VEIL = { dark: 0.6, light: 0.9 };
// Part of the way out at which the next card has fully come forward.
const LIFT_END = 0.7;
const EMERGE_MS = 180;
const FLICK_VELOCITY = 500;
const FLICK_DISTANCE = 24;
// A slow swipe turns the card after this share of the width, on wide windows after fewer pixels.
const TURN_SHARE = 0.35;
const TURN_DISTANCE = 180;
// Underdamped and clamped: the card leaves without the long tail that would delay the next swipe.
const THROW = { stiffness: 200, damping: 20, mass: 1, overshootClamping: true };
const RETURN = { stiffness: 260, damping: 24, mass: 1 };
const WHEEL_DISTANCE = 40;
const WHEEL_REST_MS = 150;
/** Bottom padding of a card that leaves room for the dots inside it. */
export const HERO_DOTS_SPACE = 34;

/** `tone` is the background of the card: green or white. */
export type HeroSlide = { key: string; label: string; tone: 'dark' | 'light'; content: React.ReactNode };
/** Lives in the screen: the carousel unmounts while searching or selecting. */
export type HeroCarouselMemory = { index: number; isAutomatic: boolean };

/**
 * Stack of cards of equal height. The front card follows the finger to either side, the one behind
 * it comes forward, and the card that left goes to the back. The cards change on their own until
 * the user picks one, and never with reduced motion or a screen reader.
 */
export function HeroCarousel({ slides, memory, reducedMotion, bleed, isVisible }: {
  slides: HeroSlide[];
  memory: React.RefObject<HeroCarouselMemory>;
  reducedMotion: boolean;
  /** Horizontal page inset the cards leave through. */
  bleed: number;
  isVisible: () => boolean;
}) {
  const styles = useStyles();
  const [index, setIndex] = useState(memory.current.index);
  // Follows `index` once the card has arrived. Until then a tap must not reach the card still below.
  const [landed, setLanded] = useState(() => Math.min(memory.current.index, slides.length - 1));
  const hasScreenReader = useScreenReader();
  const touch = useRef({ isDown: false, at: 0 });
  const count = slides.length;
  const current = Math.min(index, count - 1);

  const select = useCallback((next: number) => {
    memory.current.index = next;
    setIndex(next);
  }, [memory]);
  const stopAutomatic = useCallback(() => {
    memory.current.isAutomatic = false;
  }, [memory]);
  // Set from the start of a swipe until the next press, so that letting go does not open the card.
  const isSwiped = useRef(false);
  const { gesture, stack, throwTo } = useCardStack({ count, initial: current, onLand: setLanded, onSelect: select, onSwipe: () => {
    stopAutomatic();
    isSwiped.current = true;
  }, reducedMotion });

  // A slide that loads later or disappears keeps the remembered card in front.
  const { place } = stack;
  useLayoutEffect(() => {
    place(Math.min(memory.current.index, count - 1), count);
  }, [count, memory, place]);

  const throwLatest = useRef(throwTo);
  useLayoutEffect(() => { throwLatest.current = throwTo; });
  useFocusEffect(useCallback(() => {
    if (reducedMotion || hasScreenReader || count < 2) return;
    const timer = setInterval(() => {
      const isTouched = touch.current.isDown || Date.now() - touch.current.at < HERO_AUTO_ADVANCE_MS;
      if (!memory.current.isAutomatic || isTouched || AppState.currentState !== 'active' || !isVisible()) return;
      throwLatest.current((current + 1) % count, -1);
    }, HERO_AUTO_ADVANCE_MS);
    return () => clearInterval(timer);
  }, [count, current, hasScreenReader, isVisible, memory, reducedMotion]));
  // Leaving the screen can swallow the end of a touch, which would stop the cards for good.
  useFocusEffect(useCallback(() => () => { touch.current.isDown = false; }, []));

  const turn = (step: 1 | -1) => {
    stopAutomatic();
    throwTo((current + step + count) % count, step === 1 ? -1 : 1);
  };
  const cardsRef = useWebInput({ enabled: count > 1, isSwiped, onFocus: stopAutomatic, onTurn: turn });
  const handleTouch = (isDown: boolean) => () => {
    touch.current = { isDown, at: Date.now() };
  };

  return (
    <View style={count > 1 && styles.stack}>
      <View pointerEvents="box-none" style={[styles.clip, { marginHorizontal: -bleed }]}>
        <GestureDetector gesture={gesture} touchAction="pan-y">
          <View
            collapsable={false}
            onLayout={({ nativeEvent }) => stack.width.set(nativeEvent.layout.width)}
            onTouchCancel={handleTouch(false)}
            onTouchEnd={handleTouch(false)}
            onTouchStart={handleTouch(true)}
            ref={cardsRef}
            style={styles.cards}
            testID="hero-carousel">
            {slides.map((slide, position) => (
              <StackCard bleed={bleed} isFront={position === current} isTappable={position === current && position === landed} key={slide.key} position={position} stack={stack} tone={slide.tone}>
                {slide.content}
                {count > 1 ? (
                  // Part of the card, so the dots leave with it. The buttons lie above the stack.
                  <View pointerEvents="none" style={[styles.dots, { left: bleed + DOTS_INSET }]}>
                    {slides.map((other, dot) => (
                      <View key={other.key} style={styles.dotTarget}>
                        <View style={[styles.dot, slide.tone === 'dark' && styles.dotOnDark, dot === position && styles.dotActive]} />
                      </View>
                    ))}
                  </View>
                ) : null}
              </StackCard>
            ))}
          </View>
        </GestureDetector>
      </View>
      {count > 1 ? (
        <View pointerEvents="box-none" style={[styles.dots, { left: DOTS_INSET }]}>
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
                throwTo(position, position > current ? -1 : 1);
              }}
              style={styles.dotTarget}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

type CardStack = {
  /** Position of the front card, and of the card that shows behind it. */
  front: SharedValue<number>;
  behind: SharedValue<number>;
  /** Way of the front card: 0 at rest, -1 and 1 once it has left the page to the left or right. */
  drag: SharedValue<number>;
  /** 0 while the card behind is hidden after a change, 1 once its edge shows. */
  emerge: SharedValue<number>;
  width: SharedValue<number>;
  place: (position: number, count: number) => void;
};

/** The order of the cards lives on the UI thread; React learns about it for the dots and accessibility. */
function useCardStack({ count, initial, onLand, onSelect, onSwipe, reducedMotion }: {
  count: number;
  initial: number;
  onLand: (position: number) => void;
  onSelect: (position: number) => void;
  onSwipe: () => void;
  reducedMotion: boolean;
}) {
  const front = useSharedValue(initial);
  const behind = useSharedValue((initial + 1) % count);
  const drag = useSharedValue(0);
  const emerge = useSharedValue(1);
  const width = useSharedValue(Platform.OS === 'web' ? 0 : Dimensions.get('window').width);
  // The front card is on its way out; `behind` takes its place on arrival.
  const isLeaving = useSharedValue(false);
  const isDragging = useSharedValue(false);
  const origin = useSharedValue(0);

  const land = () => {
    'worklet';
    const next = behind.get();
    isLeaving.set(false);
    front.set(next);
    behind.set((next + 1) % count);
    drag.set(0);
    emerge.set(0);
    emerge.set(reducedMotion ? 1 : withTiming(1, { duration: EMERGE_MS }));
    scheduleOnRN(onLand, next);
  };
  const leave = (target: number, direction: number, velocity: number) => {
    'worklet';
    // The finger decides; a change from elsewhere would leave its card half way.
    if (isDragging.get()) return;
    if (isLeaving.get()) land();
    scheduleOnRN(onSelect, target);
    if (target === front.get()) return;
    behind.set(target);
    isLeaving.set(true);
    if (reducedMotion) {
      land();
      return;
    }
    drag.set(withSpring(direction, { ...THROW, velocity }, (finished) => {
      if (finished) land();
    }));
  };

  const follow = (translationX: number) => {
    'worklet';
    if (width.get() <= 0) return;
    const next = Math.max(-1, Math.min(1, origin.get() + translationX / width.get()));
    if (next !== 0) behind.set((front.get() + (next < 0 ? 1 : count - 1)) % count);
    drag.set(next);
  };

  const gesture = Gesture.Pan()
    .withTestId('hero-carousel-swipe')
    .enabled(count > 1)
    .maxPointers(1)
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .onStart(({ translationX }) => {
      cancelAnimation(drag);
      // A quick next swipe finishes the change; a card that has hardly left can still be caught.
      if (isLeaving.get() && Math.abs(drag.get()) > 0.5) land();
      isLeaving.set(false);
      isDragging.set(true);
      origin.set(drag.get() - (width.get() > 0 ? translationX / width.get() : 0));
      scheduleOnRN(onSwipe);
    })
    .onUpdate(({ translationX }) => {
      if (isDragging.get()) follow(translationX);
    })
    .onFinalize(({ translationX, velocityX }, success) => {
      if (!isDragging.get()) return;
      isDragging.set(false);
      // Android moves on with the last touch without another update, which decides quick flicks.
      if (success) follow(translationX);
      const w = width.get();
      const distance = Math.abs(drag.get()) * w;
      const side = Math.sign(drag.get());
      let isTurned = distance >= Math.min(w * TURN_SHARE, TURN_DISTANCE);
      // A flick against the drag direction puts the card back.
      if (Math.abs(velocityX) > FLICK_VELOCITY && distance >= FLICK_DISTANCE) isTurned = Math.sign(velocityX) === side;
      const velocity = w > 0 ? velocityX / w : 0;
      if (success && isTurned && side) {
        leave(behind.get(), side, velocity);
        return;
      }
      drag.set(reducedMotion ? 0 : withSpring(0, { ...RETURN, velocity }));
      scheduleOnRN(onSelect, front.get());
    });

  const throwTo = (target: number, direction: 1 | -1) => scheduleOnUI(leave, target, direction, 0);
  const place = useCallback((position: number, cards: number) => {
    scheduleOnUI(() => {
      'worklet';
      isLeaving.set(false);
      isDragging.set(false);
      front.set(position);
      behind.set((position + 1) % cards);
      drag.set(0);
      emerge.set(1);
      scheduleOnRN(onLand, position);
    });
  }, [behind, drag, emerge, front, isDragging, isLeaving, onLand]);
  const stack: CardStack = { front, behind, drag, emerge, width, place };
  return { gesture, stack, throwTo };
}

function StackCard({ children, bleed, isFront, isTappable, position, stack, tone }: {
  children: React.ReactNode;
  bleed: number;
  isFront: boolean;
  isTappable: boolean;
  position: number;
  stack: CardStack;
  tone: HeroSlide['tone'];
}) {
  const styles = useStyles();
  const ref = useRef<ViewInstance>(null);
  // Hidden from screen readers alone, the buttons of a covered card could still be focused by keyboard.
  useEffect(() => {
    if (Platform.OS === 'web') (ref.current as unknown as HTMLElement | null)?.toggleAttribute?.('inert', !isFront);
  }, [isFront]);
  const { front, behind, drag, emerge, width } = stack;
  const card = useAnimatedStyle(() => {
    if (front.get() === position) {
      return { opacity: 1, zIndex: 2, transform: [{ translateX: drag.get() * width.get() }, { translateY: 0 }, { scale: 1 }] };
    }
    const rest = 1 - Math.min(1, Math.abs(drag.get()) / LIFT_END);
    return {
      opacity: behind.get() === position ? 1 : 0,
      zIndex: behind.get() === position ? 1 : 0,
      transform: [{ translateX: 0 }, { translateY: -STACK_EDGE * rest * emerge.get() }, { scale: 1 - (1 - BACK_SCALE) * rest }],
    };
  });
  const veil = useAnimatedStyle(() => ({
    opacity: front.get() === position ? 0 : BACK_VEIL[tone] * (1 - Math.min(1, Math.abs(drag.get()) / LIFT_END)),
  }));
  return (
    <Animated.View
      accessibilityElementsHidden={!isFront}
      aria-hidden={!isFront}
      collapsable={false}
      importantForAccessibility={isFront ? 'auto' : 'no-hide-descendants'}
      pointerEvents={isTappable ? 'auto' : 'none'}
      ref={ref}
      style={[styles.card, position > 0 && styles.cardOnTop, { paddingHorizontal: bleed }, card]}>
      {children}
      <Animated.View pointerEvents="none" style={[styles.veil, { left: bleed, right: bleed }, veil]} />
    </Animated.View>
  );
}

/** Trackpads, mice and keyboards; touch works like on the phone. */
function useWebInput({ enabled, isSwiped, onFocus, onTurn }: {
  enabled: boolean;
  isSwiped: React.RefObject<boolean>;
  onFocus: () => void;
  onTurn: (step: 1 | -1) => void;
}) {
  const ref = useRef<ViewInstance>(null);
  const latest = useRef(onTurn);
  useLayoutEffect(() => { latest.current = onTurn; });
  useEffect(() => {
    const node = ref.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !enabled || !node) return;
    const stopWheel = listenToWheel(node, (step) => latest.current(step));
    const handlePress = () => { isSwiped.current = false; };
    // Browsers report a click at the end of a drag with the mouse; the keyboard sends its own without a press.
    const handleClick = (event: MouseEvent) => {
      if (!isSwiped.current || event.detail === 0) return;
      isSwiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    };
    // An automatic change would take the focus away from the keyboard or a screen reader.
    const handleFocus = (event: FocusEvent) => {
      if ((event.target as HTMLElement).matches(':focus-visible')) onFocus();
    };
    node.addEventListener('focusin', handleFocus);
    node.addEventListener('pointerdown', handlePress, true);
    node.addEventListener('click', handleClick, true);
    return () => {
      stopWheel();
      node.removeEventListener('focusin', handleFocus);
      node.removeEventListener('pointerdown', handlePress, true);
      node.removeEventListener('click', handleClick, true);
    };
  }, [enabled, isSwiped, onFocus]);
  return ref;
}

/** Sideways scrolling with a trackpad turns one card per gesture; browsers report it as a wheel. */
export function listenToWheel(node: Pick<HTMLElement, 'addEventListener' | 'removeEventListener'>, onTurn: (step: 1 | -1) => void) {
  let distance = 0;
  let isTurned = false;
  let rest: ReturnType<typeof setTimeout> | undefined;
  const handleWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    // Keeps the browser from going back in its history.
    event.preventDefault();
    clearTimeout(rest);
    rest = setTimeout(() => { distance = 0; isTurned = false; }, WHEEL_REST_MS);
    distance += event.deltaX;
    if (isTurned || Math.abs(distance) < WHEEL_DISTANCE) return;
    isTurned = true;
    onTurn(distance > 0 ? 1 : -1);
  };
  node.addEventListener('wheel', handleWheel, { passive: false });
  return () => {
    clearTimeout(rest);
    node.removeEventListener('wheel', handleWheel);
  };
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

// The first dot lines up with the text of the cards.
const DOTS_INSET = 13;

const useStyles = themedStyles((colors) => ({
  stack: { marginTop: STACK_EDGE },
  clip: { marginVertical: -SHADOW_SPACE, paddingVertical: SHADOW_SPACE, overflow: 'hidden' },
  // One row, so all cards get the height of the tallest; the margin lays them on top of each other.
  cards: { flexDirection: 'row', zIndex: 0 },
  card: { width: '100%', flexShrink: 0, transformOrigin: 'top' },
  cardOnTop: { marginLeft: '-100%' },
  veil: { position: 'absolute', top: 0, bottom: 0, borderRadius: Radii.card, backgroundColor: colors.buddy.illustration },
  dots: { position: 'absolute', bottom: 8, flexDirection: 'row' },
  dotTarget: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.buddy.primary, opacity: 0.4 },
  dotOnDark: { backgroundColor: '#ffffff', opacity: 0.5 },
  dotActive: { width: 16, opacity: 1 },
}));

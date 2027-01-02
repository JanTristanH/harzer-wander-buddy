import React, { useCallback, useEffect, useRef, type PropsWithChildren, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, type ScrollViewInstance, View, type ViewInstance } from 'react-native';

import { measure, nextFrame } from '@/components/visit-reveal';
import { Radii } from '@/constants/theme';
import { useMotionPreference } from '@/hooks/motion-preference';
import { themedStyles } from '@/hooks/use-theme';

const native = Platform.OS !== 'web';
// Keeps the tabs above the section on screen.
const TOP_SPACE = 76;
const SCROLL_MS = 350;
const PULSE_MS = 220;
const CALM_MS = 2200;
// The section appears one render after its tab opens. Give up instead of waiting forever.
const MAX_LAYOUT_FRAMES = 60;

/** Scrolls a section into view and lets it pulse twice. With reduced motion it is only outlined for a moment. */
export function useSectionReveal({ scrollRef, contentRef, bottomPadding = 0 }: {
  scrollRef: RefObject<ScrollViewInstance | null>; contentRef: RefObject<ViewInstance | null>; bottomPadding?: number;
}) {
  const reduced = useMotionPreference();
  const sectionRef = useRef<ViewInstance | null>(null);
  const scale = useRef(new Animated.Value(1)).current;
  const outline = useRef(new Animated.Value(0)).current;
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Every new reveal, cancellation and unmount invalidates pending callbacks of the previous run.
  const run = useRef(0);

  const cancel = useCallback(() => {
    run.current += 1;
    clearTimeout(timer.current);
    // Stops the delay as well, which belongs to neither value.
    animation.current?.stop();
    scale.setValue(1);
    outline.setValue(0);
  }, [outline, scale]);
  useEffect(() => cancel, [cancel]);

  const pulse = useCallback(() => {
    if (reduced) {
      outline.setValue(1);
      timer.current = setTimeout(() => outline.setValue(0), CALM_MS);
      return;
    }
    const to = (value: Animated.Value, toValue: number) => Animated.timing(value, {
      toValue, duration: PULSE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: native,
    });
    const beat = [to(scale, 1.03), to(scale, 1)];
    animation.current = Animated.parallel([
      Animated.sequence([...beat, ...beat]),
      Animated.sequence([to(outline, 1), Animated.delay(CALM_MS - 2 * PULSE_MS), to(outline, 0)]),
    ]);
    animation.current.start();
  }, [outline, reduced, scale]);

  const reveal = useCallback(async () => {
    cancel();
    const current = run.current;
    let section = null;
    for (let frame = 0; !section && frame < MAX_LAYOUT_FRAMES; frame += 1) {
      await nextFrame();
      section = await measure(sectionRef.current);
      if (run.current !== current) return;
    }
    const [content, viewport] = await Promise.all([measure(contentRef.current), measure(scrollRef.current)]);
    if (run.current !== current || !section) return;

    let scrolls = false;
    if (content && viewport) {
      const from = viewport.y - content.y;
      const max = Math.max(0, content.height + bottomPadding - viewport.height);
      const top = section.y - content.y;
      const isVisible = from <= max && top >= from && top + section.height <= from + viewport.height;
      const offset = isVisible ? from : Math.min(max, Math.max(0, top - TOP_SPACE));
      scrolls = Math.abs(offset - from) > 1;
      if (scrolls) scrollRef.current?.scrollTo({ y: offset, animated: !reduced });
    }
    if (Platform.OS === 'web') (sectionRef.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
    else if (sectionRef.current) AccessibilityInfo.sendAccessibilityEvent(sectionRef.current, 'focus');
    timer.current = setTimeout(pulse, scrolls && !reduced ? SCROLL_MS : 0);
  }, [bottomPadding, cancel, contentRef, pulse, reduced, scrollRef]);

  return { cancel, outline, reveal, scale, sectionRef };
}

export function RevealedSection({ reveal, children }: PropsWithChildren<{ reveal: ReturnType<typeof useSectionReveal> }>) {
  const styles = useStyles();
  return (
    <Animated.View
      ref={reveal.sectionRef}
      collapsable={false}
      {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
      style={[styles.section, { transform: [{ scale: reveal.scale }] }]}>
      {children}
      <Animated.View aria-hidden collapsable={false} pointerEvents="none" testID="section-outline"
        style={[styles.outline, { opacity: reveal.outline }]}><View /></Animated.View>
    </Animated.View>
  );
}

const useStyles = themedStyles((colors) => ({
  section: { outlineStyle: 'none' as never },
  outline: {
    position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
    borderRadius: Radii.card, borderWidth: 2, borderColor: colors.buddy.accent,
  },
}));

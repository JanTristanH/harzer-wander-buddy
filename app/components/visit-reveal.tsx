import Feather from '@expo/vector-icons/Feather';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, type ScrollViewInstance, StyleSheet, View, type ViewInstance } from 'react-native';

import { useMotionPreference } from '@/hooks/motion-preference';
import { themedStyles, useTheme } from '@/hooks/use-theme';

const native = Platform.OS !== 'web';
const FLIGHT_MS = 700;
const FLIGHT_SIZE = 40;
const BADGE_SIZE = 22;
const HIGHLIGHT_IN_MS = 160;
const HIGHLIGHT_HOLD_MS = 1800;
const HIGHLIGHT_OUT_MS = 500;
// Room at the top of the screen for the success card, also with a new badge, and the offline message.
const MESSAGE_SPACE = 260;
const EDGE_SPACE = 24;
// Below the middle, so that a taller card with a new badge does not hide the row either.
const SCROLLED_ROW_POSITION = 0.62;
// The row appears one render after its tab opens. Give up instead of waiting forever.
const MAX_LAYOUT_FRAMES = 60;

type Rect = { x: number; y: number; width: number; height: number };
type Measurable = Pick<ViewInstance, 'measureInWindow'>;
type Flight = { fromX: number; fromY: number; toX: number; toY: number };

function measure(view: Measurable | null) {
  return new Promise<Rect | null>((resolve) => {
    if (!view) return resolve(null);
    view.measureInWindow((x, y, width, height) => resolve(width && height ? { x, y, width, height } : null));
  });
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Where to scroll so that the row is clear of messages and the lower edge. */
export function getRevealOffset({ row, content, viewport, bottomPadding }: {
  row: Rect; content: Rect; viewport: Rect; bottomPadding: number;
}) {
  const current = viewport.y - content.y;
  const max = Math.max(0, content.height + bottomPadding - viewport.height);
  // Opening a shorter tab can leave the old offset beyond the end of the content.
  const settled = Math.min(Math.max(0, current), max);
  const rowTop = row.y - content.y;
  const topSpace = Math.min(MESSAGE_SPACE, viewport.height * 0.45);
  const isClear = rowTop - settled >= topSpace && rowTop + row.height - settled <= viewport.height - EDGE_SPACE;
  const offset = isClear ? settled : Math.min(max, Math.max(0, rowTop + row.height / 2 - viewport.height * SCROLLED_ROW_POSITION));
  return { current, offset };
}

/**
 * Shows where a new visit went: a check flies from the stamp button to the visit's row, which is
 * scrolled into view and highlighted. Never blocks input; a visit that disappears ends it at once.
 */
export function useVisitReveal({ visitIds, bottomPadding = 0 }: { visitIds: readonly string[]; bottomPadding?: number }) {
  const reduced = useMotionPreference();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const layerRef = useRef<ViewInstance | null>(null);
  const buttonRef = useRef<ViewInstance | null>(null);
  const rowRef = useRef<ViewInstance | null>(null);
  const contentRef = useRef<ViewInstance | null>(null);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const flightProgress = useRef(new Animated.Value(0)).current;
  const highlight = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Every new reveal, cancellation and unmount invalidates pending callbacks of the previous run.
  const run = useRef(0);
  const phase = useRef<'idle' | 'waiting' | 'flying' | 'highlighted'>('idle');
  const wasPresent = useRef(false);
  const [ids, setIds] = useState<readonly string[]>([]);
  const [flight, setFlight] = useState<Flight | null>(null);

  const stop = useCallback(() => {
    run.current += 1;
    phase.current = 'idle';
    clearTimeout(timer.current);
    flightProgress.stopAnimation();
    highlight.stopAnimation();
  }, [flightProgress, highlight]);

  const cancel = useCallback(() => {
    if (phase.current === 'idle') return;
    stop();
    setFlight(null);
    setIds([]);
  }, [stop]);

  useEffect(() => stop, [stop]);

  const showHighlight = useCallback((landed = false) => {
    phase.current = 'highlighted';
    if (reducedRef.current) {
      setFlight(null);
      highlight.setValue(1);
      timer.current = setTimeout(cancel, HIGHLIGHT_IN_MS + HIGHLIGHT_HOLD_MS + HIGHLIGHT_OUT_MS);
      return;
    }
    const current = run.current;
    // The landed check stays until the row's own badge has replaced it.
    if (landed) timer.current = setTimeout(() => setFlight(null), HIGHLIGHT_IN_MS);
    else setFlight(null);
    Animated.sequence([
      Animated.timing(highlight, { toValue: 1, duration: HIGHLIGHT_IN_MS, easing: Easing.out(Easing.quad), useNativeDriver: native }),
      Animated.delay(HIGHLIGHT_HOLD_MS),
      Animated.timing(highlight, { toValue: 0, duration: HIGHLIGHT_OUT_MS, easing: Easing.out(Easing.quad), useNativeDriver: native }),
    ]).start(({ finished }) => { if (finished && run.current === current) cancel(); });
  }, [cancel, highlight]);

  const launch = useCallback(async () => {
    const current = run.current;
    const isCurrent = () => run.current === current && phase.current === 'waiting';
    let row: Rect | null = null;
    for (let frame = 0; !row && frame < MAX_LAYOUT_FRAMES; frame += 1) {
      await nextFrame();
      row = await measure(rowRef.current);
      if (!isCurrent()) return;
    }
    const [layer, button, content, viewport] = await Promise.all([
      measure(layerRef.current), measure(buttonRef.current), measure(contentRef.current),
      measure(scrollRef.current as unknown as Measurable | null),
    ]);
    if (!isCurrent()) return;
    if (!row || !layer || !button || !content || !viewport) return showHighlight();

    const { current: from, offset } = getRevealOffset({ row, content, viewport, bottomPadding });
    if (Math.abs(offset - from) > 1) scrollRef.current?.scrollTo({ y: offset, animated: !reducedRef.current });
    if (reducedRef.current) return showHighlight();

    phase.current = 'flying';
    flightProgress.setValue(0);
    setFlight({
      fromX: button.x + button.width / 2 - layer.x,
      fromY: button.y + button.height / 2 - layer.y,
      // The badge sits at the end of the row, see VisitHighlight.
      toX: row.x + row.width - BADGE_SIZE / 2 - layer.x,
      toY: row.y + row.height / 2 - (offset - from) - layer.y,
    });
    Animated.timing(flightProgress, {
      toValue: 1, duration: FLIGHT_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: native,
    }).start(({ finished }) => { if (finished && run.current === current) showHighlight(true); });
  }, [bottomPadding, flightProgress, showHighlight]);

  const show = useCallback((visitId: string, delayMs = 0) => {
    stop();
    wasPresent.current = false;
    phase.current = 'waiting';
    highlight.setValue(0);
    setFlight(null);
    setIds([visitId]);
    timer.current = setTimeout(() => { void launch(); }, reducedRef.current ? 0 : delayMs);
  }, [highlight, launch, stop]);

  /** The server confirmed the visit under its own ID. */
  const addId = useCallback((visitId: string) => {
    setIds((current) => current.length && !current.includes(visitId) ? [...current, visitId] : current);
  }, []);

  /** Scrolling by hand wins: no automatic scrolling or flight to a place that moves away. */
  const onUserScroll = useCallback(() => {
    if (phase.current !== 'waiting' && phase.current !== 'flying') return;
    run.current += 1;
    clearTimeout(timer.current);
    flightProgress.stopAnimation();
    showHighlight();
  }, [flightProgress, showHighlight]);

  const isPresent = ids.some((id) => visitIds.includes(id));
  useEffect(() => {
    if (isPresent) wasPresent.current = true;
    else if (wasPresent.current) cancel();
    // A new reveal can replace a present visit with another one, so `isPresent` alone may not change.
  }, [cancel, ids, isPresent]);

  const isActive = ids.length > 0;
  useEffect(() => {
    if (Platform.OS !== 'web' || !isActive) return;
    // Browsers report no drag for wheel and trackpad.
    const node = scrollRef.current?.getScrollableNode() as unknown as HTMLElement | null | undefined;
    node?.addEventListener('wheel', onUserScroll, { passive: true });
    node?.addEventListener('touchmove', onUserScroll, { passive: true });
    return () => {
      node?.removeEventListener('wheel', onUserScroll);
      node?.removeEventListener('touchmove', onUserScroll);
    };
  }, [isActive, onUserScroll]);

  return {
    addId, buttonRef, cancel, contentRef, flight, flightProgress, highlight,
    isRevealed: (visitId: string) => ids.includes(visitId),
    layerRef, onUserScroll, rowRef, scrollRef, show,
  };
}

type VisitReveal = ReturnType<typeof useVisitReveal>;

/** Fills the screen, so it also covers the button bar. Messages keep a higher zIndex. */
export function VisitFlightLayer({ reveal }: { reveal: VisitReveal }) {
  const colors = useTheme();
  const styles = useStyles();
  const { flight, flightProgress, layerRef } = reveal;
  return (
    <View
      ref={layerRef}
      aria-hidden
      collapsable={false}
      pointerEvents="none"
      style={styles.layer}>
      {flight ? (
        <Animated.View
          collapsable={false}
          testID="visit-flight"
          style={[styles.flight, {
            opacity: flightProgress.interpolate({ inputRange: [0, 0.08, 1], outputRange: [0, 1, 1] }),
            transform: [
              // Rising before it moves sideways bends the path.
              { translateX: flightProgress.interpolate({
                inputRange: [0, 0.5, 1],
                outputRange: [flight.fromX, flight.fromX + (flight.toX - flight.fromX) * 0.3, flight.toX].map((x) => x - FLIGHT_SIZE / 2),
              }) },
              { translateY: flightProgress.interpolate({
                inputRange: [0, 1], outputRange: [flight.fromY, flight.toY].map((y) => y - FLIGHT_SIZE / 2),
              }) },
              { scale: flightProgress.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.7, 1.15, BADGE_SIZE / FLIGHT_SIZE] }) },
            ],
          }]}>
          <Feather color={colors.buddy.onPrimary} name="check" size={22} />
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Marks the row behind its text, without changing its size. */
export function VisitHighlight({ reveal, showBadge }: { reveal: VisitReveal; showBadge: boolean }) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <Animated.View
      aria-hidden
      collapsable={false}
      pointerEvents="none"
      style={[styles.highlight, { opacity: reveal.highlight }]}
      testID="visit-highlight">
      {showBadge ? (
        <View style={styles.badge}>
          <Feather color={colors.buddy.onPrimary} name="check" size={13} />
        </View>
      ) : null}
    </Animated.View>
  );
}

const useStyles = themedStyles((colors) => ({
  layer: { ...StyleSheet.absoluteFill, zIndex: 30 },
  flight: {
    position: 'absolute', left: 0, top: 0, width: FLIGHT_SIZE, height: FLIGHT_SIZE, borderRadius: FLIGHT_SIZE / 2,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.buddy.primary, borderWidth: 2, borderColor: colors.buddy.onPrimary,
  },
  highlight: {
    position: 'absolute', top: -6, bottom: -6, left: -8, right: -8, borderRadius: 12,
    alignItems: 'flex-end', justifyContent: 'center', paddingRight: 7,
    backgroundColor: colors.buddy.selected, borderWidth: 1, borderColor: colors.buddy.accent,
  },
  badge: {
    width: BADGE_SIZE, height: BADGE_SIZE, borderRadius: BADGE_SIZE / 2,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.buddy.primary,
  },
}));

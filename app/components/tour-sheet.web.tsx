import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, View } from 'react-native';

import type { TourSheetProps } from '@/components/tour-sheet';
import { useTheme } from '@/hooks/use-theme';
import { useMotionPreference } from '@/hooks/motion-preference';

export type { TourSheetPosition, TourSheetProps, TourSheetRef } from '@/components/tour-sheet';

/** Web version of the shared map sheet: pointer, wheel and keyboard friendly. */
export function TourSheet({
  ref, map, label, summary, children, footer, contentKey, hideContentWhenCompact = false, hidden = false,
}: TourSheetProps) {
  const colors = useTheme();
  const reduced = useMotionPreference();
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(700);
  const [sheet, setSheet] = useState(350);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; y: number; start: number; lastY: number; time: number; velocity: number } | null>(null);
  const spring = useRef(new Animated.Value(0)).current;
  useEffect(() => () => spring.stopAnimation(), [spring, reduced, height]);
  const moved = useRef(false);
  const measured = useRef(false);
  const max = Math.max(240, height - 44);
  const peek = Math.min(270, max);
  const middle = Math.min(350, Math.round(height * 0.52));
  const bounded = (value: number) => Math.max(peek, Math.min(max, value));
  useEffect(() => {
    if (!root.current) return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0].contentRect.height;
      setHeight(next);
      if (!measured.current) {
        setSheet(Math.min(350, Math.round(next * 0.52)));
        measured.current = true;
      } else setSheet((old) => Math.max(Math.min(270, next - 44), Math.min(next - 44, old)));
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const expanded = sheet > middle + 30;
  const compact = sheet < middle - 30;
  const contentHidden = compact && hideContentWhenCompact;
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [contentKey]);
  const settle = (target: number, velocity = 0) => {
    spring.stopAnimation();
    if (reduced) return setSheet(target);
    spring.setValue(sheet);
    const listener = spring.addListener(({ value }) => setSheet(bounded(value)));
    Animated.spring(spring, {
      toValue: target, velocity, stiffness: 340, damping: 37, mass: 1,
      overshootClamping: true, useNativeDriver: false,
    }).start(() => spring.removeListener(listener));
  };
  useImperativeHandle(ref, () => ({
    moveTo: (position) => settle(position === 'full' ? max : position === 'peek' ? peek : middle),
  }));
  const stop = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    const current = drag.current;
    const velocity = event.type === 'pointercancel' || event.timeStamp - current.time > 80 ? 0 : current.velocity;
    const projected = sheet + velocity * 0.12;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    if (!moved.current) return;
    settle([peek, middle, max].reduce(
      (best, value) => (Math.abs(value - projected) < Math.abs(best - projected) ? value : best),
      middle,
    ), velocity);
  };
  return (
    <div
      ref={root}
      data-testid="tour-map-sheet"
      style={{
        flex: '1 1 0', minHeight: 0, width: '100%', position: 'relative', overflow: 'hidden',
        background: colors.fill('#e7eddc'), fontFamily: 'system-ui,sans-serif', color: colors.buddy.titleText,
      }}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
        {map({ sheetHeight: middle })}
      </div>
      <section
        aria-label="Tour und Stationen"
        data-testid="tour-bottom-sheet"
        style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          // Let the controls and bottom safe area determine the minimum collapsed height.
          height: contentHidden ? 'auto' : bounded(sheet),
          // Long summaries, e.g. with a warning, grow the sheet instead of pushing the actions out.
          minHeight: contentHidden ? bounded(sheet) : 'min-content', maxHeight: '100%',
          background: colors.fill('#fff'), borderRadius: '28px 28px 0 0', boxShadow: '0 -5px 25px #243e2526',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          visibility: hidden ? 'hidden' : undefined,
        }}>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Höhe der Touren-Details"
          aria-orientation="vertical"
          aria-valuemin={Math.round(peek)}
          aria-valuemax={Math.round(max)}
          aria-valuenow={Math.round(sheet)}
          aria-valuetext={expanded ? 'Details aufgeklappt' : 'Kartenvorschau mit Tour'}
          data-testid="tour-sheet-handle"
          style={{
            flexShrink: 0, padding: '12px 22px 8px', touchAction: 'none',
            cursor: dragging ? 'grabbing' : 'grab', userSelect: 'none', outlineOffset: -4,
          }}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            spring.stopAnimation();
            moved.current = false;
            drag.current = {
              id: event.pointerId, y: event.clientY, start: sheet,
              lastY: event.clientY, time: event.timeStamp, velocity: 0,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (!current || current.id !== event.pointerId) return;
            event.preventDefault();
            if (Math.abs(event.clientY - current.y) > 4) moved.current = true;
            const elapsed = event.timeStamp - current.time;
            if (elapsed > 0) current.velocity = (current.lastY - event.clientY) * 1000 / elapsed;
            current.lastY = event.clientY;
            current.time = event.timeStamp;
            setSheet(bounded(current.start + current.y - event.clientY));
          }}
          onPointerUp={stop}
          onPointerCancel={stop}
          onLostPointerCapture={() => {
            drag.current = null;
            setDragging(false);
          }}
          onClick={() => {
            if (!moved.current) settle(sheet < max - 30 ? max : middle);
          }}
          onKeyDown={(event) => {
            if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' '].includes(event.key)) return;
            event.preventDefault();
            spring.stopAnimation();
            setSheet((old) => {
              if (event.key === 'Home') return peek;
              if (event.key === 'End') return max;
              if (event.key === 'ArrowDown') return bounded(old - 100);
              if (event.key === 'ArrowUp') return bounded(old + 100);
              return old < max - 30 ? max : middle;
            });
          }}>
          <div style={{ width: 42, height: 4, borderRadius: 4, background: colors.line('#c7d2c3'), margin: '0 auto 9px' }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
            <span style={{ fontWeight: 700, color: colors.buddy.link }}>{label}</span>
            <span style={{ color: colors.buddy.hint }}>Tour & Stationen {expanded ? '⌄' : '⌃'}</span>
          </div>
        </div>
        <div data-testid="tour-sheet-summary" style={{ flexShrink: 0, padding: '0 22px' }}><View>{summary(compact)}</View></div>
        <div
          ref={content}
          hidden={contentHidden}
          data-testid="tour-sheet-content"
          style={{
            overflowY: 'auto', overscrollBehavior: 'contain', minHeight: 0, flex: '1 1 0px',
            padding: '0 22px 18px', touchAction: 'pan-y',
          }}>
          <View>{children}</View>
        </div>
        <footer
          style={{
            flexShrink: 0, padding: '10px 22px max(12px, env(safe-area-inset-bottom))',
            borderTop: `1px solid ${colors.buddy.border}`, background: colors.fill('#fff'),
            display: 'flex', flexDirection: 'column', gap: 6,
          }}>
          {footer(compact)}
        </footer>
      </section>
    </div>
  );
}

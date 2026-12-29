import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { StepSliderHeader } from '@/components/step-slider-header';
import { usePlannerColors } from '@/components/tour-planner-ui';
import {
  nearestStepIndex,
  sliderPosition,
  SLIDER_HEIGHT,
  SLIDER_THUMB,
  type StepSliderProps,
} from '@/lib/step-slider';

/**
 * The invisible range input serves keyboards and screen readers. Pointers use the drawn
 * slider instead, because browsers disagree on dragging and tapping a range input.
 */
export function StepSlider({ label, value, values, format, onChange, testID }: StepSliderProps) {
  const planner = usePlannerColors();
  const last = values.length - 1;
  const index = nearestStepIndex(values, value);
  const input = useRef<HTMLInputElement>(null);
  const gesture = useRef<{ pointer: number; x: number; y: number; moving: boolean } | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [focusVisible, setFocusVisible] = useState(false);
  const position = drag ?? index / last;
  const moveTo = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const next = sliderPosition(event.clientX - bounds.left, bounds.width);
    const step = Math.round(next * last);
    if (step !== index) onChange(values[step]);
    return next;
  };
  const stop = () => {
    gesture.current = null;
    setDrag(null);
  };
  const centre = `calc(${SLIDER_THUMB / 2}px + ${position} * (100% - ${SLIDER_THUMB}px))`;
  const track = { position: 'absolute', left: 0, top: SLIDER_HEIGHT / 2 - 3, height: 6, borderRadius: 3 } as const;
  return (
    <View>
      <View aria-hidden>
        <StepSliderHeader label={label} value={format(value)} />
      </View>
      <div
        style={{
          position: 'relative', height: SLIDER_HEIGHT, cursor: 'pointer', userSelect: 'none',
          // Vertical swipes keep scrolling the page.
          touchAction: 'pan-y',
        }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          input.current?.focus({ preventScroll: true });
          setFocusVisible(false);
          const moving = event.pointerType === 'mouse';
          gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moving };
          if (moving) setDrag(moveTo(event));
        }}
        onPointerMove={(event) => {
          const current = gesture.current;
          if (current?.pointer !== event.pointerId) return;
          if (!current.moving && Math.abs(event.clientX - current.x) < 6) return;
          current.moving = true;
          setDrag(moveTo(event));
        }}
        onPointerUp={(event) => {
          const current = gesture.current;
          if (current?.pointer !== event.pointerId) return;
          // A tap jumps to its place; a vertical swipe on a page without scrolling does not.
          if (!current.moving && Math.abs(event.clientY - current.y) <= 10) moveTo(event);
          stop();
        }}
        onPointerCancel={stop}
        onLostPointerCapture={stop}>
        <input
          ref={input}
          type="range"
          data-testid={testID}
          min={0}
          max={last}
          step={1}
          value={index}
          aria-label={label}
          aria-valuetext={format(value)}
          onChange={(event) => onChange(values[Number(event.target.value)])}
          onKeyDown={() => setFocusVisible(true)}
          onFocus={(event) => setFocusVisible(event.target.matches(':focus-visible'))}
          onBlur={() => setFocusVisible(false)}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, pointerEvents: 'none' }}
        />
        <div style={{ ...track, right: 0, backgroundColor: planner.inputBorder }} />
        <div style={{ ...track, width: centre, backgroundColor: planner.button }} />
        <div
          style={{
            position: 'absolute', left: centre, top: (SLIDER_HEIGHT - SLIDER_THUMB) / 2,
            width: SLIDER_THUMB, height: SLIDER_THUMB, marginLeft: -SLIDER_THUMB / 2, boxSizing: 'border-box',
            borderRadius: '50%', border: `3px solid ${planner.surface}`, backgroundColor: planner.button,
            outline: focusVisible ? `2px solid ${planner.accent}` : undefined, outlineOffset: 1,
          }}
        />
      </div>
    </View>
  );
}

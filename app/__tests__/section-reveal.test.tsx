import { act, render } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, Animated, View } from 'react-native';

import { RevealedSection, useSectionReveal } from '@/components/section-reveal';
import { MotionPreference } from '@/hooks/motion-preference';

const scrollTo = jest.fn();
const rect = (y: number, height: number) => ({
  measureInWindow: (callback: (...values: number[]) => void) => callback(0, y, 390, height),
});
const contentRef = { current: rect(0, 1400) as never };
const scrollRef = { current: { ...rect(0, 600), scrollTo } as never };
let reveal: ReturnType<typeof useSectionReveal>;

function Harness() {
  const current = useSectionReveal({ contentRef, scrollRef, bottomPadding: 24 });
  React.useLayoutEffect(() => { reveal = current; });
  return <RevealedSection reveal={current}><View /></RevealedSection>;
}

const value = (animated: Animated.Value) => (animated as unknown as { __getValue(): number }).__getValue();
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const timing = Animated.timing;
beforeEach(() => {
  jest.useFakeTimers();
  scrollTo.mockClear();
  jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
  // Jest's native driver finishes at once; the JS driver keeps the real durations.
  jest.spyOn(Animated, 'timing').mockImplementation((animated, config) => timing(animated, { ...config, useNativeDriver: false }));
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function start(y: number, reduced = false) {
  await render(<MotionPreference.Provider value={reduced}><Harness /></MotionPreference.Provider>);
  (reveal.sectionRef as { current: unknown }).current = rect(y, 200);
  await act(async () => { void reveal.reveal(); });
}

test('a section outside the screen is scrolled in below the tabs, pulses and calms down', async () => {
  await start(700);
  await wait(50);
  expect(scrollTo).toHaveBeenCalledWith({ y: 624, animated: true });
  await wait(560);
  expect(value(reveal.scale)).toBeGreaterThan(1.02);
  expect(value(reveal.outline)).toBe(1);
  await wait(3000);
  expect(value(reveal.scale)).toBe(1);
  expect(value(reveal.outline)).toBe(0);
});

test('reduced motion only outlines the section for a moment', async () => {
  await start(700, true);
  await wait(50);
  expect(scrollTo).toHaveBeenCalledWith({ y: 624, animated: false });
  await wait(200);
  expect(value(reveal.scale)).toBe(1);
  expect(value(reveal.outline)).toBe(1);
  await wait(2500);
  expect(value(reveal.outline)).toBe(0);
});

test('a visible section stays in place and scrolling by hand ends the pulse', async () => {
  await start(300);
  await wait(200);
  expect(scrollTo).not.toHaveBeenCalled();
  expect(value(reveal.outline)).toBeGreaterThan(0);
  await act(async () => reveal.cancel());
  await wait(1000);
  expect(value(reveal.outline)).toBe(0);
  expect(value(reveal.scale)).toBe(1);
});

test('an earlier pulse does not end a newer one', async () => {
  await start(300);
  await wait(1200);
  await act(async () => { void reveal.reveal(); });
  // The first run would have faded out by now.
  await wait(1500);
  expect(value(reveal.outline)).toBe(1);
  await wait(1500);
  expect(value(reveal.outline)).toBe(0);
});

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureDetector, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SwipePagerPages, useSwipePager } from '@/components/swipe-pager';

// Execute both sides of the worklet bridge before the next gesture or assertion. Tests can hold
// calls to the JS thread back, like a busy JS thread on a device.
const mockJsThread = { hold: false, queue: [] as (() => void)[] };
jest.mock('react-native-worklets', () => {
  const run = (callback: (...args: unknown[]) => unknown, ...args: unknown[]) => callback(...args);
  return {
    ...jest.requireActual('react-native-worklets'),
    scheduleOnUI: run,
    scheduleOnRN: (callback: (...args: unknown[]) => unknown, ...args: unknown[]) =>
      mockJsThread.hold ? mockJsThread.queue.push(() => callback(...args)) : callback(...args),
  };
});

// Settle animations finish only when the test says so; a newer animation interrupts older ones.
const mockAnimations: { toValue: number; callback?: (finished: boolean) => void }[] = [];
// When set, a new animation reports this value as its current position, as if it had just started.
const mockInFlight: { at: number | null } = { at: null };
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock');
  const { useRef } = require('react');
  return {
    ...mock,
    useReducedMotion: () => false,
    useSharedValue: (init: unknown) => {
      const value = useRef(null);
      if (!value.current) {
        const shared = mock.useSharedValue(init);
        // The height list is written from the JS thread; on native that write lands later.
        value.current = Array.isArray(init)
          ? { get: () => shared.get(), set: (next: unknown) => queueMicrotask(() => shared.set(next)) }
          : shared;
      }
      return value.current;
    },
    withTiming: (toValue: number, _config: unknown, callback?: (finished: boolean) => void) => {
      mockAnimations.push({ toValue, callback });
      return mockInFlight.at ?? toValue;
    },
  };
});

const onIndexChange = jest.fn();

function Pager() {
  const [index, setIndex] = useState(0);
  const [tick, setTick] = useState(0);
  const pager = useSwipePager({
    count: 3,
    index,
    onIndexChange: (next) => {
      onIndexChange(next);
      setIndex(next);
    },
    testID: 'pager',
  });
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => pager.goTo(0)}>
        <Text>Zur ersten</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => pager.goTo(2)}>
        <Text>Zur dritten</Text>
      </Pressable>
      {/* Re-render on demand: the mocked animated styles are only evaluated on render. */}
      <Pressable accessibilityRole="button" onPress={() => setTick(tick + 1)}>
        <Text>Neu zeichnen</Text>
      </Pressable>
      <GestureDetector gesture={pager.gesture}>
        <SwipePagerPages
        index={index}
        pages={['Erste', 'Zweite', 'Dritte'].map((label) => (
          <Text key={label}>{label}</Text>
        ))}
        position={pager.position}
        style={{ width: 400 }}
        width={pager.width}
        />
      </GestureDetector>
    </>
  );
}

function host(label: string, matches: (props: Record<string, unknown>) => boolean) {
  let node = screen.getByText(label, { includeHiddenElements: true }).parent;
  while (node && !(typeof node.type === 'string' && matches(node.props))) node = node.parent;
  return node!;
}

const clip = () =>
  host('Erste', (props) => StyleSheet.flatten(props.style as StyleProp<ViewStyle>)?.overflow === 'hidden');
const page = (label: string) => host(label, (props) => props.importantForAccessibility !== undefined);
const hidden = (label: string) => page(label).props.importantForAccessibility === 'no-hide-descendants';

async function renderPager() {
  mockAnimations.length = 0;
  await render(<Pager />);
  await fireEvent(clip(), 'layout', { nativeEvent: { layout: { width: 400, height: 300 } } });
  for (const [index, height] of [100, 300, 200].entries()) {
    await fireEvent(page(['Erste', 'Zweite', 'Dritte'][index]), 'layout', {
      nativeEvent: { layout: { width: 400, height } },
    });
  }
  await act(async () => {});
}

function swipe(points: number[], velocityX = 0) {
  fireGestureHandler(getByGestureTestId('pager'), [
    { state: State.BEGAN, translationX: 0, translationY: 0 },
    ...points.map((translationX) => ({ state: State.ACTIVE, translationX, translationY: 0, velocityX: 0 })),
    { state: State.END, translationX: points[points.length - 1], translationY: 0, velocityX },
  ]);
}

async function finishAnimations() {
  await act(async () => {
    const running = mockAnimations.splice(0);
    running.forEach(({ callback }, index) => callback?.(index === running.length - 1));
  });
}

beforeEach(() => {
  onIndexChange.mockClear();
  mockInFlight.at = null;
  mockJsThread.hold = false;
  mockJsThread.queue.length = 0;
});

it('moves to the next page once the swipe passes the middle', async () => {
  await renderPager();
  await act(async () => swipe([-40, -120, -240]));
  await finishAnimations();
  expect(onIndexChange).toHaveBeenCalledWith(1);
  expect(hidden('Erste')).toBe(true);
  expect(hidden('Zweite')).toBe(false);
});

it('treats exactly half a page the same in both directions', async () => {
  await renderPager();
  await act(async () => swipe([-100, -200]));
  await finishAnimations();
  expect(onIndexChange).toHaveBeenLastCalledWith(1);
  await act(async () => swipe([100, 200]));
  await finishAnimations();
  expect(onIndexChange).toHaveBeenLastCalledWith(0);
});

it('springs back after a short, slow swipe', async () => {
  await renderPager();
  await act(async () => swipe([-40, -120]));
  await finishAnimations();
  expect(onIndexChange).not.toHaveBeenCalled();
});

it('switches on a short flick and moves at most one page', async () => {
  await renderPager();
  await act(async () => swipe([-60], -900));
  await finishAnimations();
  expect(onIndexChange).toHaveBeenLastCalledWith(1);
  await act(async () => swipe([-200, -500, -900]));
  await finishAnimations();
  expect(onIndexChange).toHaveBeenLastCalledWith(2);
  expect(onIndexChange).toHaveBeenCalledTimes(2);
});

it('does not move before the first page', async () => {
  await renderPager();
  await act(async () => swipe([120, 300], 900));
  await finishAnimations();
  expect(onIndexChange).not.toHaveBeenCalled();
  expect(hidden('Erste')).toBe(false);
});

it('keeps the chosen page when a vertical scroll starts during the settle animation', async () => {
  await renderPager();
  await act(async () => swipe([-120, -240]));
  // The touch turns into a vertical scroll before the pan activates.
  await act(async () =>
    fireGestureHandler(getByGestureTestId('pager'), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.FAILED, translationX: 0, translationY: 40 },
    ]),
  );
  expect(mockAnimations.at(-1)?.toValue).toBe(1);
  await finishAnimations();
  expect(onIndexChange).toHaveBeenCalledWith(1);
  expect(onIndexChange).not.toHaveBeenCalledWith(0);
});

it('lets a tap retarget a swipe that is still settling', async () => {
  await renderPager();
  await act(async () => swipe([-120, -240]));
  await fireEvent.press(screen.getByText('Zur ersten'));
  expect(mockAnimations.at(-1)?.toValue).toBe(0);
  await finishAnimations();
  expect(onIndexChange).not.toHaveBeenCalled();
  expect(hidden('Erste')).toBe(false);
});

async function clipHeight() {
  // Let pending height writes land, then re-render to evaluate the animated style.
  await act(async () => {});
  await fireEvent.press(screen.getByText('Neu zeichnen'));
  return StyleSheet.flatten(clip().props.style as StyleProp<ViewStyle>)?.height;
}

it('keeps every page height when layout events arrive in one batch', async () => {
  await renderPager();
  expect(await clipHeight()).toBe(100);
  await act(async () => swipe([-120, -240]));
  await finishAnimations();
  expect(await clipHeight()).toBe(300);
  await act(async () => swipe([-120, -240]));
  await finishAnimations();
  expect(await clipHeight()).toBe(200);
});

it('follows later content height changes', async () => {
  await renderPager();
  await fireEvent(page('Erste'), 'layout', { nativeEvent: { layout: { width: 400, height: 180 } } });
  expect(await clipHeight()).toBe(180);
});

it('ignores a queued swipe commit once a tap has chosen another page', async () => {
  await renderPager();
  mockJsThread.hold = true;
  await act(async () => swipe([-120, -240]));
  // The swipe animation ends on the UI thread; its commit waits for the JS thread.
  await finishAnimations();
  expect(mockJsThread.queue).toHaveLength(1);
  await fireEvent.press(screen.getByText('Zur ersten'));
  mockJsThread.hold = false;
  await act(async () => mockJsThread.queue.splice(0).forEach((run) => run()));
  expect(mockAnimations.at(-1)?.toValue).toBe(0);
  await finishAnimations();
  expect(onIndexChange).not.toHaveBeenCalled();
  expect(hidden('Erste')).toBe(false);
});

it('springs back when a flick goes against the drag', async () => {
  await renderPager();
  await act(async () => swipe([-120, -240]));
  await finishAnimations();
  expect(onIndexChange).toHaveBeenLastCalledWith(1);
  // Drag towards page 2, change your mind and flick back, releasing short of the middle.
  await act(async () => swipe([-150, -80], 600));
  expect(mockAnimations.at(-1)?.toValue).toBe(1);
  await finishAnimations();
  expect(onIndexChange).toHaveBeenCalledTimes(1);
  expect(hidden('Zweite')).toBe(false);
});

it('measures a swipe from the page it picked up during a tap animation', async () => {
  await renderPager();
  // Tap the third tab and catch the animation right after it left the first page.
  mockInFlight.at = 0.15;
  await fireEvent.press(screen.getByText('Zur dritten'));
  mockInFlight.at = null;
  await act(async () => swipe([20, 40]));
  expect(mockAnimations.at(-1)?.toValue).toBe(0);
  await finishAnimations();
  expect(onIndexChange).not.toHaveBeenCalled();
  expect(hidden('Erste')).toBe(false);
});

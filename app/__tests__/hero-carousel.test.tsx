import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, AppState, StyleSheet, Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { HERO_AUTO_ADVANCE_MS, HeroCarousel, listenToWheel, type HeroCarouselMemory } from '@/components/hero-carousel';

let mockFocused = true;
jest.mock('expo-router/react-navigation', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(() => mockFocused ? effect() : undefined, [effect, mockFocused]),
}));
jest.mock('react-native-worklets', () => {
  const run = (callback: (...args: unknown[]) => unknown, ...args: unknown[]) => { callback(...args); };
  return { ...jest.requireActual('react-native-worklets'), scheduleOnUI: run, scheduleOnRN: run };
});
// Springs stay where they started until the test ends them.
const mockSprings: { toValue: number; finish?: (finished: boolean) => void }[] = [];
let mockSpringAt: number | null = null;
const mockWritten: unknown[] = [];
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock');
  const { useRef } = require('react');
  return {
    ...mock,
    useSharedValue: (init: unknown) => {
      const value = useRef(null);
      if (!value.current) {
        const shared = mock.useSharedValue(init);
        value.current = { get: () => shared.get(), set: (next: unknown) => { mockWritten.push(next); shared.set(next); } };
      }
      return value.current;
    },
    withTiming: (toValue: number) => toValue,
    withSpring: (toValue: number, _config: unknown, finish?: (finished: boolean) => void) => {
      mockSprings.push({ toValue, finish });
      return mockSpringAt ?? 0;
    },
  };
});

const slide = (label: string) => ({ key: label, label, tone: 'light' as const, content: <Text>{label}</Text> });
const slides = ['Fortschritt', 'Sammelziel'].map(slide);
let memory: { current: HeroCarouselMemory };
let visible = true;
const isVisible = () => visible;

const carousel = (props: Partial<React.ComponentProps<typeof HeroCarousel>> = {}) =>
  <HeroCarousel bleed={20} isVisible={isVisible} memory={memory} reducedMotion={false} slides={slides} {...props} />;
async function open(props?: Partial<React.ComponentProps<typeof HeroCarousel>>) {
  await render(carousel(props));
  await fireEvent(screen.getByTestId('hero-carousel'), 'layout', { nativeEvent: { layout: { width: 400 } } });
}
const wait = (time = HERO_AUTO_ADVANCE_MS) => act(async () => { jest.advanceTimersByTime(time); });
const dot = (position: number) => screen.getByLabelText(new RegExp(`Karte ${position} von`));
const swipe = (translationX: number, velocityX = 0, end: State = State.END, lastUpdate = translationX) => act(async () => {
  fireGestureHandler(getByGestureTestId('hero-carousel-swipe'), [
    { state: State.BEGAN, translationX: 0 },
    { state: State.ACTIVE, translationX: 0 },
    { state: State.ACTIVE, translationX: lastUpdate },
    { state: end, translationX, velocityX },
  ]);
});
const land = () => act(async () => { mockSprings.at(-1)?.finish?.(true); });
/** Shared values do not render on their own in Jest. */
async function layerOf(label: string, props?: Parameters<typeof carousel>[0]) {
  await screen.rerender(carousel(props));
  let node = screen.getByText(label, { includeHiddenElements: true }).parent;
  while (node && StyleSheet.flatten(node.props.style)?.zIndex === undefined) node = node.parent;
  return { ...StyleSheet.flatten(node?.props.style), pointerEvents: node?.props.pointerEvents };
}

beforeEach(() => {
  jest.useFakeTimers();
  mockSprings.length = 0;
  mockSpringAt = null;
  mockWritten.length = 0;
  memory = { current: { index: 0, isAutomatic: true } };
  visible = true;
  mockFocused = true;
  AppState.currentState = 'active';
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it('shows the next card with its content behind the front one', async () => {
  await open();
  expect(await layerOf('Fortschritt')).toMatchObject({ zIndex: 2, opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] });
  expect(await layerOf('Sammelziel')).toMatchObject({ zIndex: 1, opacity: 1, transform: [{ translateX: 0 }, { translateY: -8 }, { scale: 0.92 }] });
});

it('follows the finger', async () => {
  await open();
  await swipe(-140);
  // Share of the width, written before the finger lifts and the spring takes over.
  expect(mockWritten).toContain(-0.35);
});

it('brings the card behind forward while the front one leaves', async () => {
  await open();
  mockSpringAt = -0.35;
  await swipe(-160);
  expect((await layerOf('Fortschritt')).transform).toEqual([{ translateX: -140 }, { translateY: 0 }, { scale: 1 }]);
  const [, lift, scale] = (await layerOf('Sammelziel')).transform as [object, { translateY: number }, { scale: number }];
  expect(lift.translateY).toBeCloseTo(-4);
  expect(scale.scale).toBeCloseTo(0.96);
});

it.each([['left', -160, -1], ['right', 160, 1]])('puts the card swiped to the %s to the back of the stack', async (_, distance, side) => {
  await open();
  await swipe(distance);
  expect(mockSprings).toEqual([expect.objectContaining({ toValue: side })]);
  expect(dot(2)).toBeSelected();
  await land();
  expect((await layerOf('Sammelziel')).zIndex).toBe(2);
  expect((await layerOf('Fortschritt')).zIndex).toBe(1);
  await swipe(distance);
  await land();
  expect(dot(1)).toBeSelected();
  expect((await layerOf('Fortschritt')).zIndex).toBe(2);
  expect(memory.current).toEqual({ index: 0, isAutomatic: false });
});

it.each([
  ['a short swipe', -100, 0, State.END],
  ['a flick back', -200, 900, State.END],
  ['an interrupted swipe', -300, 0, State.CANCELLED],
])('returns the card after %s', async (_, distance, velocity, end) => {
  await open();
  await swipe(distance, velocity, end);
  expect(mockSprings).toEqual([expect.objectContaining({ toValue: 0 })]);
  expect(dot(1)).toBeSelected();
  expect((await layerOf('Fortschritt')).zIndex).toBe(2);
});

it('turns the card after a short flick', async () => {
  await open();
  await swipe(-40, -900);
  expect(dot(2)).toBeSelected();
});

it('counts the way of the last touch, which Android reports without an update', async () => {
  await open();
  await swipe(-45, -900, State.END, -18);
  expect(dot(2)).toBeSelected();
});

it('lets no tap through to a card before it has arrived', async () => {
  await open();
  const touches = async () => [(await layerOf('Fortschritt')).pointerEvents, (await layerOf('Sammelziel')).pointerEvents];
  expect(await touches()).toEqual(['auto', 'none']);
  await wait();
  expect(dot(2)).toBeSelected();
  expect(await touches()).toEqual(['none', 'none']);
  await land();
  expect(await touches()).toEqual(['none', 'auto']);
});

it('ignores changes from elsewhere while the finger moves the card', async () => {
  await open();
  const gesture = getByGestureTestId('hero-carousel-swipe') as unknown as { handlers: { onStart: (event: object) => void; onFinalize: (event: object, success: boolean) => void } };
  await act(async () => { gesture.handlers.onStart({ translationX: 0 }); });
  await fireEvent.press(dot(2));
  expect(mockSprings).toHaveLength(0);
  await act(async () => { gesture.handlers.onFinalize({ translationX: 10, velocityX: 0 }, true); });
  expect(dot(1)).toBeSelected();
  await fireEvent.press(dot(2));
  expect(mockSprings.at(-1)?.toValue).toBe(-1);
});

it('finishes the change when the next swipe starts before the card has left', async () => {
  await open();
  mockSpringAt = -0.8;
  await swipe(-160);
  await swipe(-160);
  expect(dot(1)).toBeSelected();
});

it('catches a card that has hardly left', async () => {
  await open();
  mockSpringAt = -0.2;
  await swipe(-160);
  expect(dot(2)).toBeSelected();
  await swipe(20);
  expect(mockSprings.at(-1)?.toValue).toBe(0);
  expect(dot(1)).toBeSelected();
});

it('shows the previous one of several cards behind a swipe to the right', async () => {
  const props = { slides: [...slides, slide('Dritte')] };
  await open(props);
  expect((await layerOf('Sammelziel', props)).zIndex).toBe(1);
  mockSpringAt = 0.4;
  await swipe(160);
  expect((await layerOf('Dritte', props)).zIndex).toBe(1);
  expect((await layerOf('Sammelziel', props)).opacity).toBe(0);
  await land();
  expect(dot(3)).toBeSelected();
  // A dot brings its card to the back first, wherever it is in the order.
  await fireEvent.press(dot(2));
  expect((await layerOf('Sammelziel', props)).zIndex).toBe(1);
});

it('changes the card on its own and moves on from the last to the first one', async () => {
  await open();
  await wait();
  expect(dot(2)).toBeSelected();
  await land();
  await wait();
  expect(dot(1)).toBeSelected();
  expect(mockSprings.map(spring => spring.toValue)).toEqual([-1, -1]);
  expect(memory.current).toEqual({ index: 0, isAutomatic: true });
});

it('hides the card behind from screen readers', async () => {
  await open();
  expect(screen.getByText('Fortschritt')).toBeTruthy();
  expect(screen.queryByText('Sammelziel')).toBeNull();
  await fireEvent.press(dot(2));
  expect(screen.getByText('Sammelziel')).toBeTruthy();
  expect(screen.queryByText('Fortschritt')).toBeNull();
});

it.each([
  ['a swipe', () => swipe(-160)],
  ['a swipe that was given up', () => swipe(-30)],
  ['a dot', () => fireEvent.press(dot(2))],
])('stays on the chosen card after %s, even when shown again', async (_, choose) => {
  await open();
  await choose();
  const { index } = memory.current;
  await land();
  await wait();
  expect(dot(index + 1)).toBeSelected();
  await screen.unmount();
  await open();
  await wait();
  expect(dot(index + 1)).toBeSelected();
  expect(memory.current).toEqual({ index, isAutomatic: false });
});

it('does not move while a finger rests on the card', async () => {
  await open();
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchStart');
  await wait();
  await wait();
  expect(dot(1)).toBeSelected();
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchEnd');
  await wait();
  expect(dot(2)).toBeSelected();
});

it('waits again after a touch', async () => {
  await open();
  await wait(HERO_AUTO_ADVANCE_MS - 100);
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchStart');
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchEnd');
  await wait(HERO_AUTO_ADVANCE_MS - 100);
  expect(dot(1)).toBeSelected();
});

it('does not move with reduced motion, a screen reader, out of view, in the background or with one card', async () => {
  const expectStill = async (props?: Parameters<typeof open>[0]) => {
    await open(props);
    await wait();
    expect(memory.current.index).toBe(0);
    expect(mockSprings).toHaveLength(0);
    await screen.unmount();
  };
  await expectStill({ reducedMotion: true });
  await expectStill({ slides: slides.slice(0, 1) });
  visible = false;
  await expectStill();
  visible = true;
  AppState.currentState = 'background';
  await expectStill();
  AppState.currentState = 'active';
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  await expectStill();
});

it('changes at once with reduced motion', async () => {
  await open({ reducedMotion: true });
  await swipe(-160);
  expect(mockSprings).toHaveLength(0);
  expect((await layerOf('Sammelziel', { reducedMotion: true })).zIndex).toBe(2);
});

it('shows no dots for a single card', async () => {
  await open({ slides: slides.slice(0, 1) });
  expect(screen.queryByLabelText(/Karte 1/)).toBeNull();
});

it('returns to the chosen card after a while with a single card', async () => {
  memory.current = { index: 1, isAutomatic: false };
  await open({ slides: slides.slice(0, 1) });
  expect((await layerOf('Fortschritt', { slides: slides.slice(0, 1) })).zIndex).toBe(2);
  await screen.rerender(carousel());
  expect(dot(2)).toBeSelected();
  expect((await layerOf('Sammelziel')).zIndex).toBe(2);
});

it('continues after leaving the screen swallowed the end of a touch', async () => {
  await open();
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchStart');
  mockFocused = false;
  await screen.rerender(carousel());
  await wait();
  mockFocused = true;
  await screen.rerender(carousel());
  await wait();
  expect(dot(2)).toBeSelected();
});

it('turns one card per sideways trackpad gesture on the web', () => {
  let handleWheel: (event: object) => void = () => {};
  const node = { addEventListener: (_: string, handler: typeof handleWheel) => { handleWheel = handler; }, removeEventListener: jest.fn() };
  const turn = jest.fn();
  const preventDefault = jest.fn();
  const wheel = (deltaX: number, deltaY = 0) => handleWheel({ deltaX, deltaY, preventDefault });
  const stop = listenToWheel(node as never, turn);
  // Vertical scrolling stays with the list.
  wheel(10, 60);
  expect(preventDefault).not.toHaveBeenCalled();
  for (let i = 0; i < 6; i++) wheel(30);
  expect(preventDefault).toHaveBeenCalledTimes(6);
  expect(turn.mock.calls).toEqual([[1]]);
  jest.advanceTimersByTime(200);
  for (let i = 0; i < 3; i++) wheel(-30);
  expect(turn.mock.calls).toEqual([[1], [-1]]);
  stop();
  expect(node.removeEventListener).toHaveBeenCalled();
});

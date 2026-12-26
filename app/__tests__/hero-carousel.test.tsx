import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, AppState, Platform, ScrollView, Text } from 'react-native';

import { HERO_AUTO_ADVANCE_MS, HeroCarousel, type HeroCarouselMemory } from '@/components/hero-carousel';

let mockFocused = true;
jest.mock('expo-router/react-navigation', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(() => mockFocused ? effect() : undefined, [effect, mockFocused]),
}));

const slides = ['Fortschritt', 'Sammelziel'].map(label => ({ key: label, label, tone: 'light' as const, content: <Text>{label}</Text> }));
let memory: { current: HeroCarouselMemory };
let visible = true;
const isVisible = () => visible;

async function open(props: Partial<React.ComponentProps<typeof HeroCarousel>> = {}) {
  await render(<HeroCarousel bleed={20} isVisible={isVisible} memory={memory} reducedMotion={false} slides={slides} {...props} />);
  await fireEvent(screen.getByTestId('hero-carousel'), 'layout', { nativeEvent: { layout: { width: 390 } } });
  // The scroll view reports the move to the remembered card.
  if (scroll.mock.lastCall) await scrollTo(scroll.mock.lastCall[0].x);
}
// Pages of the circle: copy of card 2, card 1, card 2, copy of card 1.
const PAGES = { copyOfLast: 0, first: 390, last: 780, copyOfFirst: 1170 };
const scrollTo = (x: number, width = 390) => fireEvent.scroll(screen.getByTestId('hero-carousel'), { nativeEvent: { contentOffset: { x }, layoutMeasurement: { width } } });
const wait = () => act(async () => { jest.advanceTimersByTime(HERO_AUTO_ADVANCE_MS); });
const dot = (position: number) => screen.getByLabelText(new RegExp(`Karte ${position} von 2`));

let scroll: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  memory = { current: { index: 0, isAutomatic: true } };
  visible = true;
  mockFocused = true;
  AppState.currentState = 'active';
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  scroll = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it('changes the card on its own and moves on from the last to the first one', async () => {
  await open();
  await wait();
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.last, animated: true });
  // Positions on the way are neither a swipe nor a change back.
  for (const x of [400, 580, 600, PAGES.last]) {
    await scrollTo(x);
    expect(dot(2)).toBeSelected();
  }
  expect(dot(2)).toBeSelected();
  await wait();
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.copyOfFirst, animated: true });
  for (const x of [900, 1000]) await scrollTo(x);
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.copyOfFirst, animated: true });
  await scrollTo(PAGES.copyOfFirst);
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.first, animated: false });
  await scrollTo(PAGES.first);
  expect(dot(1)).toBeSelected();
  expect(memory.current).toEqual({ index: 0, isAutomatic: true });
});

it.each([
  ['forwards', 1, PAGES.copyOfFirst, PAGES.first, 1],
  ['backwards', 0, PAGES.copyOfLast, PAGES.last, 2],
])('swipes %s in a circle', async (_, index, copy, real, position) => {
  memory.current = { index, isAutomatic: true };
  await open();
  await fireEvent(screen.getByTestId('hero-carousel'), 'scrollBeginDrag');
  scroll.mockClear();
  await scrollTo((copy + (index ? PAGES.last : PAGES.first)) / 2 + (index ? 10 : -10));
  expect(dot(position)).toBeSelected();
  // Moving on before the copy rests in view would jump visibly.
  expect(scroll).not.toHaveBeenCalled();
  await scrollTo(copy);
  expect(scroll.mock.calls).toEqual([[{ x: real, animated: false }]]);
  await scrollTo(real);
  expect(dot(position)).toBeSelected();
  expect(memory.current).toEqual({ index: position - 1, isAutomatic: false });
});

it('waits on the web until the scroll rests and no finger is down', async () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'web');
  await open();
  scroll.mockClear();
  const rest = () => act(async () => { jest.advanceTimersByTime(100); });
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchStart');
  await scrollTo(PAGES.copyOfLast);
  await rest();
  expect(scroll).not.toHaveBeenCalled();
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchEnd');
  expect(scroll).not.toHaveBeenCalled();
  await rest();
  expect(scroll.mock.calls).toEqual([[{ x: PAGES.last, animated: false }]]);
  await screen.unmount();
  platform.restore();
});

it('hides the copies from screen readers', async () => {
  await open();
  expect(screen.getAllByText('Fortschritt')).toHaveLength(1);
  expect(screen.getAllByText('Sammelziel')).toHaveLength(1);
  expect(screen.getAllByText('Fortschritt', { includeHiddenElements: true })).toHaveLength(2);
});

it.each([
  ['a drag', () => fireEvent(screen.getByTestId('hero-carousel'), 'scrollBeginDrag')],
  ['a web swipe without drag events right after opening', () => scrollTo(PAGES.last)],
  ['a web swipe right after a tap on the current dot', async () => {
    await fireEvent.press(dot(1));
    await scrollTo(PAGES.last);
    expect(dot(2)).toBeSelected();
  }],
  ['a dot', () => fireEvent.press(dot(2))],
])('stays on the chosen card after %s, even when shown again', async (_, choose) => {
  await open();
  await choose();
  scroll.mockClear();
  await wait();
  expect(scroll).not.toHaveBeenCalled();
  await screen.unmount();
  await open();
  scroll.mockClear();
  await wait();
  expect(scroll).not.toHaveBeenCalled();
});

it('keeps the tapped dot selected while the card moves', async () => {
  await open();
  await fireEvent.press(dot(2));
  await scrollTo(410);
  expect(dot(2)).toBeSelected();
  expect(memory.current.index).toBe(1);
});

it('does not move while a finger rests on the card', async () => {
  await open();
  scroll.mockClear();
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchStart');
  await wait();
  await wait();
  expect(scroll).not.toHaveBeenCalled();
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchEnd');
  await wait();
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.last, animated: true });
});

it('waits again after a touch', async () => {
  await open();
  scroll.mockClear();
  await act(async () => { jest.advanceTimersByTime(HERO_AUTO_ADVANCE_MS - 100); });
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchStart');
  await act(async () => { jest.advanceTimersByTime(HERO_AUTO_ADVANCE_MS - 100); });
  expect(scroll).not.toHaveBeenCalled();
});

it('does not move with reduced motion, a screen reader, out of view, in the background or with one card', async () => {
  const expectStill = async (props?: Parameters<typeof open>[0]) => {
    await open(props);
    scroll.mockClear();
    await wait();
    expect(scroll).not.toHaveBeenCalled();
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

it('shows neither dots nor copies for a single card', async () => {
  await open({ slides: slides.slice(0, 1) });
  expect(screen.getAllByText('Fortschritt', { includeHiddenElements: true })).toHaveLength(1);
  expect(screen.queryByLabelText(/Karte 1/)).toBeNull();
});

it('keeps the card when the window becomes wider', async () => {
  await open();
  await fireEvent.press(dot(2));
  await scrollTo(PAGES.last);
  // Browsers reset the offset before the new width is known.
  await scrollTo(0, 844);
  await fireEvent(screen.getByTestId('hero-carousel'), 'layout', { nativeEvent: { layout: { width: 844 } } });
  expect(scroll).toHaveBeenLastCalledWith({ x: 2 * 844, animated: false });
  // Native reports the old offset with the new width until the card is restored.
  await scrollTo(PAGES.last, 844);
  expect(dot(2)).toBeSelected();
});

it('returns to the chosen card after a while with a single card', async () => {
  memory.current = { index: 1, isAutomatic: false };
  const carousel = (shown: typeof slides) => <HeroCarousel bleed={20} isVisible={isVisible} memory={memory} reducedMotion={false} slides={shown} />;
  await open({ slides: slides.slice(0, 1) });
  await act(async () => { jest.advanceTimersByTime(1000); });
  await scrollTo(0);
  await screen.rerender(carousel(slides));
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.last, animated: false });
  expect(dot(2)).toBeSelected();
});

it('continues after leaving the screen swallowed the end of a touch', async () => {
  const carousel = () => <HeroCarousel bleed={20} isVisible={isVisible} memory={memory} reducedMotion={false} slides={slides} />;
  await open();
  await fireEvent(screen.getByTestId('hero-carousel'), 'touchStart');
  mockFocused = false;
  await screen.rerender(carousel());
  await wait();
  mockFocused = true;
  await screen.rerender(carousel());
  await wait();
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.last, animated: true });
});

it('restores the remembered card once Android knows the width of all cards', async () => {
  memory.current = { index: 1, isAutomatic: false };
  await open();
  // Android stopped at the end of the narrower content.
  await scrollTo(PAGES.last - 100);
  scroll.mockClear();
  await fireEvent(screen.getByTestId('hero-carousel'), 'contentSizeChange', 1560, 200);
  expect(scroll).toHaveBeenLastCalledWith({ x: PAGES.last, animated: false });
});

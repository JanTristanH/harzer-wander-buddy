import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Animated, View } from 'react-native';

import { getRevealOffset, useVisitReveal, VisitFlightLayer, VisitHighlight } from '@/components/visit-reveal';
import { MotionPreference } from '@/hooks/motion-preference';

const VIEWPORT = { x: 0, y: 0, width: 390, height: 600 };
const scrollTo = jest.fn();
let reveal: ReturnType<typeof useVisitReveal>;

function Harness({ visitIds }: { visitIds: string[] }) {
  const current = useVisitReveal({ visitIds, bottomPadding: 24 });
  React.useLayoutEffect(() => { reveal = current; });
  return (
    <View>
      {visitIds.filter(current.isRevealed).map((id) => <VisitHighlight key={id} reveal={current} showBadge />)}
      <VisitFlightLayer reveal={current} />
    </View>
  );
}

function tree(visitIds: string[], reduced = false) {
  return <MotionPreference.Provider value={reduced}><Harness visitIds={visitIds} /></MotionPreference.Provider>;
}

const rect = (x: number, y: number, width: number, height: number) => ({
  measureInWindow: (callback: (...values: number[]) => void) => callback(x, y, width, height),
});

function layout(rowY: number) {
  const refs = reveal as unknown as Record<string, { current: unknown }>;
  refs.layerRef.current = rect(0, 0, 390, 760);
  refs.buttonRef.current = rect(20, 700, 350, 48);
  refs.contentRef.current = rect(0, 0, 390, 1400);
  refs.scrollRef.current = { ...rect(0, 0, VIEWPORT.width, VIEWPORT.height), scrollTo };
  refs.rowRef.current = rect(32, rowY, 326, 16);
}

const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const highlightOpacity = () => (reveal.highlight as unknown as { __getValue(): number }).__getValue();
const flight = () => screen.queryByTestId('visit-flight', { includeHiddenElements: true });
const highlight = () => screen.queryByTestId('visit-highlight', { includeHiddenElements: true });

const timing = Animated.timing;
beforeEach(() => {
  jest.useFakeTimers();
  scrollTo.mockClear();
  // Jest's native driver finishes at once; the JS driver keeps the real durations.
  jest.spyOn(Animated, 'timing').mockImplementation((value, config) => timing(value, { ...config, useNativeDriver: false }));
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function stamp(rowY: number, reduced = false) {
  const view = await render(tree(['old'], reduced));
  await act(async () => reveal.show('new', 300));
  await view.rerender(tree(['new', 'old'], reduced));
  layout(rowY);
  return view;
}

test('a visible visit is highlighted after the flight, without scrolling', async () => {
  await stamp(400);
  await wait(200);
  expect(flight()).toBeNull();
  await wait(250);
  expect(flight()).toBeTruthy();
  expect(highlightOpacity()).toBe(0);
  await wait(1100);
  expect(flight()).toBeNull();
  expect(highlightOpacity()).toBe(1);
  expect(scrollTo).not.toHaveBeenCalled();
  await wait(3000);
  expect(highlight()).toBeNull();
});

test('a visit below the visible area is scrolled into view while the check flies', async () => {
  await stamp(900);
  await wait(450);
  expect(scrollTo).toHaveBeenCalledWith({ y: 536, animated: true });
  expect(flight()).toBeTruthy();
});

test('reduced motion jumps to the visit and highlights it without a flight', async () => {
  await stamp(900, true);
  await wait(450);
  expect(scrollTo).toHaveBeenCalledWith({ y: 536, animated: false });
  expect(flight()).toBeNull();
  expect(highlightOpacity()).toBe(1);
  await wait(3000);
  expect(highlight()).toBeNull();
});

test('a visit rolled back during the flight ends the animation', async () => {
  const view = await stamp(400);
  await wait(450);
  expect(flight()).toBeTruthy();
  await view.rerender(tree(['old']));
  expect(flight()).toBeNull();
  await wait(3000);
  // Even if a visit with this ID came back later, nothing is left over.
  await view.rerender(tree(['new', 'old']));
  expect(highlight()).toBeNull();
});

test('a second visit rolled back while the first is still highlighted ends its flight', async () => {
  const view = await stamp(400);
  await wait(1600);
  expect(highlightOpacity()).toBe(1);
  // Both updates arrive in one render, as with the local visit queue.
  await act(async () => {
    reveal.show('newer', 0);
    await view.rerender(tree(['newer', 'new', 'old']));
  });
  layout(400);
  await wait(100);
  expect(flight()).toBeTruthy();
  await view.rerender(tree(['new', 'old']));
  expect(flight()).toBeNull();
});

test('the server ID takes over without restarting the animation', async () => {
  const view = await stamp(400);
  await wait(450);
  await act(async () => reveal.addId('server'));
  await view.rerender(tree(['server', 'old']));
  expect(flight()).toBeTruthy();
  await wait(1100);
  expect(highlightOpacity()).toBe(1);
});

test('scrolling by hand prevents the automatic scroll and the flight', async () => {
  await stamp(900);
  await act(async () => reveal.onUserScroll());
  await wait(1000);
  expect(scrollTo).not.toHaveBeenCalled();
  expect(flight()).toBeNull();
  expect(highlightOpacity()).toBe(1);
});

test('stamping again restarts, leaving the page ends every timer', async () => {
  const view = await stamp(400);
  await wait(450);
  await act(async () => reveal.show('newer', 0));
  expect(flight()).toBeNull();
  await view.rerender(tree(['newer', 'new', 'old']));
  layout(400);
  await wait(200);
  expect(flight()).toBeTruthy();
  await view.unmount();
  await wait(5000);
  expect(jest.getTimerCount()).toBe(0);
});

test('the scroll target stays within the content and below the messages', () => {
  const content = { x: 0, y: -500, width: 390, height: 1000 };
  const row = (y: number) => ({ x: 0, y, width: 300, height: 16 });
  // Scrolled down 500 with the row hidden behind the success card.
  expect(getRevealOffset({ row: row(50), content, viewport: VIEWPORT, bottomPadding: 24 })).toEqual({ current: 500, offset: 186 });
  // The shorter tab ends at 424, so the row settles lower and stays clear of the card.
  expect(getRevealOffset({ row: row(300), content, viewport: VIEWPORT, bottomPadding: 24 })).toEqual({ current: 500, offset: 424 });
});

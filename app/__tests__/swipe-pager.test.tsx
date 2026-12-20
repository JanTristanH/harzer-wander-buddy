import React, { useState } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureDetector, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SwipePagerPages, useSwipePager } from '@/components/swipe-pager';

// Execute both sides of the worklet bridge before the next gesture or assertion.
jest.mock('react-native-worklets', () => {
  const run = (callback: (...args: unknown[]) => unknown, ...args: unknown[]) => callback(...args);
  return { ...jest.requireActual('react-native-worklets'), scheduleOnUI: run, scheduleOnRN: run };
});

// The default mock creates a fresh shared value on every render; keep it like the real hook does.
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock');
  const { useRef } = require('react');
  return {
    ...mock,
    useReducedMotion: () => false,
    useSharedValue: (init: unknown) => {
      const value = useRef(null);
      value.current ??= mock.useSharedValue(init);
      return value.current;
    },
  };
});

const onIndexChange = jest.fn();

function Pager() {
  const [index, setIndex] = useState(0);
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
  );
}

async function renderPager() {
  render(<Pager />);
  const clip = screen.getByText('Erste').parent!.parent!.parent!.parent!;
  fireEvent(clip, 'layout', { nativeEvent: { layout: { width: 400, height: 300 } } });
  await act(async () => {});
}

function swipe(points: number[], velocityX = 0) {
  fireGestureHandler(getByGestureTestId('pager'), [
    { state: State.BEGAN, translationX: 0, translationY: 0 },
    ...points.map((translationX) => ({ state: State.ACTIVE, translationX, translationY: 0, velocityX: 0 })),
    { state: State.END, translationX: points[points.length - 1], translationY: 0, velocityX },
  ]);
}

function hidden(label: string) {
  let node = screen.getByText(label, { includeHiddenElements: true }).parent;
  while (node && node.props.importantForAccessibility === undefined) node = node.parent;
  return node?.props.importantForAccessibility === 'no-hide-descendants';
}

beforeEach(() => onIndexChange.mockClear());

it('moves to the next page once the swipe passes the middle', async () => {
  await renderPager();
  await act(async () => swipe([-40, -120, -240]));
  expect(onIndexChange).toHaveBeenCalledWith(1);
  expect(hidden('Erste')).toBe(true);
  expect(hidden('Zweite')).toBe(false);
});

it('springs back after a short, slow swipe', async () => {
  await renderPager();
  await act(async () => swipe([-40, -120]));
  expect(onIndexChange).not.toHaveBeenCalled();
});

it('switches on a short flick and moves at most one page', async () => {
  await renderPager();
  await act(async () => swipe([-60], -900));
  expect(onIndexChange).toHaveBeenLastCalledWith(1);
  await act(async () => swipe([-200, -500, -900]));
  expect(onIndexChange).toHaveBeenLastCalledWith(2);
  expect(onIndexChange).toHaveBeenCalledTimes(2);
});

it('does not move before the first page', async () => {
  await renderPager();
  await act(async () => swipe([120, 300], 900));
  expect(onIndexChange).not.toHaveBeenCalled();
  expect(hidden('Erste')).toBe(false);
});

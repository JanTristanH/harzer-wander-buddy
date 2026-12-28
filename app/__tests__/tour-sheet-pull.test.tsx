import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { TourSheet } from '@/components/tour-sheet';

// Reanimated drops scroll handlers in Jest, so run this one as a plain callback.
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return Object.defineProperties(
    {},
    {
      ...Object.getOwnPropertyDescriptors(actual),
      useAnimatedScrollHandler: {
        value: (handler: (event: unknown) => void) =>
          (event: { nativeEvent: unknown }) => handler(event.nativeEvent),
      },
    },
  );
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const sheetHeight = () => screen.getByTestId('tour-sheet-handle').props.accessibilityValue.now;

// Reanimated springs run on real frames in Jest.
const springToSettle = () => act(() => new Promise<void>((done) => setTimeout(done, 500)));

async function openSheet() {
  await render(
    <TourSheet map={() => null} summary={() => null} footer={() => null}>
      {null}
    </TourSheet>,
  );
  const middle = sheetHeight();
  await fireEvent(screen.getByTestId('tour-sheet-handle'), 'accessibilityAction', {
    nativeEvent: { actionName: 'increment' },
  });
  await springToSettle();
  return { middle, full: sheetHeight() };
}

async function pullList(distance: number, velocityY = 0) {
  await act(async () => {
    fireGestureHandler(getByGestureTestId('tour-sheet-pull'), [
      { state: State.BEGAN, translationY: 0, velocityY: 0 },
      { state: State.ACTIVE, translationY: 0, velocityY },
      { translationY: distance / 2, velocityY },
      { translationY: distance, velocityY },
      { state: State.END, translationY: distance, velocityY },
    ]);
  });
  await springToSettle();
}

const scrollList = (y: number) =>
  fireEvent.scroll(screen.getByTestId('tour-sheet-list'), {
    nativeEvent: { contentOffset: { x: 0, y } },
  });

test('pulling the list down at its first line lowers the sheet one step at a time', async () => {
  const { middle, full } = await openSheet();
  expect(full).toBeGreaterThan(middle);

  // Even a hard flick stops at the middle position first.
  await pullList(200, 9000);
  expect(sheetHeight()).toBe(middle);

  await pullList(200);
  expect(sheetHeight()).toBeLessThan(middle);
});

test('scrolling inside the list keeps the sheet open', async () => {
  const { full } = await openSheet();
  await scrollList(120);
  await pullList(200);
  expect(sheetHeight()).toBe(full);

  await scrollList(0);
  await pullList(-200);
  expect(sheetHeight()).toBe(full);
});

// Android: https://github.com/react/react-native/issues/60018
test('the summary keeps its native view while the sheet measures itself', async () => {
  await openSheet();
  expect(screen.getByTestId('tour-sheet-summary').props.collapsable).toBe(false);
});

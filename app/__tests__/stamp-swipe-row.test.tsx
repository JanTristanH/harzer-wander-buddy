import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { StyleSheet, Text } from 'react-native';

import { StampSwipeRow } from '@/components/stamp-swipe-row';

// The default mock creates a fresh shared value on every render; keep it like the real hook does.
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock');
  const { useRef } = require('react');
  return {
    ...mock,
    useSharedValue: (init: unknown) => {
      const value = useRef(null);
      value.current ??= mock.useSharedValue(init);
      return value.current;
    },
  };
});

function revealedWidth() {
  return StyleSheet.flatten(screen.getByTestId('row-actions', { includeHiddenElements: true }).props.style).width;
}

function Row({ open }: { open: boolean }) {
  return (
    <StampSwipeRow enabled open={open} onOpenChange={() => undefined} onStamp={() => undefined} onRemove={() => undefined} testID="row">
      <Text>Stempelstelle</Text>
    </StampSwipeRow>
  );
}

function dragTo(translationX: number) {
  fireEvent(screen.getByTestId('row'), 'layout', { nativeEvent: { layout: { width: 350 } } });
  // fireGestureHandler always ends the gesture, so call the update handler directly to
  // freeze the card mid-drag.
  const { handlers } = getByGestureTestId('row') as unknown as { handlers: { onUpdate: (event: { translationX: number }) => void } };
  handlers.onUpdate({ translationX });
}

it('keeps the swipe actions covered while the card hides them', () => {
  // The card turns translucent while pressed, e.g. at the start of a list scroll.
  // Covered actions behind it would shine through as a half-transparent ghost.
  render(<Row open={false} />);
  expect(revealedWidth()).toBe(0);
});

it('reveals only the part of the actions the card has moved away from', () => {
  render(<Row open={false} />);
  act(() => dragTo(-8));
  // The pan gesture only updates the shared value; a render picks the new style up.
  screen.rerender(<Row open={false} />);
  expect(revealedWidth()).toBe(8);
});

it('shows the full actions while open and covers them again after closing', () => {
  const { rerender } = render(<Row open={false} />);
  rerender(<Row open />);
  rerender(<Row open />);
  expect(revealedWidth()).toBe(156);

  rerender(<Row open={false} />);
  rerender(<Row open={false} />);
  expect(revealedWidth()).toBe(0);
});

it('disables the covered actions for touch, keyboard and screen readers', () => {
  const { rerender } = render(<Row open={false} />);
  for (const name of ['Stempeln', 'Stempel entfernen']) {
    expect(screen.getByLabelText(name, { includeHiddenElements: true })).toBeDisabled();
  }
  rerender(<Row open />);
  for (const name of ['Stempeln', 'Stempel entfernen']) {
    expect(screen.getByLabelText(name)).toBeEnabled();
  }
});

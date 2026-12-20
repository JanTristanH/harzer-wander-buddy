import { render, screen } from '@testing-library/react-native';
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

function actionsOpacity() {
  return StyleSheet.flatten(screen.getByTestId('row-actions', { includeHiddenElements: true }).props.style).opacity;
}

function Row({ open }: { open: boolean }) {
  return (
    <StampSwipeRow enabled open={open} onOpenChange={() => undefined} onStamp={() => undefined} onRemove={() => undefined} testID="row">
      <Text>Stempelstelle</Text>
    </StampSwipeRow>
  );
}

it('keeps the swipe actions invisible while the card covers them', () => {
  // The card turns translucent while pressed, e.g. at the start of a list scroll.
  // Visible actions behind it would shine through as a half-transparent ghost.
  render(<Row open={false} />);
  expect(actionsOpacity()).toBe(0);
});

it('shows the swipe actions once the card moves aside and hides them after closing', () => {
  const { rerender } = render(<Row open={false} />);
  rerender(<Row open />);
  rerender(<Row open />);
  expect(actionsOpacity()).toBe(1);

  rerender(<Row open={false} />);
  rerender(<Row open={false} />);
  expect(actionsOpacity()).toBe(0);
});

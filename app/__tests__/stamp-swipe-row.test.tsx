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

it('clips the actions in a right-anchored container with the actions pinned to its right edge', () => {
  render(<Row open={false} />);
  const reveal = screen.getByTestId('row-actions', { includeHiddenElements: true });
  expect(StyleSheet.flatten(reveal.props.style)).toMatchObject({ position: 'absolute', right: 0, overflow: 'hidden' });
  expect(StyleSheet.flatten(reveal.props.style).left).toBeUndefined();
  const actions = reveal.children[0] as { props: { style: unknown } };
  expect(StyleSheet.flatten(actions.props.style)).toMatchObject({ position: 'absolute', right: 0, width: 156 });
});

it('reveals only the part of the actions the card has moved away from', () => {
  render(<Row open={false} />);
  act(() => dragTo(-8));
  // The pan gesture only updates the shared value; a render picks the new style up.
  screen.rerender(<Row open={false} />);
  expect(revealedWidth()).toBe(8);
});

it('never reveals more than the action width while swiping further towards a full stamp', () => {
  render(<Row open={false} />);
  act(() => dragTo(-250));
  screen.rerender(<Row open={false} />);
  expect(revealedWidth()).toBe(156);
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

function SpyRow({ open, onStamp, onRemove }: { open: boolean; onStamp: () => void; onRemove: () => void }) {
  return (
    <StampSwipeRow enabled open={open} onOpenChange={() => undefined} onStamp={onStamp} onRemove={onRemove} testID="row">
      <Text>Stempelstelle</Text>
    </StampSwipeRow>
  );
}

it('disables the covered actions for touch, keyboard and screen readers', () => {
  const onStamp = jest.fn();
  const onRemove = jest.fn();
  const action = (name: string) => screen.getByLabelText(name, { includeHiddenElements: true });
  const { rerender } = render(<SpyRow open={false} onStamp={onStamp} onRemove={onRemove} />);
  for (const name of ['Stempeln', 'Stempel entfernen']) {
    expect(action(name)).toBeDisabled();
    // RN Web renders `focusable={false}` as tabindex="-1", so Tab skips the hidden action.
    expect(action(name).props.focusable).toBe(false);
    // `disabled` on the Pressable blocks the press itself, not just the announced state.
    fireEvent.press(action(name));
  }
  expect(onStamp).not.toHaveBeenCalled();
  expect(onRemove).not.toHaveBeenCalled();

  rerender(<SpyRow open onStamp={onStamp} onRemove={onRemove} />);
  for (const name of ['Stempeln', 'Stempel entfernen']) {
    expect(action(name)).toBeEnabled();
    expect(action(name).props.focusable).toBe(true);
    fireEvent.press(action(name));
  }
  expect(onStamp).toHaveBeenCalledTimes(1);
  expect(onRemove).toHaveBeenCalledTimes(1);
});

it('resists a pull past the last action instead of stopping dead', () => {
  const row = () => <StampSwipeRow enabled open={false} onOpenChange={() => undefined} onRemove={() => undefined} testID="row"><Text>Stempelstelle</Text></StampSwipeRow>;
  render(row());
  const cardOffset = () => {
    const card = screen.getByText('Stempelstelle').parent!.parent!;
    return StyleSheet.flatten(card.props.style).transform[0].translateX;
  };
  act(() => dragTo(-256));
  screen.rerender(row());
  expect(cardOffset()).toBeLessThan(-156);
  expect(cardOffset()).toBeGreaterThan(-156 - 64);
});

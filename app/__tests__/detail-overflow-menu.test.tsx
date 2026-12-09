import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Animated, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { DetailOverflowMenu } from '@/components/detail-overflow-menu';

jest.mock('react-native-reanimated', () => ({ useReducedMotion: jest.fn(() => false) }));

describe('DetailOverflowMenu user interaction', () => {
  beforeEach(() => {
    jest.mocked(View.prototype.measureInWindow).mockImplementation((callback) => callback(250, 40, 32, 32));
  });

  afterEach(() => {
    jest.mocked(View.prototype.measureInWindow).mockReset();
    jest.mocked(useReducedMotion).mockReturnValue(false);
    jest.restoreAllMocks();
  });

  it('renders nothing when there are no actions', () => {
    const { toJSON } = render(<DetailOverflowMenu actions={[]} />);

    expect(toJSON()).toBeNull();
  });

  it('opens the popover when the trigger is pressed', () => {
    render(
      <DetailOverflowMenu
        actions={[{ key: 'share', label: 'Teilen', icon: 'share-2', onPress: jest.fn() }]}
      />
    );

    expect(screen.queryByText('Aktionen')).toBeNull();

    fireEvent.press(screen.getByRole('button', { name: 'Aktionen', expanded: false }));

    expect(screen.getByText('Aktionen')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Teilen' })).toBeTruthy();
  });

  it('runs the action and closes the menu when an item is pressed', () => {
    const onPress = jest.fn();
    render(
      <DetailOverflowMenu
        actions={[{ key: 'delete', label: 'Loeschen', icon: 'trash-2', onPress }]}
      />
    );

    fireEvent.press(screen.getByRole('button', { name: 'Aktionen' }));
    fireEvent.press(screen.getByRole('button', { name: 'Loeschen' }));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Aktionen')).toBeNull();
    expect(screen.getByRole('button', { name: 'Aktionen', expanded: false })).toBeTruthy();
  });

  it('ignores presses on disabled actions', () => {
    const onPress = jest.fn();
    render(
      <DetailOverflowMenu
        actions={[{ key: 'edit', label: 'Bearbeiten', icon: 'edit-2', onPress, disabled: true }]}
      />
    );

    fireEvent.press(screen.getByRole('button', { name: 'Aktionen' }));
    fireEvent.press(screen.getByRole('button', { name: 'Bearbeiten', disabled: true }));

    expect(onPress).not.toHaveBeenCalled();
  });

  it('opens without animation when reduced motion is enabled', () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    const timing = jest.spyOn(Animated, 'timing');
    render(
      <DetailOverflowMenu actions={[{ key: 'edit', label: 'Bearbeiten', icon: 'edit-2', onPress: jest.fn() }]} />
    );

    fireEvent.press(screen.getByRole('button', { name: 'Aktionen' }));

    expect(screen.getByRole('button', { name: 'Bearbeiten' })).toBeTruthy();
    expect(timing).not.toHaveBeenCalled();
  });
});

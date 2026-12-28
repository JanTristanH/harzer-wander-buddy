import { NavigationContext } from 'expo-router/react-navigation';
import { act, render } from '@testing-library/react-native';
import type { ComponentProps, ReactNode } from 'react';

import { BuddyIllustration } from '@/components/buddy-illustration';

const mockImageMounts: string[] = [];

jest.mock('expo-image', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  return {
    Image: (props: { source: unknown }) => {
      // The state initializer runs exactly once per mount.
      useState(() => mockImageMounts.push(String(props.source)));
      return null;
    },
  };
});

jest.mock('@/hooks/use-reduce-motion', () => ({ useReduceMotion: () => false }));

function createNavigation(initiallyFocused = true) {
  const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
  let focused = initiallyFocused;
  return {
    navigation: {
      isFocused: () => focused,
      addListener: (event: 'focus' | 'blur', callback: () => void) => {
        listeners[event].add(callback);
        return () => listeners[event].delete(callback);
      },
    },
    emit(event: 'focus' | 'blur') {
      focused = event === 'focus';
      listeners[event].forEach((callback) => callback());
    },
  };
}

function Screen({ navigation, children }: { navigation: object; children: ReactNode }) {
  type Value = ComponentProps<typeof NavigationContext.Provider>['value'];
  return <NavigationContext.Provider value={navigation as Value}>{children}</NavigationContext.Provider>;
}

describe('BuddyIllustration', () => {
  beforeEach(() => {
    mockImageMounts.length = 0;
  });

  it('replays the animation every time the tab is shown again', async () => {
    const tab = createNavigation();
    await render(
      <Screen navigation={tab.navigation}>
        <BuddyIllustration pose="waitingOnBench" style={{}} />
      </Screen>
    );
    expect(mockImageMounts).toHaveLength(1);

    // An initial focus event without a preceding blur must not restart it.
    await act(() => tab.emit('focus'));
    expect(mockImageMounts).toHaveLength(1);

    // Freunde → Touren → Freunde, twice.
    await act(() => tab.emit('blur'));
    await act(() => tab.emit('focus'));
    expect(mockImageMounts).toHaveLength(2);
    await act(() => tab.emit('blur'));
    await act(() => tab.emit('focus'));
    expect(mockImageMounts).toHaveLength(3);
  });

  it('plays on the first focus of a screen mounted in the background', async () => {
    const tab = createNavigation(false);
    await render(
      <Screen navigation={tab.navigation}>
        <BuddyIllustration pose="checkingEmptyMail" style={{}} />
      </Screen>
    );
    await act(() => tab.emit('focus'));
    expect(mockImageMounts).toHaveLength(2);
  });

  it('renders once outside a navigator', async () => {
    await render(<BuddyIllustration pose="telescope" style={{}} />);
    expect(mockImageMounts).toHaveLength(1);
  });
});

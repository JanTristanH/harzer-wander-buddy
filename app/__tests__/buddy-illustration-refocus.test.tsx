import { NavigationContext } from '@react-navigation/native';
import { act, render } from '@testing-library/react-native';
import type { ComponentProps, ReactNode } from 'react';

import { BuddyIllustration } from '@/components/buddy-illustration';

const mockImageMounts: string[] = [];

jest.mock('expo-image', () => {
  const React = require('react');
  return {
    Image: (props: { source: unknown }) => {
      React.useEffect(() => {
        mockImageMounts.push(String(props.source));
      }, []);
      return null;
    },
  };
});

jest.mock('@/hooks/use-reduce-motion', () => ({ useReduceMotion: () => false }));

function createNavigation() {
  const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
  let focused = true;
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

  it('replays the animation every time the tab is shown again', () => {
    const tab = createNavigation();
    render(
      <Screen navigation={tab.navigation}>
        <BuddyIllustration pose="waitingOnBench" style={{}} />
      </Screen>
    );
    expect(mockImageMounts).toHaveLength(1);

    // An initial focus event without a preceding blur must not restart it.
    act(() => tab.emit('focus'));
    expect(mockImageMounts).toHaveLength(1);

    // Freunde → Touren → Freunde, twice.
    act(() => tab.emit('blur'));
    act(() => tab.emit('focus'));
    expect(mockImageMounts).toHaveLength(2);
    act(() => tab.emit('blur'));
    act(() => tab.emit('focus'));
    expect(mockImageMounts).toHaveLength(3);
  });

  it('renders once outside a navigator', () => {
    render(<BuddyIllustration pose="telescope" style={{}} />);
    expect(mockImageMounts).toHaveLength(1);
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import type { Tour } from '@/lib/api';

// Run worklet callbacks on the JS thread right away and finish settle animations immediately.
jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  scheduleOnRN: (callback: (...args: unknown[]) => unknown, ...args: unknown[]) => callback(...args),
}));
jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual('react-native-reanimated/mock');
  const { useRef } = jest.requireActual('react');
  return {
    ...mock,
    useReducedMotion: () => false,
    useSharedValue: (init: unknown) => {
      const value = useRef(null);
      if (!value.current) value.current = mock.useSharedValue(init);
      return value.current;
    },
    withTiming: (toValue: number, _config: unknown, callback?: (finished: boolean) => void) => {
      callback?.(true);
      return toValue;
    },
  };
});

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useScrollToTop: jest.fn(),
}));

const mockTours: Tour[] = [
  { ID: 'tour-own', name: 'Eigene Runde', createdBy: 'me', createdAt: '2026-12-01T00:00:00Z' } as Tour,
  { ID: 'tour-other', name: 'Fremde Runde', createdBy: 'other', createdAt: '2026-11-01T00:00:00Z' } as Tour,
];

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ canPerformWrites: true, isAuthenticated: true, isOffline: false }),
  useIdTokenClaims: () => ({ sub: 'me' }),
}));
jest.mock('@/lib/auth-actions', () => ({ useRequireSignInAction: () => jest.fn() }));
jest.mock('@/lib/hiking-group', () => ({
  useHikingGroup: () => ({ groupUserIds: [], selectedFriendIds: [] }),
}));
jest.mock('@/lib/tour-suggestions', () => ({ useTourSuggestions: () => ({ suggestions: null }) }));
jest.mock('@/lib/queries', () => ({
  useCreateTourMutation: () => ({ isPending: false, mutateAsync: jest.fn() }),
  usePointsOfInterestQuery: () => ({ data: [] }),
  useToursOverviewQuery: () => ({
    data: mockTours,
    error: null,
    isFetching: false,
    isPending: false,
    refetch: jest.fn(),
  }),
}));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/tour-planner-ui', () => ({ TourThumbnail: () => null }));

// Imported after the mocks above so the screen picks up the mocked modules.
// eslint-disable-next-line import/first
import ToursTabScreen from '@/app/(tabs)/tours';

function host(label: string, matches: (props: Record<string, unknown>) => boolean) {
  let node = screen.getAllByText(label, { includeHiddenElements: true })[0].parent;
  while (node && !(typeof node.type === 'string' && matches(node.props))) node = node.parent;
  return node!;
}

const page = (label: string) => host(label, (props) => props.importantForAccessibility !== undefined);
const isVisible = (label: string) => page(label).props.importantForAccessibility === 'auto';
const isSelected = (label: string) =>
  screen.getByRole('tab', { name: label }).props.accessibilityState?.selected === true;

function renderScreen() {
  render(<ToursTabScreen />);
  const clip = host('Empfehlungen von Buddy', (props) =>
    StyleSheet.flatten(props.style as StyleProp<ViewStyle>)?.overflow === 'hidden');
  fireEvent(clip, 'layout', { nativeEvent: { layout: { width: 400, height: 600 } } });
}

function swipe(translationX: number) {
  fireGestureHandler(getByGestureTestId('tours-filter-swipe'), [
    { state: State.BEGAN, translationX: 0, translationY: 0 },
    { state: State.ACTIVE, translationX: translationX / 2, translationY: 0, velocityX: 0 },
    { state: State.ACTIVE, translationX, translationY: 0, velocityX: 0 },
    { state: State.END, translationX, translationY: 0, velocityX: 0 },
  ]);
}

it('renders every filter page side by side and shows only own tours under "Meine Touren"', () => {
  renderScreen();
  expect(isSelected('Meine Touren')).toBe(true);
  expect(isVisible('Empfehlungen von Buddy')).toBe(false);
  // Own tours appear on "Meine Touren" and "Entdecken", the other tour only on "Entdecken".
  expect(screen.getAllByText('Eigene Runde', { includeHiddenElements: true })).toHaveLength(2);
  expect(screen.getAllByText('Fremde Runde', { includeHiddenElements: true })).toHaveLength(1);
  expect(isVisible('Fremde Runde')).toBe(false);
});

it('switches to the neighbouring filter with a horizontal swipe', async () => {
  renderScreen();

  await act(async () => swipe(-240));
  expect(isSelected('Buddy-Empfehlungen')).toBe(true);
  expect(isVisible('Empfehlungen von Buddy')).toBe(true);

  await act(async () => swipe(-240));
  expect(isSelected('Entdecken')).toBe(true);
  expect(isVisible('Fremde Runde')).toBe(true);

  await act(async () => swipe(240));
  expect(isSelected('Buddy-Empfehlungen')).toBe(true);
});

it('stays on the current filter when the swipe is too short', async () => {
  renderScreen();
  await act(async () => swipe(-80));
  expect(isSelected('Meine Touren')).toBe(true);
});

it('still switches filters by tapping a pill', async () => {
  renderScreen();
  await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Entdecken' })));
  expect(isSelected('Entdecken')).toBe(true);
  expect(isVisible('Fremde Runde')).toBe(true);
});

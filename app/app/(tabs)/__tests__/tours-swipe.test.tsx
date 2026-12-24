import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { FlatList, ScrollView, type ScrollViewInstance, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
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
    // Deliver scroll events to the worklet handler, as the UI thread would.
    useAnimatedScrollHandler:
      (handlers: { onScroll?: (event: unknown) => void }) =>
      ({ nativeEvent }: { nativeEvent: unknown }) =>
        handlers.onScroll?.(nativeEvent),
    withTiming: (toValue: number, _config: unknown, callback?: (finished: boolean) => void) => {
      callback?.(true);
      return toValue;
    },
  };
});

jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual('expo-router/react-navigation'),
  useScrollToTop: jest.fn(),
}));

const mockRefetch = jest.fn().mockResolvedValue(undefined);
let mockTours: Tour[] = [];
let mockIsPending = false;
let mockSuggestions: unknown = null;

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ canPerformWrites: true, isAuthenticated: true, isOffline: false }),
  useIdTokenClaims: () => ({ sub: 'me' }),
}));
jest.mock('@/lib/auth-actions', () => ({ useRequireSignInAction: () => jest.fn() }));
jest.mock('@/lib/hiking-group', () => ({
  useHikingGroup: () => ({ groupUserIds: [], selectedFriendIds: [] }),
}));
jest.mock('@/lib/tour-suggestions', () => ({ useTourSuggestions: () => ({ suggestions: mockSuggestions }) }));
jest.mock('@/lib/queries', () => ({
  useCreateTourMutation: () => ({ isPending: false, mutateAsync: jest.fn() }),
  usePointsOfInterestQuery: () => ({ data: [] }),
  useToursOverviewQuery: () => ({
    data: mockIsPending ? undefined : mockTours,
    error: null,
    isFetching: false,
    isPending: mockIsPending,
    refetch: mockRefetch,
  }),
}));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/tour-planner-ui', () => ({ TourThumbnail: () => null }));

// Imported after the mocks above so the screen picks up the mocked modules.
// eslint-disable-next-line import/first
import ToursTabScreen, { TourCard } from '@/app/(tabs)/tours';

const tour = (id: string, name: string, createdBy: string): Tour =>
  ({ ID: id, name, createdBy, createdAt: '2026-12-01T00:00:00Z' }) as Tour;

function host(label: string, matches: (props: Record<string, unknown>) => boolean) {
  let node = screen.getAllByText(label, { includeHiddenElements: true })[0].parent;
  while (node && !(typeof node.type === 'string' && matches(node.props))) node = node.parent;
  return node!;
}

const list = (key: 'mine' | 'buddy' | 'all') =>
  within(screen.getByTestId(`tours-list-${key}`, { includeHiddenElements: true }));
const panel = (key: 'mine' | 'buddy' | 'all') =>
  host(key === 'buddy' ? 'Empfehlungen von Buddy' : key === 'mine' ? 'Eigene Runde' : 'Fremde Runde', (props) =>
    props.importantForAccessibility !== undefined);
const isVisible = (key: 'mine' | 'buddy' | 'all') => panel(key).props.importantForAccessibility === 'auto';
const isSelected = (label: string) =>
  screen.getByRole('tab', { name: label }).props.accessibilityState?.selected === true;

async function renderScreen() {
  await render(<ToursTabScreen />);
  const clip = host('Empfehlungen von Buddy', (props) =>
    StyleSheet.flatten(props.style as StyleProp<ViewStyle>)?.overflow === 'hidden');
  await fireEvent(clip, 'layout', { nativeEvent: { layout: { width: 400, height: 600 } } });
}

function swipe(translationX: number) {
  fireGestureHandler(getByGestureTestId('tours-filter-swipe'), [
    { state: State.BEGAN, translationX: 0, translationY: 0 },
    { state: State.ACTIVE, translationX: translationX / 2, translationY: 0, velocityX: 0 },
    { state: State.ACTIVE, translationX, translationY: 0, velocityX: 0 },
    { state: State.END, translationX, translationY: 0, velocityX: 0 },
  ]);
}

beforeEach(() => {
  mockRefetch.mockClear();
  mockIsPending = false;
  mockSuggestions = null;
  mockTours = [tour('tour-own', 'Eigene Runde', 'me'), tour('tour-other', 'Fremde Runde', 'other')];
});

afterEach(() => jest.restoreAllMocks());

it('shows the creator photo and retains the linked own-tour label when the image fails', async () => {
  const picture = 'https://example.test/anna.jpg';
  await render(
    <TourCard
      item={{ ...tour('tour-own', 'Eigene Runde', 'me'), createdByName: 'Anna Berg', createdByPicture: picture }}
      normalizedCurrentUserId="me"
      onPress={jest.fn()}
    />,
  );

  const avatar = screen.getByTestId('tour-card-creator-avatar', { includeHiddenElements: true });
  expect(avatar.props.source).toEqual(expect.objectContaining({ uri: picture }));
  expect(screen.queryByText('AB', { includeHiddenElements: true })).toBeNull();

  await fireEvent(avatar, 'error');
  expect(screen.getByText('AB', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByText('Anna Berg (Du)').props.href).toBe('/own-profile');
});

it('shows the fallback and a single Du for an own tour without a display name', async () => {
  await render(
    <TourCard
      item={tour('tour-own', 'Eigene Runde', 'me')}
      normalizedCurrentUserId="me"
      onPress={jest.fn()}
    />,
  );

  expect(screen.getByText('D', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getAllByText('Du')).toHaveLength(1);
});

it('gives every filter its own list and shows only own tours under "Meine Touren"', async () => {
  await renderScreen();
  expect(isSelected('Meine Touren')).toBe(true);
  expect(list('mine').queryByText('Eigene Runde', { includeHiddenElements: true })).not.toBeNull();
  expect(list('mine').queryByText('Fremde Runde', { includeHiddenElements: true })).toBeNull();
  expect(list('all').queryByText('Fremde Runde', { includeHiddenElements: true })).not.toBeNull();
  expect(isVisible('buddy')).toBe(false);
});

it('switches to the neighbouring filter with a horizontal swipe', async () => {
  await renderScreen();

  await act(async () => swipe(-240));
  expect(isSelected('Buddy-Empfehlungen')).toBe(true);
  expect(isVisible('buddy')).toBe(true);

  await act(async () => swipe(-240));
  expect(isSelected('Entdecken')).toBe(true);
  expect(isVisible('all')).toBe(true);

  await act(async () => swipe(240));
  expect(isSelected('Buddy-Empfehlungen')).toBe(true);
});

it('keeps the filter and every scroll position when a swipe is too short', async () => {
  const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset');
  const scrollToIndex = jest.spyOn(FlatList.prototype, 'scrollToIndex');
  await renderScreen();
  await fireEvent.scroll(screen.getByTestId('tours-list-mine'), {
    nativeEvent: { contentOffset: { x: 0, y: 480 }, contentSize: { height: 4000, width: 400 }, layoutMeasurement: { height: 600, width: 400 } },
  });

  await act(async () => swipe(-80));

  expect(isSelected('Meine Touren')).toBe(true);
  expect(scrollToOffset).not.toHaveBeenCalled();
  expect(scrollToIndex).not.toHaveBeenCalled();
});

it('still switches filters by tapping a pill', async () => {
  await renderScreen();
  await fireEvent.press(screen.getByRole('tab', { name: 'Entdecken' }));
  expect(isSelected('Entdecken')).toBe(true);
  expect(isVisible('all')).toBe(true);
});

it.each([
  ['while loading', true],
  ['with tours', false],
])('keeps the filters in one scrollable row %s', async (_state, isPending) => {
  mockIsPending = isPending;
  await render(<ToursTabScreen />);
  let node = screen.getByText('Entdecken').parent;
  let scrollsHorizontally = false;
  while (node) {
    const style = StyleSheet.flatten([node.props.style, node.props.contentContainerStyle]) as ViewStyle | undefined;
    expect(style?.flexWrap).not.toBe('wrap');
    scrollsHorizontally ||= node.props.horizontal === true;
    node = node.parent;
  }
  expect(scrollsHorizontally).toBe(true);
});

it('scrolls the active filter into view after a swipe', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype as unknown as ScrollViewInstance, 'scrollTo');
  const scrollToEnd = jest.spyOn(ScrollView.prototype as unknown as ScrollViewInstance, 'scrollToEnd');
  // React Native's jest setup shares these mocks between tests.
  scrollTo.mockClear();
  scrollToEnd.mockClear();
  await renderScreen();
  await fireEvent(screen.getByTestId('tours-filter-scroll'), 'layout', { nativeEvent: { layout: { width: 320, height: 48 } } });
  await fireEvent(screen.getByRole('tab', { name: 'Buddy-Empfehlungen' }), 'layout', {
    nativeEvent: { layout: { x: 137, y: 0, width: 151, height: 48 } },
  });

  await act(async () => swipe(-240));
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 52.5 });
  await act(async () => swipe(-240));
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
});

it('links every filter tab to its panel', async () => {
  await renderScreen();
  const tab = screen.getByRole('tab', { name: 'Entdecken' });
  expect(tab.props['aria-controls']).toBe('tours-panel-all');
  expect(panel('all').props.nativeID).toBe('tours-panel-all');
  expect(panel('all').props['aria-labelledby']).toBe('tours-tab-all');
  expect(screen.getByLabelText('Tourenfilter').props.accessibilityRole).toBe('tablist');
});

it('keeps the search field outside the swipe area', async () => {
  await renderScreen();
  const pager = host('Empfehlungen von Buddy', (props) =>
    StyleSheet.flatten(props.style as StyleProp<ViewStyle>)?.overflow === 'hidden');
  expect(within(pager).queryByPlaceholderText('Suche nach Tourname', { includeHiddenElements: true })).toBeNull();
  expect(screen.getByPlaceholderText('Suche nach Tourname')).toBeTruthy();
});

it('refreshes the tours from the pull-to-refresh control of a list', async () => {
  await renderScreen();
  const [scroller] = screen.container.queryAll((node) => Boolean(node.props.refreshControl));
  await act(async () => scroller.props.refreshControl.props.onRefresh());
  expect(mockRefetch).toHaveBeenCalledTimes(1);
});

it('renders only a window of a long tour list', async () => {
  mockTours = Array.from({ length: 250 }, (_, index) => tour(`tour-${index}`, `Runde ${index}`, 'other'));
  await render(<ToursTabScreen />);
  const rendered = list('all').queryAllByText(/^Runde \d+$/, { includeHiddenElements: true });
  expect(rendered.length).toBeGreaterThan(0);
  expect(rendered.length).toBeLessThan(50);
});

it('shows the creator without "Von" and links only resolvable creators', async () => {
  mockTours = [
    { ...tour('tour-own', 'Eigene Runde', 'me'), createdByName: 'Lena Harz' },
    { ...tour('tour-other', 'Fremde Runde', 'other'), createdByName: 'Tom Wald' },
  ];
  await renderScreen();

  const own = list('mine').getByText('Lena Harz (Du)', { includeHiddenElements: true });
  expect(own.props.href).toBe('/own-profile');
  const other = list('all').getByText('Tom Wald', { includeHiddenElements: true });
  expect(other.props.href).toBe('/profile/other');
  expect(list('all').queryByText(/^Von:/, { includeHiddenElements: true })).toBeNull();
});

describe('tour filters', () => {
  const chip = (name: string) => screen.getByRole('button', { name });
  const shown = (key: 'mine' | 'all') =>
    list(key).queryAllByText(/^Runde /, { includeHiddenElements: true }).map((node) => node.props.children);

  beforeEach(async () => {
    mockTours = [
      { ...tour('a', 'Runde A', 'me'), duration: 7_200, newStampCountForUser: 2 },
      { ...tour('b', 'Runde B', 'other'), duration: 7_260, newStampCountForUser: 0 },
      { ...tour('c', 'Runde C', 'other'), duration: 14_460, newStampCountForUser: 1 },
      { ...tour('d', 'Runde D', 'other'), duration: null, newStampCountForUser: null },
    ];
    await render(<ToursTabScreen />);
  });

  it('combines new stamps with one duration on every page and toggles both off again', async () => {
    await fireEvent.press(chip('Dauer bis 2 Stunden'));
    expect(shown('all')).toEqual(['Runde A']);

    await fireEvent.press(chip('Dauer 2 bis 4 Stunden'));
    expect(chip('Dauer bis 2 Stunden').props.accessibilityState.selected).toBe(false);
    expect(shown('all')).toEqual(['Runde B']);
    expect(shown('mine')).toEqual([]);

    await fireEvent.press(chip('Neue Stempel für mich'));
    expect(shown('all')).toEqual([]);

    await fireEvent.press(chip('Dauer 2 bis 4 Stunden'));
    expect(shown('all')).toEqual(['Runde A', 'Runde C']);
    await fireEvent.press(chip('Neue Stempel für mich'));
    expect(shown('all')).toHaveLength(4);
  });

  it('offers to reset search and filters when nothing matches', async () => {
    await fireEvent.changeText(screen.getByPlaceholderText('Suche nach Tourname'), 'Runde A');
    await fireEvent.press(chip('Dauer über 4 Stunden'));
    await fireEvent.press(list('mine').getByText('Suche und Filter zurücksetzen'));

    expect(shown('mine')).toEqual(['Runde A']);
    expect(shown('all')).toHaveLength(4);
    expect(chip('Dauer über 4 Stunden').props.accessibilityState.selected).toBe(false);
  });
});

it('does not offer a reset when there is no own tour to find', async () => {
  mockTours = [{ ...tour('b', 'Runde B', 'other'), duration: 3_600, newStampCountForUser: 1 }];
  await render(<ToursTabScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Neue Stempel für mich' }));
  expect(list('mine').queryByText('Suche und Filter zurücksetzen')).toBeNull();
  expect(list('mine').getByText('Erstelle eine neue Tour oder wechsle zu Entdecken.')).toBeTruthy();
});

it("filters Buddy's suggestions and offers a reset when none match", async () => {
  const route = (id: string, duration: number) =>
    ({ id, duration, distance: 1_000, newStampCountForUser: 1, matchingStampCount: 1, path: [] });
  mockSuggestions = { sessionId: 's', generatedAt: '2026-12-01', savedTourIds: {}, results: [route('kurz', 3_600), route('lang', 18_000)] };
  await render(<ToursTabScreen />);
  const durations = () => list('buddy').queryAllByText(/Std\..*km/, { includeHiddenElements: true }).length;
  expect(durations()).toBe(2);

  await fireEvent.press(screen.getByRole('button', { name: 'Dauer über 4 Stunden' }));
  expect(durations()).toBe(1);
  expect(list('buddy').getByText(/^5 Std\./, { includeHiddenElements: true })).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Dauer 2 bis 4 Stunden' }));
  expect(durations()).toBe(0);
  expect(list('buddy').getByText('Suche und Filter zurücksetzen', { includeHiddenElements: true })).toBeTruthy();
});

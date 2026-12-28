import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import type { Stampbox } from '@/lib/api';
jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual('expo-router/react-navigation'),
  // Focus = mounted, blur = unmounted; the screens render without a navigator.
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
  useScrollToTop: jest.fn(),
}));

jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => ({data:undefined}) }));

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));

/**
 * Reference component test for the main list ("Liste" tab) in the unauthenticated
 * guest state.
 *
 * Best practices demonstrated here:
 * - Mock at the data boundary (auth + query hooks), not React Native internals.
 * - Render the real screen and assert on user-visible output (text), not on
 *   implementation details.
 * - Keep test data minimal and explicit via a small factory.
 */

const mockUseAuth = jest.fn();
const mockUseFilteredStampsOverviewQuery = jest.fn();
const mockUseGuestFilteredStampsOverviewQuery = jest.fn();

jest.mock('@/hooks/use-reduce-motion', () => ({ useReduceMotion: () => true }));

jest.mock('@/lib/auth', () => ({
  useAuth: () => mockUseAuth(),
  useIdTokenClaims: () => null,
}));

jest.mock('@/lib/queries', () => ({
  useFilteredStampsOverviewQuery: (...args: unknown[]) =>
    mockUseFilteredStampsOverviewQuery(...args),
  useGuestFilteredStampsOverviewQuery: (...args: unknown[]) =>
    mockUseGuestFilteredStampsOverviewQuery(...args),
}));

jest.mock('@/lib/hiking-group', () => ({
  useHikingGroup: () => ({
    clearGroup: jest.fn(),
    groupUserIds: [],
    isLoading: false,
    members: [],
    selectedFriendIds: [],
    selectedMembers: [],
    toggleFriend: jest.fn(),
  }),
}));

// The screen reads the location permission on mount; default to "not granted"
// so the guest view renders without requesting a real device location.
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ granted: false, status: 'undetermined' }),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));

// Imported after the mocks above so the screen picks up the mocked modules.
// eslint-disable-next-line import/first
import StampsScreen from '@/app/(tabs)/index';

function createStamp(overrides: Partial<Stampbox> = {}): Stampbox {
  return {
    ID: 'stamp-1',
    number: '001',
    name: 'Rabenklippe',
    description: 'Aussichtspunkt im Harz',
    hasVisited: false,
    ...overrides,
  } as Stampbox;
}

function mockGuestData(stamps: Stampbox[]) {
  mockUseAuth.mockReturnValue({
    isAuthenticated: false,
    accessToken: null,
    hasCompletedOnboarding: false,
    isLoading: false,
  });

  // Authenticated query is disabled for guests and yields no data.
  mockUseFilteredStampsOverviewQuery.mockReturnValue({
    data: undefined,
    error: null,
    isFetching: false,
    isPending: true,
    refetch: jest.fn(),
  });

  mockUseGuestFilteredStampsOverviewQuery.mockReturnValue({
    data: { stamps, lastVisited: null },
    error: null,
    isFetching: false,
    isPending: false,
    refetch: jest.fn(),
  });
}

describe('StampsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Fake timers let us settle the on-mount progress animations synchronously,
    // keeping the test free of "not wrapped in act(...)" warnings.
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Renders the screen and flushes mount effects: the async location-permission
  // check (a Promise) and the progress-bar animations (timer driven).
  async function renderScreen() {
    await render(<StampsScreen />);
    await act(async () => {
      jest.runAllTimers();
    });
  }

  it('offers catalog filters without exposing personal progress to guests', async () => {
    mockGuestData([
      createStamp({ ID: 'regular', number: '1', hasVisited: true }),
      createStamp({ ID: 'special', number: '9901', name: 'Jungborn', stampType: 'special', catalogKey: 'special-jungborn', themeKeys: '["grenzweg"]', hasVisited: true }),
    ]);
    await renderScreen();
    expect(screen.getByText('Harz entdecken')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Unbesucht' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Besucht' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Abzeichenrelevant' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sonderstempel' }));
    expect(screen.queryByTestId('stamp-list-item-regular')).toBeNull();
    expect(screen.getByTestId('stamp-list-item-special')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Abzeichenrelevant' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Abzeichenrelevant' }));
    expect(screen.getByTestId('stamp-list-item-special')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Grenzweg' }));
    expect(screen.getByRole('button', { name: 'Grenzweg', selected: true })).toBeOnTheScreen();
    expect(screen.getByTestId('stamp-list-item-special')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Alle Themen' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Regulär' }));
    expect(screen.queryByRole('button', { name: 'Grenzweg' })).toBeNull();
    expect(screen.getByTestId('stamp-list-item-regular')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sonderstempel' }));
    expect(screen.getByRole('button', { name: 'Alle Themen', selected: true })).toBeOnTheScreen();
  });

  describe('stamp type default', () => {
    const regular = createStamp({ ID: 'regular', number: '1' });
    const special = createStamp({ ID: 'special', number: '9901', name: 'Jungborn', stampType: 'special' });
    const chip = (name: string, selected: boolean) => screen.getByRole('button', { name, selected });
    const search = (text: string) => fireEvent.changeText(screen.getByLabelText('Stempelstellen nach Nummer oder Ort suchen'), text);

    it('opens with regular stamps and shows every type after one tap', async () => {
      mockGuestData([regular, special]);
      await renderScreen();
      expect(chip('Regulär', true)).toBeOnTheScreen();
      expect(screen.getByTestId('stamp-list-item-regular')).toBeOnTheScreen();
      expect(screen.queryByTestId('stamp-list-item-special')).toBeNull();
      await fireEvent.press(chip('Alle Arten', false));
      expect(screen.getByTestId('stamp-list-item-regular')).toBeOnTheScreen();
      expect(screen.getByTestId('stamp-list-item-special')).toBeOnTheScreen();
    });

    it('finds special stamps by search until "Regulär" is tapped, and returns to the default afterwards', async () => {
      mockGuestData([regular, special]);
      await renderScreen();
      await search('jungborn');
      expect(chip('Alle Arten', true)).toBeOnTheScreen();
      expect(screen.getByTestId('stamp-list-item-special')).toBeOnTheScreen();
      await fireEvent.press(chip('Regulär', false));
      expect(screen.queryByTestId('stamp-list-item-special')).toBeNull();
      expect(screen.getByText('Nur Sonderstempel gefunden')).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Alle Arten anzeigen' }));
      expect(screen.getByTestId('stamp-list-item-special')).toBeOnTheScreen();
      await fireEvent.press(chip('Regulär', false));
      await search('');
      expect(chip('Regulär', true)).toBeOnTheScreen();
      await search('jungborn');
      expect(screen.getByTestId('stamp-list-item-special')).toBeOnTheScreen();
    });

    it('resets to regular stamps', async () => {
      mockGuestData([regular, special]);
      await renderScreen();
      await fireEvent.press(chip('Sonderstempel', false));
      await fireEvent.press(chip('Verlegt', false));
      await fireEvent.press(chip('Verlegt', true));
      await fireEvent.press(chip('Verlegt', false));
      await search('nichts');
      await fireEvent.press(screen.getByRole('button', { name: 'Suche und Filter zurücksetzen' }));
      expect(chip('Regulär', true)).toBeOnTheScreen();
      expect(chip('Verlegt', false)).toBeOnTheScreen();
      expect(screen.getByTestId('stamp-list-item-regular')).toBeOnTheScreen();
      expect(screen.queryByTestId('stamp-list-item-special')).toBeNull();
    });
  });

  it('uses the guest query and disables the authenticated query', async () => {
    mockGuestData([createStamp()]);

    await renderScreen();

    expect(mockUseGuestFilteredStampsOverviewQuery).toHaveBeenCalledWith(
      'validToday',
      expect.objectContaining({ enabled: true })
    );
    expect(mockUseFilteredStampsOverviewQuery).toHaveBeenCalledWith(
      'validToday',
      expect.objectContaining({ enabled: false })
    );
  });
});

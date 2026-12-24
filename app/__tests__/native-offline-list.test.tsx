jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual('expo-router/react-navigation'),
  // Focus = mounted, blur = unmounted; the screens render without a navigator.
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
  useScrollToTop: jest.fn(),
}));

jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => ({ data: undefined, refetch: jest.fn() }) }));
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { RefreshControl } from 'react-native';
import { STAMP_SELECTION_FILL_MS } from '@/lib/stamp-selection-motion';
import StampsScreen from '@/app/(tabs)/index';
const mockPlay = jest.fn();
const mockRowRender = jest.fn();
let mockReducedMotion = false;
let mockEntries: { stamp: typeof stamp }[] = [];
jest.mock('@/hooks/use-reduce-motion', () => ({ useReduceMotion: () => mockReducedMotion }));
jest.mock('@/components/stamp-list-item', () => {
  const { StampListItem } = jest.requireActual('@/components/stamp-list-item');
  return {
    StampListItem: (props: React.ComponentProps<typeof StampListItem>) => {
      mockRowRender();
      return <StampListItem {...props} />;
    },
  };
});
const mockOverview = jest.fn();
const mockRecord = jest.fn(async () => undefined);
const stamp = { ID: 'stamp', number: '1', name: 'Brocken', hasVisited: false };
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => ({ canRecord: true, entries: mockEntries, record: mockRecord }) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn(async () => undefined) }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ accessToken: 'expired-offline-token', isAuthenticated: true, canPerformWrites: false, currentUserProfile: null }) }));
jest.mock('@/lib/hiking-group', () => ({ useHikingGroup: () => ({ groupUserIds: [], selectedFriendIds: [], selectedMembers: [] }) }));
jest.mock('@/lib/queries', () => ({
  useFilteredStampsOverviewQuery: () => mockOverview(),
  useGuestFilteredStampsOverviewQuery: () => ({ data: { stamps: [] } }),
}));
jest.mock('expo-location', () => ({ getForegroundPermissionsAsync: async () => ({ granted: false, status: 'undetermined' }) }));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/completion-confetti', () => ({ CompletionConfetti: () => null, useCompletionConfetti: () => ({ isVisible: false, play: mockPlay }) }));
jest.mock('@/components/stamping-success-toast', () => ({ StampingSuccessToast: () => null }));

beforeEach(() => {
  jest.useFakeTimers();
  mockReducedMotion = false;
  mockEntries = [];
  mockPlay.mockClear();
  mockRowRender.mockClear();
  mockOverview.mockReturnValue({ data: { stamps: [stamp] } });
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

it('allows native bulk recording while normal server writes remain disabled', async () => {
  await render(<StampsScreen />);
  await fireEvent(screen.getByTestId('stamp-list-item-stamp'), 'longPress');
  const button = screen.getByText('Stempeln (1)'); expect(button).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Entfernen (0)' })).toBeDisabled();
  await fireEvent.press(button);
  await waitFor(() => expect(mockRecord).toHaveBeenCalledWith(stamp));
});

it('replaces a paused empty list with offline guidance and resumes loading on reconnect', async () => {
  mockOverview.mockReturnValue({ isPending: true, isPaused: true });
  const view = await render(<StampsScreen />);
  expect(screen.getByText('Stempelstellen offline nicht verfügbar')).toBeTruthy();
  expect(screen.queryByText('Stempelstellen werden geladen …')).toBeNull();

  mockOverview.mockReturnValue({ isPending: true, isPaused: false });
  await view.rerender(<StampsScreen />);
  expect(screen.getByText('Stempelstellen werden geladen …')).toBeTruthy();

  mockOverview.mockReturnValue({ isPaused: true, data: { stamps: [stamp] } });
  await view.rerender(<StampsScreen />);
  expect(screen.getByTestId('stamp-list-item-stamp')).toBeTruthy();
});

function showProgress(visited: number) {
  const stamps = Array.from({ length: 222 }, (_, index) => ({
    ...stamp, ID: String(index + 1), number: String(index + 1), hasVisited: index >= 222 - visited,
  }));
  mockOverview.mockReturnValue({ data: { stamps }, refetch: jest.fn() });
}

async function advance(ms: number) {
  await act(() => { jest.advanceTimersByTime(ms); });
}

it('counts and replays without rendering stamp rows on each frame', async () => {
  showProgress(150);
  await render(<StampsScreen />);
  expect(screen.getByLabelText('150 von 222 besucht')).toBeTruthy();
  expect(screen.getByText('0 von 222 Stempelstellen')).toBeTruthy();
  await advance(500);
  expect(mockRowRender).toHaveBeenCalled();
  mockRowRender.mockClear();
  const intermediate = screen.getByText(/ von 222 Stempelstellen/).props.children;
  await advance(1000);
  expect(screen.getByText(/ von 222 Stempelstellen/).props.children).not.toBe(intermediate);
  expect(mockRowRender).not.toHaveBeenCalled();
  await advance(2500);
  expect(screen.getByText('150 von 222 Stempelstellen')).toBeTruthy();
  expect(screen.getByText('68%')).toBeTruthy();

  await act(async () => { screen.container.queryAll((node) => Boolean(node.props.refreshControl))[0].props.refreshControl.props.onRefresh(); });
  expect(screen.getByText('0 von 222 Stempelstellen')).toBeTruthy();
  await advance(4000);
  expect(screen.getByText('150 von 222 Stempelstellen')).toBeTruthy();
});

it('shows visit changes immediately with reduced motion', async () => {
  mockReducedMotion = true;
  showProgress(150);
  const view = await render(<StampsScreen />);
  expect(screen.getByText('150 von 222 Stempelstellen')).toBeTruthy();
  showProgress(149);
  await view.rerender(<StampsScreen />);
  expect(screen.getByText('149 von 222 Stempelstellen')).toBeTruthy();
});

it.each([300, 900])('waits for both the final count and offline confirmation at %i ms', async (delay) => {
  showProgress(221);
  const view = await render(<StampsScreen />);
  await advance(4000);
  await fireEvent(screen.getByTestId('stamp-list-item-1'), 'longPress');
  expect(screen.queryByTestId('stamp-progress-hero')).toBeNull();
  await fireEvent.press(screen.getByText('Stempeln (1)'));
  mockEntries = [{ stamp: { ...stamp, ID: '1' } }];
  showProgress(222);
  await view.rerender(<StampsScreen />);
  await act(async () => { jest.advanceTimersByTime(STAMP_SELECTION_FILL_MS); });
  expect(screen.getByText('221 von 222 Stempelstellen')).toBeTruthy();
  await advance(delay);
  expect(mockPlay).not.toHaveBeenCalled();
  mockEntries = [];
  await view.rerender(<StampsScreen />);
  if (delay < 650) expect(mockPlay).not.toHaveBeenCalled();
  await advance(Math.max(0, 700 - delay));
  expect(screen.getByText('222 von 222 Stempelstellen')).toBeTruthy();
  expect(mockPlay).toHaveBeenCalledTimes(1);
});

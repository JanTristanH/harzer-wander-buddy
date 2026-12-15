import { subscribeStampingSuccess } from '@/lib/stamping-feedback';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import StampsScreen from '@/app/(tabs)/index';

const mockCreate = jest.fn();
const mockDelete = jest.fn();
const mockVisits = jest.fn();
const mockInvalidate = jest.fn();
const mockPush = jest.fn();
const mockGoalParams: { badgeGoal?: string } = {};
const mockBadgeAlbum = jest.fn();
const mockSetParams = jest.fn();
const mockAuth = jest.fn();
const mockClient = { invalidateQueries: mockInvalidate };
const mockGroup = { groupUserIds: [], selectedFriendIds: [], selectedMembers: [] };
const baseStamps = [
  { ID: 'open', number: '2', name: 'Scharfenstein', hasVisited: false },
  { ID: 'visited', number: '3', name: 'Kruzifix', hasVisited: true },
];
let mockStamps = [...baseStamps];

jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => mockClient }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, setParams: mockSetParams }), useLocalSearchParams: () => mockGoalParams }));
jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => mockBadgeAlbum() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth() }));
jest.mock('@/lib/hiking-group', () => ({ useHikingGroup: () => mockGroup }));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/booklet-scanner', () => ({
  BookletScanner: ({ onClose }: { onClose: () => void }) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return <Pressable onPress={onClose}><Text>Scanner schließen</Text></Pressable>;
  },
}));
jest.mock('@/lib/api', () => ({
  createStamping: (...args: unknown[]) => mockCreate(...args),
  deleteStamping: (...args: unknown[]) => mockDelete(...args),
  fetchOwnStampings: (...args: unknown[]) => mockVisits(...args),
}));
jest.mock('@/lib/queries', () => ({
  useFilteredStampsOverviewQuery: () => ({ data: { stamps: mockStamps, lastVisited: null } }),
  useGuestFilteredStampsOverviewQuery: () => ({ data: { stamps: mockStamps, lastVisited: null } }),
}));
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: () => Promise.resolve({ granted: false }),
}));

async function openScreen() {
  render(<StampsScreen />);
  await act(async () => { jest.runAllTimers(); });
}
function hold(id: string) {
  fireEvent(screen.getByTestId(`stamp-list-item-${id}`), 'longPress');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStamps = [...baseStamps];
  delete mockGoalParams.badgeGoal;
  mockBadgeAlbum.mockReturnValue({data:undefined});
  jest.useFakeTimers();
  mockAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token', canPerformWrites: true, currentUserProfile: { id: 'self' } });
  mockCreate.mockImplementation(async (_token: string, id: string) => ({ ID: `visit-${id}` }));
  mockDelete.mockResolvedValue(null);
  mockInvalidate.mockResolvedValue(undefined);
  mockVisits.mockResolvedValue([]);
});
afterEach(() => { jest.useRealTimers(); });

it('shows only missing goal stamps and allows resetting the goal filter',async () => {
  mockGoalParams.badgeGoal = 'goethe';
  mockBadgeAlbum.mockReturnValue({data:{entries:[{id:'goethe',name:'Goethe im Harz',required:[{id:'open',visited:false},{id:'visited',visited:true}],progress:[]}]}});
  await openScreen();
  expect(screen.getByTestId('stamp-list-item-open')).toBeTruthy();
  expect(screen.queryByTestId('stamp-list-item-visited')).toBeNull();
  fireEvent.press(screen.getByLabelText('Zielfilter entfernen'));
  expect(mockSetParams).toHaveBeenCalledWith({badgeGoal:''});
});

it('uses the displayed regular stamp count for the percentage throughout the animation', async () => {
  mockStamps.push({ ID: 'special', number: '9001', name: 'Sonderstempel', hasVisited: true });
  try {
    render(<StampsScreen />);
    expect(screen.getByText('0 von 2 Stempelstellen')).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();

    await act(async () => { jest.runAllTimers(); });

    expect(screen.getByText('1 von 2 Stempelstellen')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
  } finally {
    mockStamps.pop();
  }
});

it('retargets progress from the displayed count when stamp data changes mid-animation', async () => {
  mockStamps = Array.from({ length: 20 }, (_, index) => ({
    ID: String(index),
    number: String(index + 1),
    name: `Stempel ${index + 1}`,
    hasVisited: true,
  }));
  const { rerender } = render(<StampsScreen />);
  await act(async () => { jest.advanceTimersByTime(300); });
  const count = Number.parseInt(screen.getByText(/^\d+ von 20 Stempelstellen$/).props.children, 10);
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(20);

  mockStamps = mockStamps.map((stamp, index) => ({ ...stamp, hasVisited: index < 3 }));
  rerender(<StampsScreen />);
  expect(screen.getByText(`${count} von 20 Stempelstellen`)).toBeTruthy();
  expect(screen.getByLabelText('Dein Fortschritt: 3 von 20 Stempelstellen')).toBeTruthy();

  await act(async () => { jest.runAllTimers(); });
  expect(screen.getByText('3 von 20 Stempelstellen')).toBeTruthy();
  expect(screen.getByText('15%')).toBeTruthy();
});

it('opens details normally, then toggles rows without navigation after holding', async () => {
  await openScreen();
  fireEvent.press(screen.getByTestId('stamp-list-item-open'));
  expect(mockPush).toHaveBeenCalledWith('/stamps/open');
  mockPush.mockClear();
  hold('open');
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  fireEvent.press(screen.getByTestId('stamp-list-item-visited'));
  expect(screen.getByText('2 ausgewählt')).toBeTruthy();
  fireEvent(screen.getByTestId('stamp-list-item-open'), 'pressIn');
  fireEvent.press(screen.getByTestId('stamp-list-item-open'));
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Auswahl beenden'));
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('hides the booklet scanner button while scrolling and opens the scanner once idle', async () => {
  await openScreen();
  const button = () => screen.queryByLabelText('Stempelheft per Kamera erfassen');
  const scroll = (y: number) => fireEvent.scroll(screen.getByTestId('stamp-list'), {
    nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 900 }, layoutMeasurement: { width: 390, height: 600 } },
  });

  expect(button()).toBeTruthy();
  scroll(100);
  expect(button()).toBeNull();
  act(() => jest.advanceTimersByTime(150));
  scroll(200);
  act(() => jest.advanceTimersByTime(150));
  expect(button()).toBeNull();
  act(() => jest.advanceTimersByTime(100));
  fireEvent.press(screen.getByLabelText('Stempelheft per Kamera erfassen'));
  expect(button()).toBeNull();
  fireEvent.press(screen.getByText('Scanner schließen'));
  expect(button()).toBeTruthy();
});

it('stamps every selected place including existing visits and exits selection', async () => {
  const confirmed = jest.fn();
  const unsubscribe = subscribeStampingSuccess(confirmed);
  await openScreen();
  hold('open');
  fireEvent.press(screen.getByTestId('stamp-list-item-visited'));
  await act(async () => { fireEvent.press(screen.getByText('Stempeln (2)')); });
  await act(async () => { jest.advanceTimersByTime(1250); });
  expect(mockCreate).toHaveBeenCalledTimes(2);
  expect(mockCreate).toHaveBeenCalledWith('test-token', 'open');
  expect(mockCreate).toHaveBeenCalledWith('test-token', 'visited');
  expect(mockDelete).not.toHaveBeenCalled();
  expect(mockInvalidate).toHaveBeenCalled();
  expect(screen.queryByText('2 Besuche gestempelt.')).toBeNull();
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
  expect(confirmed).toHaveBeenCalledTimes(1);
  expect(confirmed).toHaveBeenCalledWith({ owner: 'self', visitIds: ['visit-open', 'visit-visited'] });
  unsubscribe();
  await act(async () => { jest.advanceTimersByTime(2500); });
  expect(screen.queryByText('2 Besuche gestempelt.')).toBeNull();
});

it('keeps visits when cancelled and removes all own visits after confirmation', async () => {
  mockVisits.mockResolvedValue([{ ID: 'visit-1' }, { ID: 'visit-2' }]);
  await openScreen();
  hold('visited');
  await act(async () => { fireEvent.press(screen.getByText('Entfernen (1)')); });
  fireEvent.press(screen.getByText('Behalten'));
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('Entfernen (1)')); });
  await act(async () => { fireEvent.press(screen.getByText('Jetzt entfernen')); });
  expect(mockVisits).toHaveBeenCalledWith('test-token', 'visited', 'self');
  expect(mockDelete.mock.calls).toEqual([['test-token', 'visit-1'], ['test-token', 'visit-2']]);
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('retains failed places for retry and permits an intentional repeated visit', async () => {
  mockCreate.mockRejectedValueOnce(new Error('Network failure'));
  await openScreen();
  hold('open');
  await act(async () => { fireEvent.press(screen.getByText('Stempeln (1)')); });
  await act(async () => { jest.advanceTimersByTime(1250); });
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(screen.getByText('0 erledigt. 1 fehlgeschlagen. Bitte erneut versuchen.')).toBeTruthy();
  mockVisits.mockResolvedValue([{ ID: 'already-created' }]);
  await act(async () => { fireEvent.press(screen.getByText('Stempeln (1)')); });
  await act(async () => { jest.advanceTimersByTime(1250); });
  expect(mockCreate).toHaveBeenCalledTimes(2);
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('disables mutations while offline', async () => {
  mockAuth.mockReturnValue({ isAuthenticated: true, canPerformWrites: false });
  await openScreen();
  hold('open');
  expect(screen.getByText('Stempeln und Entfernen sind nur online möglich.')).toBeTruthy();
  fireEvent.press(screen.getByText('Stempeln (1)'));
  expect(mockCreate).not.toHaveBeenCalled();
});

it('does not delete any visits if preparation fails', async () => {
  mockVisits.mockRejectedValueOnce(new Error('Offline'));
  await openScreen();
  hold('visited');
  await act(async () => { fireEvent.press(screen.getByText('Entfernen (1)')); });
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByText('Besuche konnten nicht geladen werden. Bitte erneut versuchen.')).toBeTruthy();
});

it('starts empty selection from the header button without a long press', async () => {
  await openScreen();
  fireEvent.press(screen.getByLabelText('Stempelstellen auswählen'));
  expect(screen.getByText('0 ausgewählt')).toBeTruthy();
  expect(screen.queryByTestId('stamp-progress-hero')).toBeNull();
  fireEvent.press(screen.getByTestId('stamp-list-item-open'));
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Auswahl beenden'));
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('takes guests to login instead of enabling unauthenticated selection', async () => {
  mockAuth.mockReturnValue({ isAuthenticated: false, canPerformWrites: false });
  await openScreen();
  expect(screen.queryByText('2 gesamt')).toBeNull();
  fireEvent.press(screen.getByLabelText('Stempelstellen auswählen'));
  expect(mockPush).toHaveBeenCalledWith('/login');
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
  expect(mockCreate).not.toHaveBeenCalled();
});

import { subscribeStampingSuccess } from '@/lib/stamping-feedback';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { AppState, DeviceEventEmitter, FlatList, Platform } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import StampsScreen from '@/app/(tabs)/index';

const mockOfflineVisits = jest.fn();
const mockHaptic = jest.fn();
// The cards change on the UI thread, which the default mock never runs.
jest.mock('react-native-worklets', () => {
  const run = (work: (...args: unknown[]) => void, ...args: unknown[]) => work(...args);
  return { ...jest.requireActual('react-native-worklets'), scheduleOnUI: run, scheduleOnRN: run };
});
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => mockOfflineVisits() }));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: (kind: string) => mockHaptic(kind) }));

const mockCreate = jest.fn();
const mockDelete = jest.fn();
const mockVisits = jest.fn();
const mockOwnVisits = jest.fn();
const mockUpdateDates = jest.fn();
const mockInvalidate = jest.fn();
const mockPush = jest.fn();
const mockGoalParams: { badgeGoal?: string } = {};
const mockBadgeAlbum = jest.fn();
const mockSetParams = jest.fn();
const mockAuth = jest.fn();
const mockClient = { invalidateQueries: mockInvalidate, getQueriesData: () => [] };
const mockGroup = { groupUserIds: [], selectedFriendIds: [], selectedMembers: [] };
const mockStamps: { ID: string; number: string; name: string; hasVisited: boolean; stampType?: string }[] = [
  { ID: 'open', number: '2', name: 'Scharfenstein', hasVisited: false },
  { ID: 'visited', number: '3', name: 'Kruzifix', hasVisited: true },
];

jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual('expo-router/react-navigation'),
  // Focus = mounted, blur = unmounted; the screens render without a navigator.
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
  useScrollToTop: jest.fn(),
}));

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
jest.mock('@/components/visit-day-field', () => ({
  VisitDayField: ({ onChange }: { onChange: (day: Date) => void }) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return <Pressable onPress={() => onChange(new Date(2024, 4, 3))}><Text>3. Mai wählen</Text></Pressable>;
  },
}));
jest.mock('@/lib/api', () => ({
  createStamping: (...args: unknown[]) => mockCreate(...args),
  deleteStamping: (...args: unknown[]) => mockDelete(...args),
  fetchOwnStampings: (...args: unknown[]) => mockVisits(...args),
  fetchOwnVisits: (...args: unknown[]) => mockOwnVisits(...args),
  updateStampingDates: (...args: unknown[]) => mockUpdateDates(...args),
}));
jest.mock('@/lib/queries', () => ({
  useFilteredStampsOverviewQuery: (filter: string) => ({ data: { stamps: filter === 'relocated' ? [] : mockStamps, lastVisited: null } }),
  useGuestFilteredStampsOverviewQuery: () => ({ data: { stamps: mockStamps, lastVisited: null } }),
}));
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: () => Promise.resolve({ granted: false }),
}));

async function openScreen() {
  await render(<StampsScreen />);
  // Past the opening animations, before the cards change on their own.
  await act(async () => { jest.advanceTimersByTime(5000); });
}
// Without the cards only the padding of the intro row is left.
const layoutIntroWithoutCards = () => fireEvent(screen.getByTestId('stamp-hero-slot').parent!.parent!, 'layout', { nativeEvent: { layout: { height: 12 } } });
async function hold(id: string) {
  await fireEvent(screen.getByTestId(`stamp-list-item-${id}`), 'longPress');
}

async function swipe(id: string, translationX: number) {
  const testID = `stamp-swipe-${id}`;
  await fireEvent(screen.getByTestId(testID), 'layout', { nativeEvent: { layout: { width: 350 } } });
  fireGestureHandler(getByGestureTestId(testID), [
    { state: State.BEGAN, translationX: 0 },
    { state: State.ACTIVE, translationX },
    { state: State.END, translationX },
  ]);
  jest.runAllTicks();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockOfflineVisits.mockReturnValue({ entries: [], canRecord: false });
  mockHaptic.mockResolvedValue(undefined);
  delete mockGoalParams.badgeGoal;
  mockBadgeAlbum.mockReturnValue({data:undefined});
  jest.useFakeTimers();
  mockAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token', canPerformWrites: true, currentUserProfile: { id: 'self' } });
  mockCreate.mockImplementation(async (_token: string, id: string) => ({ ID: `visit-${id}` }));
  mockDelete.mockResolvedValue(null);
  mockInvalidate.mockResolvedValue(undefined);
  mockVisits.mockResolvedValue(new Map());
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('shows only missing goal stamps and allows resetting the goal filter',async () => {
  mockGoalParams.badgeGoal = 'goethe';
  mockBadgeAlbum.mockReturnValue({data:{entries:[{id:'goethe',name:'Goethe im Harz',required:[{id:'open',visited:false},{id:'visited',visited:true}],progress:[]}]}});
  await openScreen();
  expect(screen.getByTestId('stamp-list-item-open')).toBeTruthy();
  expect(screen.queryByTestId('stamp-list-item-visited')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Zielfilter entfernen'));
  expect(mockSetParams).toHaveBeenCalledWith({badgeGoal:''});
});

it('leads from the next badge goal to the badge album and the map', async () => {
  mockBadgeAlbum.mockReturnValue({ data: { entries: [{ id: 'goethe', name: 'Goethe im Harz', frame: 'goethe', required: [{ id: 'open', visited: false }, { id: 'visited', visited: true }], progress: [{ label: 'Pflichtstellen', current: 1, total: 2 }] }] } });
  await openScreen();
  // The goal waits behind the progress card until it is brought to the front.
  expect(screen.queryByTestId('next-goal-card')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Nächstes Sammelziel, Karte 2 von 2'));
  const goal = within(screen.getByTestId('next-goal-card'));
  expect(goal.getByText('Noch 1 Stempel')).toBeTruthy();
  // Former places replace the list, not the goal.
  await fireEvent.press(screen.getByText('Verlegt'));
  expect(screen.queryByTestId('stamp-list-item-open')).toBeNull();
  expect(goal.getByText('Noch 1 Stempel')).toBeTruthy();
  await fireEvent.press(goal.getByLabelText('Fehlende Stempel auf der Karte zeigen'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/map', params: { badgeGoal: 'goethe', goalRequest: expect.any(String) } });
  await fireEvent.press(goal.getByText('Alle Abzeichen ansehen →'));
  expect(mockPush).toHaveBeenCalledWith('/profile/badges');
  expect(mockSetParams).not.toHaveBeenCalled();
});

it('shows missing special stamps of a badge goal', async () => {
  mockGoalParams.badgeGoal = 'border';
  mockBadgeAlbum.mockReturnValue({data:{entries:[{id:'border',name:'Grenzweg',required:[{id:'special',visited:false}],progress:[]}]}});
  mockStamps.push({ ID: 'special', number: '9901', name: 'Jungborn', stampType: 'special', hasVisited: false });
  try {
    await openScreen();
    expect(screen.getByTestId('stamp-list-item-special')).toBeTruthy();
    expect(screen.queryByTestId('stamp-list-item-open')).toBeNull();
  } finally {
    mockStamps.pop();
  }
});

it('keeps a selection when search shows all types and ends it when narrowed to regular stamps', async () => {
  mockStamps.push({ ID: 'special', number: '9901', name: 'Jungborn', stampType: 'special', hasVisited: false });
  try {
    await openScreen();
    await fireEvent.changeText(screen.getByLabelText('Stempelstellen nach Nummer oder Ort suchen'), 'jungborn');
    await hold('special');
    await fireEvent.press(screen.getByRole('button', { name: 'Alle Arten', selected: true }));
    expect(screen.getByText('1 ausgewählt')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Regulär', selected: false }));
    expect(screen.queryByText('1 ausgewählt')).toBeNull();
  } finally {
    mockStamps.pop();
  }
});

it('opens details normally, then toggles rows without navigation after holding', async () => {
  await openScreen();
  await fireEvent.press(screen.getByTestId('stamp-list-item-open'));
  expect(mockPush).toHaveBeenCalledWith('/stamps/open');
  mockPush.mockClear();
  await hold('open');
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('stamp-list-item-visited'));
  expect(screen.getByText('2 ausgewählt')).toBeTruthy();
  await fireEvent(screen.getByTestId('stamp-list-item-open'), 'pressIn');
  await fireEvent.press(screen.getByTestId('stamp-list-item-open'));
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Auswahl beenden'));
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('hides the progress card during an active search and restores it afterwards', async () => {
  await openScreen();
  const card = () => screen.queryByTestId('stamp-progress-hero');
  const search = screen.getByLabelText('Stempelstellen nach Nummer oder Ort suchen');

  expect(card()).toBeTruthy();
  await fireEvent(search, 'focus');
  expect(card()).toBeNull();
  await fireEvent(search, 'blur');
  expect(card()).toBeTruthy();

  // Results stay in focus after the keyboard closes.
  await fireEvent(search, 'focus');
  await fireEvent.changeText(search, 'Scharfenstein');
  await fireEvent(search, 'blur');
  expect(card()).toBeNull();

  // Selecting a result keeps the search and leaves the card hidden on cancel.
  await hold('open');
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Auswahl beenden'));
  expect(search.props.value).toBe('Scharfenstein');
  expect(card()).toBeNull();

  // The input must survive the layout change, otherwise the keyboard would close.
  expect(screen.getByLabelText('Stempelstellen nach Nummer oder Ort suchen')).toBe(search);
  await fireEvent.changeText(search, '');
  expect(card()).toBeTruthy();
});

describe('leaving the search field', () => {
  const search = () => screen.getByLabelText('Stempelstellen nach Nummer oder Ort suchen');
  const card = () => screen.queryByTestId('stamp-progress-hero');
  const closeKeyboard = () => act(async () => { DeviceEventEmitter.emit('keyboardDidHide'); });
  const touchBeside = () => fireEvent(screen.getByTestId('stamps-fixed-header'), 'touchEnd', { stopPropagation: jest.fn() });

  it('returns the cards when Android closes the keyboard, but keeps results', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    await openScreen();
    await fireEvent(search(), 'focus');
    expect(card()).toBeNull();
    await closeKeyboard();
    expect(card()).toBeTruthy();

    await fireEvent(search(), 'focus');
    await fireEvent.changeText(search(), 'Scharfenstein');
    await closeKeyboard();
    expect(card()).toBeNull();
    expect(screen.queryByTestId('stamp-list-item-visited')).toBeNull();
    await screen.unmount();
    platform.restore();
  });

  it('shows the cards even if the keyboard moved the list a little', async () => {
    await openScreen();
    await fireEvent(screen.getByTestId('stamp-hero'), 'layout', { nativeEvent: { layout: { height: 170 } } });
    await fireEvent(search(), 'focus');
    await layoutIntroWithoutCards();
    await fireEvent.scroll(screen.getByTestId('stamp-list'), { nativeEvent: { contentOffset: { y: 13 } } });
    const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
    await touchBeside();
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
  });

  it('waits for the end of a scroll before the cards move the rows', async () => {
    await openScreen();
    await fireEvent(search(), 'focus');
    const list = screen.getByTestId('stamp-list');
    const event = { nativeEvent: { contentOffset: { y: 0 } } };
    await fireEvent(list, 'scrollBeginDrag', event);
    await fireEvent(list, 'touchCancel', event);
    expect(card()).toBeNull();
    await fireEvent(list, 'scrollEndDrag', event);
    expect(card()).toBeTruthy();
  });

  it('reports the new layout to the sticky search bar when cards return above a scrolled list', async () => {
    await openScreen();
    await fireEvent(screen.getByTestId('stamp-hero'), 'layout', { nativeEvent: { layout: { height: 170 } } });
    await fireEvent(search(), 'focus');
    await layoutIntroWithoutCards();
    await fireEvent.scroll(screen.getByTestId('stamp-list'), { nativeEvent: { contentOffset: { y: 400 } } });
    const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
    await touchBeside();
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 570, animated: false });
    await act(async () => { jest.advanceTimersByTime(150); });
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 569, animated: false });
  });

  it('ignores the keyboard on iOS, where a floating one also counts as closed', async () => {
    await openScreen();
    await fireEvent(search(), 'focus');
    await closeKeyboard();
    expect(card()).toBeNull();
  });

  it('returns the cards after a touch beside an empty search only', async () => {
    await openScreen();
    await fireEvent(search(), 'focus');
    await fireEvent.changeText(search(), 'Scharfenstein');
    await touchBeside();
    expect(card()).toBeNull();
    await fireEvent.changeText(search(), '');
    expect(card()).toBeNull();
    await touchBeside();
    expect(card()).toBeTruthy();
  });
});

it('keeps the visible rows in place when the search toggles a card scrolled out of view', async () => {
  const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
  await openScreen();
  const card = () => screen.queryByTestId('stamp-progress-hero');
  const search = screen.getByLabelText('Stempelstellen nach Nummer oder Ort suchen');
  await fireEvent(screen.getByTestId('stamp-hero'), 'layout', { nativeEvent: { layout: { height: 170 } } });
  await fireEvent.scroll(screen.getByTestId('stamp-list'), {
    nativeEvent: { contentOffset: { x: 0, y: 600 }, contentSize: { width: 390, height: 2000 }, layoutMeasurement: { width: 390, height: 600 } },
  });

  // Removing the card during the keyboard animation makes iOS scroll the list.
  await fireEvent(search, 'focus');
  expect(card()).toBeTruthy();
  await act(() => jest.advanceTimersByTime(500));
  expect(card()).toBeNull();
  expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 430, animated: false });
  await layoutIntroWithoutCards();

  await fireEvent(search, 'blur');
  expect(card()).toBeTruthy();
  expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 600, animated: false });
});

it('hides the booklet scanner button while scrolling and opens the scanner once idle', async () => {
  await openScreen();
  const button = () => screen.queryByLabelText('Stempelheft per Kamera erfassen');
  const scroll = async (y: number) => await fireEvent.scroll(screen.getByTestId('stamp-list'), {
    nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 900 }, layoutMeasurement: { width: 390, height: 600 } },
  });

  expect(button()).toBeTruthy();
  await scroll(100);
  expect(button()).toBeNull();
  await act(() => jest.advanceTimersByTime(150));
  await scroll(200);
  await act(() => jest.advanceTimersByTime(150));
  expect(button()).toBeNull();
  await act(() => jest.advanceTimersByTime(100));
  await fireEvent.press(screen.getByLabelText('Stempelheft per Kamera erfassen'));
  expect(button()).toBeNull();
  await fireEvent.press(screen.getByText('Scanner schließen'));
  expect(button()).toBeTruthy();
});

it('keeps the booklet scanner button hidden while the finger rests mid-drag', async () => {
  await openScreen();
  const button = () => screen.queryByLabelText('Stempelheft per Kamera erfassen');
  const list = () => screen.getByTestId('stamp-list');
  const nativeEvent = { contentOffset: { x: 0, y: 100 }, contentSize: { width: 390, height: 900 }, layoutMeasurement: { width: 390, height: 600 } };

  await fireEvent(list(), 'scrollBeginDrag', { nativeEvent });
  await fireEvent.scroll(list(), { nativeEvent });
  await act(() => jest.advanceTimersByTime(1000));
  expect(button()).toBeNull();

  await fireEvent(list(), 'scrollEndDrag', { nativeEvent });
  await act(() => jest.advanceTimersByTime(150));
  expect(button()).toBeNull();
  await act(() => jest.advanceTimersByTime(100));
  expect(button()).toBeTruthy();
});

it('shows the booklet scanner button again after a cancelled drag without an end event', async () => {
  // Android sends no onScrollEndDrag when the gesture is cancelled (ACTION_CANCEL).
  await openScreen();
  const button = () => screen.queryByLabelText('Stempelheft per Kamera erfassen');
  const nativeEvent = { contentOffset: { x: 0, y: 100 }, contentSize: { width: 390, height: 900 }, layoutMeasurement: { width: 390, height: 600 } };

  await fireEvent(screen.getByTestId('stamp-list'), 'scrollBeginDrag', { nativeEvent });
  await fireEvent.scroll(screen.getByTestId('stamp-list'), { nativeEvent });
  await act(() => jest.advanceTimersByTime(1400));
  expect(button()).toBeNull();
  await act(() => jest.advanceTimersByTime(100));
  expect(button()).toBeTruthy();
});

it('ends a drag when momentum stops or the app is interrupted', async () => {
  await openScreen();
  // React Native's Jest preset mocks AppState; replay its registered change listeners.
  const appStateListeners = jest.mocked(AppState.addEventListener).mock.calls
    .filter(([type]) => type === 'change')
    .map(([, listener]) => listener as (state: string) => void);
  const button = () => screen.queryByLabelText('Stempelheft per Kamera erfassen');
  const list = () => screen.getByTestId('stamp-list');
  const nativeEvent = { contentOffset: { x: 0, y: 100 }, contentSize: { width: 390, height: 900 }, layoutMeasurement: { width: 390, height: 600 } };

  await fireEvent(list(), 'scrollBeginDrag', { nativeEvent });
  await fireEvent(list(), 'momentumScrollEnd', { nativeEvent });
  await act(() => jest.advanceTimersByTime(200));
  expect(button()).toBeTruthy();

  await fireEvent(list(), 'scrollBeginDrag', { nativeEvent });
  await act(() => appStateListeners.forEach((listener) => listener('background')));
  await act(() => jest.advanceTimersByTime(200));
  expect(button()).toBeTruthy();
});

it('reveals both actions, disables the unavailable one, and stamps on a full left swipe', async () => {
  await openScreen();
  await act(async () => { await swipe('open', -100); });
  expect(screen.getByRole('button', { name: 'Stempeln' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Stempel entfernen' })).toBeDisabled();
  expect(mockCreate).not.toHaveBeenCalled();

  await act(async () => { await swipe('open', -200); });
  expect(mockCreate.mock.calls).toEqual([['test-token', 'open']]);
  expect(screen.queryByText('1 Besuch gestempelt.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Stempeln' })).toBeNull();
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
});

it('closes open swipe actions when tapping another row or switching filters', async () => {
  await openScreen();
  await act(async () => { await swipe('open', -100); });
  await fireEvent.press(screen.getByTestId('stamp-list-item-visited'));
  expect(screen.queryByRole('button', { name: 'Stempeln' })).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('stamp-list-item-visited'));
  expect(mockPush).toHaveBeenCalledWith('/stamps/visited');

  await act(async () => { await swipe('visited', -100); });
  await fireEvent.press(screen.getByRole('button', { name: 'Regulär' }));
  expect(screen.getByTestId('stamp-list-item-visited')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Stempel entfernen' })).toBeNull();
});

it('allows another visit and confirmed removal on a visited place', async () => {
  mockVisits.mockResolvedValue(new Map([['visited', ['visit-1']]]));
  await openScreen();
  await act(async () => { await swipe('visited', -100); });
  expect(screen.getByRole('button', { name: 'Stempeln' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Stempel entfernen' })).toBeEnabled();
  expect(mockCreate).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Stempeln' }));
  expect(mockCreate.mock.calls).toEqual([['test-token', 'visited']]);
  await act(async () => { await swipe('visited', -300); });
  expect(mockCreate.mock.calls).toEqual([['test-token', 'visited'], ['test-token', 'visited']]);
  expect(mockVisits).not.toHaveBeenCalled();

  await act(async () => { await swipe('visited', -100); });
  await fireEvent.press(screen.getByRole('button', { name: 'Stempel entfernen' }));
  expect(mockVisits).toHaveBeenCalledWith('test-token', ['visited'], 'self');
  expect(screen.getByText('1 Besuch an dieser Stempelstelle wird entfernt.')).toBeTruthy();
  expect(mockDelete).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Jetzt entfernen'));
  expect(mockDelete).toHaveBeenCalledWith('test-token', 'visit-1');
  expect(screen.getByText('1 Besuch entfernt.')).toBeTruthy();
});

it('stamps every selected place including existing visits and exits selection', async () => {
  const confirmed = jest.fn();
  const unsubscribe = subscribeStampingSuccess(confirmed);
  await openScreen();
  await hold('open');
  await fireEvent.press(screen.getByTestId('stamp-list-item-visited'));
  await fireEvent.press(screen.getByText('Stempeln (2)'));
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

it('reports removed and stamped visits without waiting for the reload', async () => {
  mockInvalidate.mockReturnValue(new Promise(() => undefined));
  mockVisits.mockResolvedValue(new Map([['visited', ['visit-1']]]));
  await openScreen();
  await hold('visited');
  await fireEvent.press(screen.getByText('Entfernen (1)'));
  await fireEvent.press(screen.getByText('Jetzt entfernen'));
  expect(screen.getByText('1 Besuch entfernt.')).toBeTruthy();
  await hold('open');
  await fireEvent.press(screen.getByText('Stempeln (1)'));
  await act(async () => { jest.advanceTimersByTime(1250); });
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
  expect(mockInvalidate).toHaveBeenCalledTimes(2);
});

it('keeps visits when cancelled and removes all own visits after confirmation', async () => {
  mockVisits.mockResolvedValue(new Map([['visited', ['visit-1', 'visit-2']]]));
  await openScreen();
  await hold('visited');
  await fireEvent.press(screen.getByText('Entfernen (1)'));
  await fireEvent.press(screen.getByText('Behalten'));
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  await fireEvent.press(screen.getByText('Entfernen (1)'));
  await fireEvent.press(screen.getByText('Jetzt entfernen'));
  expect(mockVisits).toHaveBeenCalledWith('test-token', ['visited'], 'self');
  expect(mockDelete.mock.calls).toEqual([['test-token', 'visit-1'], ['test-token', 'visit-2']]);
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('retains failed places for retry and permits an intentional repeated visit', async () => {
  mockCreate.mockRejectedValueOnce(new Error('Network failure'));
  await openScreen();
  await hold('open');
  await fireEvent.press(screen.getByText('Stempeln (1)'));
  await act(async () => { jest.advanceTimersByTime(1250); });
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(screen.getByText('0 erledigt. 1 fehlgeschlagen. Bitte erneut versuchen.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Stempeln (1)'));
  await act(async () => { jest.advanceTimersByTime(1250); });
  expect(mockCreate).toHaveBeenCalledTimes(2);
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('disables mutations while offline', async () => {
  mockAuth.mockReturnValue({ isAuthenticated: true, canPerformWrites: false });
  await openScreen();
  await hold('open');
  expect(screen.getByText('Stempeln, Datum ändern und Entfernen sind nur online möglich.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Stempeln (1)'));
  expect(mockCreate).not.toHaveBeenCalled();
});

it('does not delete any visits if preparation fails', async () => {
  mockVisits.mockRejectedValueOnce(new Error('Offline'));
  await openScreen();
  await hold('visited');
  await fireEvent.press(screen.getByText('Entfernen (1)'));
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByText('Besuche konnten nicht geladen werden. Bitte erneut versuchen.')).toBeTruthy();
});

it('starts empty selection from the header button without a long press', async () => {
  await openScreen();
  await fireEvent.press(screen.getByLabelText('Stempelstellen auswählen'));
  expect(screen.getByText('0 ausgewählt')).toBeTruthy();
  expect(screen.queryByTestId('stamp-progress-hero')).toBeNull();
  await fireEvent.press(screen.getByTestId('stamp-list-item-open'));
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Auswahl beenden'));
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
});

it('takes guests to login instead of enabling unauthenticated selection', async () => {
  mockAuth.mockReturnValue({ isAuthenticated: false, canPerformWrites: false });
  await openScreen();
  expect(screen.queryByText('2 gesamt')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Stempelstellen auswählen'));
  expect(mockPush).toHaveBeenCalledWith('/login');
  expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
  expect(mockCreate).not.toHaveBeenCalled();
});

it('reports one more scroll position when the shortened list takes the search bar out of its sticky place', async () => {
  await openScreen();
  const list = screen.getByTestId('stamp-list');
  const scroll = (y: number) => fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y } } });
  const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
  // Leaving the top step by step needs no correction.
  await scroll(900);
  await scroll(150);
  await scroll(120);
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(scrollToOffset).not.toHaveBeenCalled();
  // Without it, React Native keeps the touch area of the filters at the former position.
  await scroll(900);
  await scroll(100);
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(scrollToOffset).toHaveBeenCalledTimes(1);
  expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 99, animated: false });
  await scroll(900);
  await scroll(0);
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(scrollToOffset).toHaveBeenNthCalledWith(2, { offset: 1, animated: false });
  expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
});

it('keeps the selection header and its actions outside the scrolling list', async () => {
  await openScreen();
  const list = () => screen.getByTestId('stamp-list');
  const header = () => screen.getByTestId('stamps-fixed-header');
  const scroll = async (y: number) => await fireEvent.scroll(list(), {
    nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 2000 }, layoutMeasurement: { width: 390, height: 600 } },
  });

  expect(list().props.stickyHeaderIndices).toEqual([1]);
  // Leaving the selection must not switch Android subview clipping at runtime.
  expect(list().props.removeClippedSubviews).toBe(false);
  expect(within(header()).getByLabelText('Stempelstellen auswählen')).toBeTruthy();
  expect(within(list()).queryByLabelText('Stempelstellen auswählen')).toBeNull();
  await scroll(800);
  await fireEvent.press(within(header()).getByLabelText('Stempelstellen auswählen'));

  // Without any sticky header the list loses its scroll position and misplaces the search bar afterwards.
  expect(list().props.stickyHeaderIndices).toEqual([0]);
  expect(within(header()).getByTestId('stamp-selection-toolbar')).toBeTruthy();
  expect(within(list()).queryByTestId('stamp-selection-toolbar')).toBeNull();
  expect(screen.getAllByTestId('stamp-selection-toolbar')).toHaveLength(1);
  expect(screen.getByTestId('stamp-list-item-open')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('stamp-list-item-open'));
  await scroll(1200);
  expect(within(header()).getByText('1 ausgewählt')).toBeTruthy();
  await fireEvent.press(within(header()).getByText('Stempeln (1)'));
  await act(async () => { jest.advanceTimersByTime(1250); });
  expect(mockCreate).toHaveBeenCalledWith('test-token', 'open');
  expect(list().props.stickyHeaderIndices).toEqual([1]);
  expect(within(header()).getByLabelText('Stempelstellen auswählen')).toBeTruthy();
});

it.each([true, false])('celebrates a locally saved selection without refetching (offline=%s)', async (isOffline) => {
  const record = jest.fn().mockResolvedValue(undefined);
  mockOfflineVisits.mockReturnValue({ isNative: true, entries: [], canRecord: true, record });
  mockAuth.mockReturnValue({ ...mockAuth(), isOffline, canPerformWrites: !isOffline });
  const confirmed = jest.fn();
  const unsubscribe = subscribeStampingSuccess(confirmed);
  try {
    await openScreen();
    await hold('open');
    await fireEvent.press(screen.getByText('Stempeln (1)'));
    await act(async () => { jest.advanceTimersByTime(1250); });
    expect(record).toHaveBeenCalledWith(mockStamps[0]);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockInvalidate).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
    expect(mockHaptic).toHaveBeenCalledWith('success');
    expect(screen.getByTestId('stamp-selection-celebration', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryAllByText('1 Besuch auf diesem Gerät gespeichert.')).toHaveLength(isOffline ? 1 : 0);
  } finally {
    unsubscribe();
  }
});

it('keeps the rolling count in flight when sync clears a pending visit', async () => {
  mockOfflineVisits.mockReturnValue({ entries: [{ stamp: mockStamps[1] }], canRecord: true });
  const view = await render(<StampsScreen />);
  await act(async () => { jest.advanceTimersByTime(150); });
  expect(screen.getByText('0 von 2 Stempelstellen')).toBeTruthy();
  mockOfflineVisits.mockReturnValue({ entries: [], canRecord: true });
  await view.rerender(<StampsScreen />);
  expect(screen.getByText('0 von 2 Stempelstellen')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(4000); });
  expect(screen.getByText('1 von 2 Stempelstellen')).toBeTruthy();
});

it('reports a local write failure without celebrating or refetching', async () => {
  const record = jest.fn().mockRejectedValue(new Error('storage full'));
  mockOfflineVisits.mockReturnValue({ isNative: true, entries: [], canRecord: true, record });
  await openScreen();
  await act(async () => { await swipe('open', -100); });
  await fireEvent.press(screen.getByRole('button', { name: 'Stempeln' }));
  expect(record).toHaveBeenCalled();
  expect(screen.getByText(/1 fehlgeschlagen/)).toBeTruthy();
  expect(mockHaptic.mock.calls).toEqual([['error']]);
  expect(mockInvalidate).not.toHaveBeenCalled();
});

describe('redating selected visits', () => {
  const visitedAt = new Date(2025, 5, 10, 14, 30).toISOString();
  const moved = [{ id: 'visit-1', visitedAt: new Date(2024, 4, 3, 14, 30).toISOString() }];

  async function redate() {
    await openScreen();
    await hold('open');
    await fireEvent.press(screen.getByTestId('stamp-list-item-visited'));
    await fireEvent.press(screen.getByText('Datum ändern (1)'));
    expect(screen.getByText('1 Stelle ohne Besuch bleibt ungestempelt.')).toBeTruthy();
    expect(mockUpdateDates).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('3. Mai wählen'));
    await fireEvent.press(screen.getByText('Übernehmen'));
    expect(mockUpdateDates.mock.calls).toEqual([['test-token', moved]]);
    // Success is reported before the server answers.
    expect(screen.getByText('1 Besuch auf den 3. Mai 2024 umdatiert.')).toBeTruthy();
    expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
  }

  beforeEach(() => {
    mockOwnVisits.mockResolvedValue(new Map([['open', []], ['visited', [{ ID: 'visit-1', visitedAt }]]]));
  });

  it('reports success at once and refreshes after the server confirmed', async () => {
    let confirm!: () => void;
    mockUpdateDates.mockReturnValue(new Promise<void>((resolve) => { confirm = resolve; }));
    await redate();
    expect(mockInvalidate).not.toHaveBeenCalled();
    await act(async () => { confirm(); });
    expect(mockInvalidate).toHaveBeenCalled();
    expect(screen.queryByTestId('stamp-selection-toolbar')).toBeNull();
  });

  it('withdraws the success and restores the selection when the server refuses', async () => {
    let refuse!: (error: Error) => void;
    mockUpdateDates.mockReturnValue(new Promise<void>((_, reject) => { refuse = reject; }));
    await redate();
    await act(async () => { refuse(new Error('500')); });
    expect(screen.getByText('Das Datum konnte nicht gespeichert werden. Bitte erneut versuchen.')).toBeTruthy();
    expect(screen.queryByText('1 Besuch auf den 3. Mai 2024 umdatiert.')).toBeNull();
    expect(screen.getByText('2 ausgewählt')).toBeTruthy();
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it('leaves places with several visits alone', async () => {
    mockOwnVisits.mockResolvedValue(new Map([['visited', [{ ID: 'visit-1', visitedAt }, { ID: 'visit-2', visitedAt }]]]));
    await openScreen();
    await hold('visited');
    await fireEvent.press(screen.getByText('Datum ändern (1)'));
    expect(screen.getByText('Stellen mit mehreren Besuchen lassen sich nicht gemeinsam umdatieren.')).toBeTruthy();
    expect(screen.queryByText('Übernehmen')).toBeNull();
    expect(mockUpdateDates).not.toHaveBeenCalled();
  });
});

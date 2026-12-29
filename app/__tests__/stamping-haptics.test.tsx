import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import StampDetailScreen from '@/app/stamps/[id]';
import { StampingSuccessCard } from '@/components/stamping-success-card';
import type { StampingFeedback } from '@/lib/stamping-feedback';

const mockCreate = jest.fn();
const mockRecord = jest.fn();
let mockCanRecord = false;
const mockClient = new (jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query').QueryClient)();
const mockStampQuery = {
  data: {
    stamp: { ID: 'stamp-1', number: '9', name: 'Brockenhaus', hasVisited: false, latitude: 51.8, longitude: 10.6 },
    nearbyStamps: [], nearbyParking: [], myVisits: [], friendVisits: [], myNote: null,
  },
  error: null, isPending: false, isFetching: false, refetch: jest.fn(),
};
const mockAuth = { accessToken: 'token', canPerformWrites: true, currentUserProfile: { id: 'user-1', name: 'Alex' }, isAuthenticated: true, isOffline: false, logout: jest.fn() };
const mockClaims = { sub: 'user-1' };
const mockGroup = { groupUserIds: ['user-1'], selectedFriendIds: [], selectedMembers: [], groupMembers: [] };
const mockHeader = { backgroundStyle: {}, didPull: { current: false }, gesture: {}, onScroll: jest.fn(), scrollRef: jest.fn(), onScrollBeginDrag: jest.fn(), onScrollEndDrag: jest.fn() };

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(async () => undefined), selectionAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' } }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
jest.mock('@/lib/api', () => ({ ...jest.requireActual('@/lib/api'), createStamping: (...args: unknown[]) => mockCreate(...args) }));
jest.mock('@tanstack/react-query', () => ({ ...jest.requireActual('@tanstack/react-query'), useQueryClient: () => mockClient }));
jest.mock('@/hooks/use-open-tab', () => ({ useOpenTab: () => jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), usePreventRemove: () => jest.fn(), useLocalSearchParams: () => ({ id: 'stamp-1' }) }));
jest.mock('expo-router/react-navigation', () => ({ useIsFocused: () => true }));
jest.mock('expo-location', () => ({ requestForegroundPermissionsAsync: jest.fn(), getCurrentPositionAsync: jest.fn() }));
jest.mock('expo-linking', () => ({ createURL: (path: string) => path }));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('react-native-markdown-display', () => () => null);
jest.mock('react-native-gesture-handler', () => {
  const gesture = new Proxy({}, { get: (_target, _key, receiver) => () => receiver });
  return {
    Gesture: { Pan: () => gesture, Native: () => gesture, Simultaneous: () => gesture },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const mock = require('react-native-reanimated/mock');
  return { ...mock, useSharedValue: (initial: unknown) => React.useRef(mock.useSharedValue(initial)).current, useReducedMotion: () => false };
});
jest.mock('@/hooks/use-stretchy-header', () => ({ useStretchyHeader: () => mockHeader }));
jest.mock('@/hooks/use-reduce-motion', () => ({ useReduceMotion: () => false }));
jest.mock('@/components/maps/map-primitives', () => ({ __esModule: true, default: () => null, Marker: () => null, Polyline: () => null }));
jest.mock('@/components/badge-artwork', () => ({ BadgeArtwork: () => null }));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/group-stamp-dialog', () => ({ GroupStampDialog: () => null }));
jest.mock('@/components/detail-overflow-menu', () => ({ DetailOverflowMenu: () => null }));
jest.mock('@/components/stamp-notices-section', () => ({ StampNoticesSection: () => null }));
jest.mock('@/components/current-position-distance-section', () => ({ CurrentPositionDistanceSection: () => null }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth, useIdTokenClaims: () => mockClaims, useAdminAccess: () => ({ isAdmin: false }) }));
jest.mock('@/lib/auth-actions', () => ({ useRequireSignInAction: () => () => true }));
jest.mock('@/lib/hiking-group', () => ({ useHikingGroup: () => mockGroup }));
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => ({ entries: [], canRecord: mockCanRecord, record: mockRecord }) }));
jest.mock('@/lib/offline-notes', () => ({ useOfflineNotes: () => ({ entries: [] }) }));
jest.mock('@/lib/queries', () => ({
  queryKeys: { stampsOverview: () => ['stamps'], profileOverview: () => ['profile'], stampDetail: () => ['stamp'], mapData: () => ['map'] },
  useStampBookletsQuery: () => ({ data: undefined }),
  useStampVisitsByBookletQuery: () => ({ data: undefined }),
  useStampDetailQuery: () => mockStampQuery,
  useRouteToStampFromPositionQuery: () => ({ data: null, error: null, isFetching: false, refetch: jest.fn() }),
}));

const notifications = () => jest.mocked(Haptics.notificationAsync).mock.calls.map(([type]) => type);

async function pressStamp() {
  const button = screen.getByRole('button', { name: 'Besuch stempeln' });
  await fireEvent(button, 'pressIn', { nativeEvent: { locationX: 100 } });
  await act(async () => { await jest.advanceTimersByTimeAsync(80); });
  await fireEvent(button, 'pressOut');
  await fireEvent.press(button);
}

// One clock for all tests, because results are merged by time.
beforeAll(() => { jest.useFakeTimers(); });
afterAll(() => { jest.useRealTimers(); });
beforeEach(async () => {
  jest.clearAllMocks();
  mockCanRecord = false;
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
    <StampDetailScreen />
  </SafeAreaProvider>);
});
afterEach(async () => {
  await act(async () => { await jest.advanceTimersByTimeAsync(5000); });
  mockClient.clear();
});

test('success is felt once, when the stamp lands and before the server answers', async () => {
  mockCreate.mockReturnValue(new Promise(() => undefined));
  await pressStamp();
  await act(async () => { await jest.advanceTimersByTimeAsync(250); });
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(notifications()).toEqual([]);
  await act(async () => { await jest.advanceTimersByTimeAsync(100); });
  expect(notifications()).toEqual(['success']);
  await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
  expect(notifications()).toEqual(['success']);
  expect(Haptics.impactAsync).not.toHaveBeenCalled();
});

test('a rollback after a server error is felt as an error', async () => {
  let fail!: (error: Error) => void;
  mockCreate.mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
  await pressStamp();
  await act(async () => { await jest.advanceTimersByTimeAsync(500); });
  await act(async () => { fail(new Error('500')); });
  expect(notifications()).toEqual(['success', 'error']);
  expect(Alert.alert).toHaveBeenCalledWith('Stempeln fehlgeschlagen', '500');
});

test('a visit that cannot be stored on the device is only felt as an error', async () => {
  mockCanRecord = true;
  mockRecord.mockRejectedValue(new Error('voll'));
  await screen.rerender(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
    <StampDetailScreen />
  </SafeAreaProvider>);
  await pressStamp();
  await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
  expect(notifications()).toEqual(['error']);
});

test('only a card with a new badge is felt, and only once', async () => {
  const feedback: StampingFeedback = {
    visitIds: ['v1'], visitCount: 1, beforeCount: 7, afterCount: 8, newPlaces: 1, repeatCount: 0,
    places: ['Brockenhaus'], visitedAt: '2026-11-06', newBadges: [], nextGoal: null,
  };
  const badge = { id: 'bronze', name: 'Bronze', category: 'Leistungsabzeichen', frame: 'bronze', icon: 'feather' as const, condition: '8 Stempel', unlocked: true, acquiredAt: null, titles: [], progress: [], required: [] };
  const card = (newBadges: StampingFeedback['newBadges']) =>
    <StampingSuccessCard feedback={{ ...feedback, newBadges }} onClose={jest.fn()} />;
  const view = await render(card([]));
  expect(Haptics.impactAsync).not.toHaveBeenCalled();
  await view.rerender(card([badge]));
  await view.rerender(card([badge]));
  await act(async () => { await jest.advanceTimersByTimeAsync(0); });
  expect(jest.mocked(Haptics.impactAsync).mock.calls).toEqual([['heavy']]);
});

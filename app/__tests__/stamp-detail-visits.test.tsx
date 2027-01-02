import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import StampDetailScreen from '@/app/stamps/[id]';
import { HttpStatusError, type StampDetailData } from '@/lib/api';
import { invalidateVisitQueries } from '@/lib/query-invalidation';

const mockDelete = jest.fn();
const mockClient = new (jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query').QueryClient)() as QueryClient;
const mockAuth = { accessToken: 'token' as string | null, canPerformWrites: true, currentUserProfile: { id: 'user-1', name: 'Alex' }, isAuthenticated: true, isOffline: false, logout: jest.fn() };
const mockClaims = { sub: 'user-1' };
const mockGroup = { groupUserIds: ['user-1'], selectedFriendIds: [], selectedMembers: [], groupMembers: [] };
const mockHeader = { backgroundStyle: {}, didPull: { current: false }, gesture: {}, onScroll: jest.fn(), scrollRef: jest.fn(), onScrollBeginDrag: jest.fn(), onScrollEndDrag: jest.fn() };
const mockQuick = { mayBeSent: jest.fn(), withdraw: jest.fn(), restore: jest.fn(), deleted: jest.fn() };
const mockOffline = { entries: [] as { id: string }[], canRecord: true, isNative: true, clearConfirmation: jest.fn(), quick: mockQuick };
const mockStampQuery = { data: undefined as unknown as StampDetailData, error: null, isPending: false, isFetching: false, refetch: jest.fn() };

jest.mock('@/lib/query-invalidation', () => ({ ...jest.requireActual('@/lib/query-invalidation'), invalidateVisitQueries: jest.fn(async () => undefined) }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' } }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
jest.mock('@/lib/api', () => ({ ...jest.requireActual('@/lib/api'), deleteStamping: (...args: unknown[]) => mockDelete(...args) }));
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
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => mockOffline }));
jest.mock('@/lib/offline-notes', () => ({ useOfflineNotes: () => ({ entries: [] }) }));
jest.mock('@/lib/queries', () => ({
  queryKeys: { stampsOverview: () => ['stamps'], stampsOverviewByFilter: () => ['filtered'], profileOverview: () => ['profile'], stampDetail: () => ['stamp'], mapData: () => ['map'] },
  useStampBookletsQuery: () => ({ data: undefined }),
  useStampVisitsByBookletQuery: () => ({ data: undefined }),
  useStampDetailQuery: () => mockStampQuery,
  useRouteToStampFromPositionQuery: () => ({ data: null, error: null, isFetching: false, refetch: jest.fn() }),
}));


type Visit = StampDetailData['myVisits'][number];
const first = { ID: 'visit-1', stamp_ID: 'stamp-1', visitedAt: '2026-04-10T10:00:00Z' } as Visit;
const second = { ID: 'visit-2', stamp_ID: 'stamp-1', visitedAt: '2026-05-12T10:00:00Z' } as Visit;
const queued = { ...second, ID: 'queued', pendingSync: true } as Visit;

const progress = () => mockClient.getQueryData<{ visitedCount: number }>(['profile'])?.visitedCount;
const cachedStamp = () => mockClient.getQueryData<StampDetailData>(['stamp'])?.stamp;

async function open(visits: Visit[], loaded = visits.filter((visit) => !visit.pendingSync)) {
  const stamp = { ID: 'stamp-1', number: '9', name: 'Brockenhaus', hasVisited: true, latitude: 51.8, longitude: 10.6 };
  const detail = { stamp, nearbyStamps: [], nearbyParking: [], myVisits: visits, friendVisits: [], myNote: null } as unknown as StampDetailData;
  mockStampQuery.data = detail;
  const loadedStamp = { ...stamp, hasVisited: loaded.length > 0, myVisitCount: loaded.length };
  mockClient.setQueryData(['stamp'], { ...detail, stamp: loadedStamp, myVisits: loaded });
  mockClient.setQueryData(['profile'], { stamps: [loadedStamp], stampings: [], latestVisits: [], totalCount: 222, visitedCount: loaded.length ? 1 : 0 });
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
    <StampDetailScreen />
  </SafeAreaProvider>);
  await fireEvent.press(screen.getByRole('button', { name: 'Besucht. Meine Besuche anzeigen' }));
}

const removeButton = (date: string) => screen.getByRole('button', { name: `Besuch vom ${date} löschen` });
const question = () => jest.mocked(Alert.alert).mock.calls[0];
async function confirm() {
  await act(async () => { question()[2]!.find((button) => button.style === 'destructive')!.onPress!(); });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockClient.clear();
  mockDelete.mockResolvedValue(null);
  Object.assign(mockAuth, { accessToken: 'token', canPerformWrites: true, isOffline: false });
  mockOffline.entries = [];
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterAll(() => mockClient.clear());

test('the badge opens the visits; deleting the only one asks first and makes the place unvisited', async () => {
  await open([first]);
  expect(screen.getByRole('tab', { name: 'Meine Besuche' })).toBeSelected();
  await fireEvent.press(removeButton('10. April 2026'));
  expect(mockDelete).not.toHaveBeenCalled();
  expect(question()[1]).toContain('Danach ist die Stelle wieder unbesucht.');
  await confirm();
  expect(mockDelete).toHaveBeenCalledWith('token', 'visit-1');
  expect(cachedStamp()?.hasVisited).toBe(false);
  expect(progress()).toBe(0);
  expect(invalidateVisitQueries).toHaveBeenCalled();
});

test('with further visits only the wrong one is deleted and the place stays visited', async () => {
  await open([second, first]);
  await fireEvent.press(removeButton('12. Mai 2026'));
  expect(question()[1]).toContain('Die Stelle bleibt besucht, weil noch ein weiterer Besuch eingetragen ist.');
  await confirm();
  expect(mockDelete.mock.calls).toEqual([['token', 'visit-2']]);
  expect(mockClient.getQueryData<StampDetailData>(['stamp'])?.myVisits).toEqual([first]);
  expect(cachedStamp()?.hasVisited).toBe(true);
  expect(progress()).toBe(1);
});

test('a visit waiting on this device is deleted offline, a saved one is not', async () => {
  Object.assign(mockAuth, { accessToken: null, canPerformWrites: false, isOffline: true });
  mockOffline.entries = [{ id: 'queued' }];
  mockQuick.mayBeSent.mockReturnValue(false);
  mockQuick.withdraw.mockResolvedValue(true);
  await open([queued, first]);
  expect(removeButton('10. April 2026')).toBeDisabled();
  expect(screen.getByText('Übertragene Besuche kannst du nur online löschen.')).toBeTruthy();
  await fireEvent.press(removeButton('12. Mai 2026'));
  await confirm();
  expect(mockQuick.withdraw).toHaveBeenCalledWith('queued');
  expect(mockDelete).not.toHaveBeenCalled();
  expect(progress()).toBe(1);
});

test('a visit whose upload has started is deleted on the server without lowering the loaded progress', async () => {
  mockOffline.entries = [{ id: 'queued' }];
  mockQuick.mayBeSent.mockReturnValue(true);
  mockQuick.withdraw.mockResolvedValue(false);
  mockDelete.mockRejectedValue(new HttpStatusError(404, 'Not found'));
  await open([queued, first]);
  await fireEvent.press(removeButton('12. Mai 2026'));
  await confirm();
  expect(mockDelete).toHaveBeenCalledWith('token', 'queued');
  expect(mockQuick.deleted).toHaveBeenCalledWith(['queued']);
  expect(progress()).toBe(1);
  // Only the question, no error message.
  expect(Alert.alert).toHaveBeenCalledTimes(1);
});

test('a visit that could not be deleted on the server returns to the queue', async () => {
  mockOffline.entries = [{ id: 'queued' }];
  mockQuick.mayBeSent.mockReturnValue(true);
  mockQuick.withdraw.mockResolvedValue(false);
  mockDelete.mockRejectedValue(new Error('fetch failed'));
  await open([queued, first]);
  await fireEvent.press(removeButton('12. Mai 2026'));
  await confirm();
  expect(mockQuick.restore).toHaveBeenCalledWith({ id: 'queued' });
  expect(mockQuick.deleted).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenLastCalledWith('Löschen fehlgeschlagen', 'fetch failed');
});

test('a saved visit that still waits for its confirmation is not uploaded again after deleting', async () => {
  const saved = { ...second, ID: 'queued' } as Visit;
  mockOffline.entries = [{ id: 'queued' }];
  mockQuick.mayBeSent.mockReturnValue(true);
  mockQuick.withdraw.mockResolvedValue(false);
  await open([saved]);
  await fireEvent.press(removeButton('12. Mai 2026'));
  await confirm();
  expect(mockQuick.withdraw).toHaveBeenCalledWith('queued');
  expect(mockDelete).toHaveBeenCalledWith('token', 'queued');
  expect(cachedStamp()?.hasVisited).toBe(false);
  expect(progress()).toBe(0);
});

test('a visit uploaded and loaded while the question is open leaves the loaded data too', async () => {
  mockOffline.entries = [{ id: 'queued' }];
  mockQuick.mayBeSent.mockReturnValue(true);
  mockQuick.withdraw.mockResolvedValue(false);
  await open([queued, first]);
  await fireEvent.press(removeButton('12. Mai 2026'));
  mockClient.setQueryData<StampDetailData>(['stamp'], (data) => ({ ...data!, myVisits: [{ ...second, ID: 'queued' }, first] }));
  await confirm();
  expect(mockClient.getQueryData<StampDetailData>(['stamp'])?.myVisits).toEqual([first]);
});

test('visits on the same day are told apart by their time', async () => {
  const time = (hour: string) => new Date(`2026-05-12T${hour}:00:00Z`).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  await open([{ ...second, ID: 'later', visitedAt: '2026-05-12T12:00:00Z' }, second]);
  expect(removeButton(`12. Mai 2026, ${time('12')} Uhr`)).toBeTruthy();
  await fireEvent.press(removeButton(`12. Mai 2026, ${time('10')} Uhr`));
  expect(question()[1]).toContain(`12. Mai 2026, ${time('10')} Uhr`);
  await confirm();
  expect(mockDelete).toHaveBeenCalledWith('token', 'visit-2');
});

test('does not promise an unvisited place while earlier visits are not loaded', async () => {
  mockOffline.entries = [{ id: 'queued' }];
  mockQuick.mayBeSent.mockReturnValue(false);
  await open([queued], []);
  mockClient.setQueryData<StampDetailData>(['stamp'], (data) => ({ ...data!, stamp: { ...data!.stamp, hasVisited: true } }));
  await fireEvent.press(removeButton('12. Mai 2026'));
  expect(question()[1]).toContain('Ist kein weiterer Besuch eingetragen, ist die Stelle danach wieder unbesucht.');
});

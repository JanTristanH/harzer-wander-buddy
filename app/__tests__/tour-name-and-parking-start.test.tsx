import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import TourDetailScreen from '@/app/tours/[id]/index';
import { HttpStatusError } from '@/lib/api';
import { clearNewTourDraft, markNewTourDraft } from '@/lib/new-tour-drafts';

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
};

let mockParams: Record<string, string> = {};
const mockRouter = {
  back: jest.fn(),
  canGoBack: () => true,
  push: jest.fn(),
  replace: jest.fn(),
  setParams: jest.fn(),
};
const mockDeleteTour = jest.fn(() => Promise.resolve(null));
let mockActiveTourQuery: unknown;
const mockPath = [
  { rank: 1, travelTime: { fromPoi: 'stamp-1', toPoi: 'stamp-2', durationSeconds: 600, distanceMeters: 1000 } },
];
const mockTourQuery = {
  data: {
    tour: { ID: 'tour-1', name: 'Neue Tour', createdBy: 'user-1', distance: 1000, duration: 600, stampCount: 2 },
    path: mockPath,
  },
  error: null,
  isPending: false,
  isFetching: false,
  refetch: jest.fn(() => Promise.resolve({ data: undefined })),
};
const mockMapQuery = {
  data: {
    stamps: [
      { ID: 'stamp-1', number: '1', name: 'Brocken', kind: 'open-stamp', latitude: 51.8, longitude: 10.6 },
      { ID: 'stamp-2', number: '2', name: 'Torfhaus', kind: 'open-stamp', latitude: 51.81, longitude: 10.54 },
      { ID: 'stamp-3', number: '3', name: 'Achtermann', kind: 'open-stamp', latitude: 51.78, longitude: 10.56 },
    ],
    parkingSpots: [{ ID: 'parking-1', name: 'Parkplatz für 57', latitude: 51.79, longitude: 10.7 }],
  },
};
const mockPoints = [
  ...mockMapQuery.data.stamps.map(({ number, kind: _kind, ...stamp }) => ({ ...stamp, stampNumber: number, poiType: 'stamp' })),
  ...mockMapQuery.data.parkingSpots.map((spot) => ({ ...spot, poiType: 'parking' })),
];
const mockDeleteMutation = { isPending: false, mutateAsync: mockDeleteTour };
const mockAuth = { accessToken: 'test-token', canPerformWrites: true, isOffline: false, logout: jest.fn() };
const mockClaims = { sub: 'user-1' };
const mockGroup = { groupUserIds: ['user-1'], selectedFriendIds: [] };
const mockQueryClient = { getQueriesData: () => [], setQueryData: jest.fn(), invalidateQueries: jest.fn() };
const mockIdleMutation = { isPending: false, isError: false, mutateAsync: jest.fn() };
let mockNameMutation: typeof mockIdleMutation = mockIdleMutation;
const mockUpdateTour = jest.fn();
const mockUpdateTourMutation = { isPending: false, isError: false, mutateAsync: mockUpdateTour };

jest.mock('@/lib/config', () => ({
  appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' },
}));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePreventRemove: () => jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => mockQueryClient,
}));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `hwb://${path}` }));
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const mock = require('react-native-reanimated/mock');
  return {
    ...mock,
    useSharedValue: (initial: unknown) => React.useRef(mock.useSharedValue(initial)).current,
    useReducedMotion: () => false,
  };
});
jest.mock('@/components/maps/map-primitives', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: React.forwardRef(function MockMap(props: object, _ref: unknown) {
      return React.createElement(View, props);
    }),
    Marker: View,
    Polyline: View,
  };
});
jest.mock('@/components/tour-gpx-export', () => ({ TourGpxExport: () => null }));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/stamping-success-toast', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    StampingSuccessToast: ({ message, visible }: { message: string; visible: boolean }) =>
      visible ? React.createElement(Text, null, message) : null,
  };
});
jest.mock('@/lib/connectivity', () => ({
  useConnectivity: () => ({ isOffline: false, isConnected: true }),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => mockAuth,
  useIdTokenClaims: () => mockClaims,
}));
jest.mock('@/lib/hiking-group', () => ({
  useHikingGroup: () => mockGroup,
}));
jest.mock('@/lib/map-marker-images.generated', () => ({
  getPreGeneratedMapMarkerImageSource: () => 1,
  getPreGeneratedMapMarkerFallbackImageSource: () => 1,
}));
jest.mock('@/lib/queries', () => ({
  useStampsOverviewQuery: () => ({ data: { stamps: [] } }),
  usePointsOfInterestQuery: () => ({ data: mockPoints }),
  useTourDetailQuery: () => mockActiveTourQuery,
  useMapDataQuery: () => mockMapQuery,
  useDeleteTourMutation: () => mockDeleteMutation,
  useUpdateTourNameMutation: () => mockNameMutation,
  // A fresh object per render, like React Query's useMutation result.
  useUpdateTourByPOIListMutation: () => ({ ...mockUpdateTourMutation }),
}));

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TourDetailScreen />
    </SafeAreaProvider>
  );
}


beforeEach(() => {
  jest.clearAllMocks();
  mockActiveTourQuery = mockTourQuery;
  mockNameMutation = mockIdleMutation;
  mockAuth.canPerformWrites = true;
  mockParams = { id: 'tour-1', edit: '1' };
  clearNewTourDraft('tour-1');
  mockUpdateTour.mockResolvedValue({ ID: 'tour-1', distance: 2000, duration: 1200, path: mockPath });
});

afterEach(() => {
  jest.useRealTimers();
});

const parkingQuestion = 'Auch hier starten?';

async function add(label: string, button = 'Zur Tour hinzufügen') {
  await fireEvent.press(await screen.findByLabelText(label));
  await fireEvent.press(screen.getByLabelText(button));
}

async function answer(alertSpy: jest.SpyInstance, text: string) {
  const buttons = alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as { text: string; onPress?: () => void }[];
  await act(async () => buttons.find((button) => button.text === text)?.onPress?.());
}

const undo = () => fireEvent.press(screen.getByLabelText('Letzte Änderung rückgängig machen'));
const stations = () => screen.queryAllByLabelText(/ entfernen$/).map((button) => button.props.accessibilityLabel.replace(' entfernen', ''));

test('the pale name suggestion follows the stops and is only saved once it is taken', async () => {
  const saveName = jest.fn(() => Promise.resolve(null));
  mockNameMutation = { ...mockIdleMutation, mutateAsync: saveName };
  await renderScreen();
  const field = await screen.findByLabelText('Tourname');
  expect(field.props.value).toBe('');
  expect(field.props.placeholder).toBe('Brocken – Torfhaus');

  await add('3 • Achtermann');
  expect(screen.getByLabelText('Tourname').props.placeholder).toBe('Brocken – Achtermann');
  await fireEvent.press(screen.getByLabelText('Fertig'));
  expect(saveName).not.toHaveBeenCalled();
});

test('taking the suggestion fills in the name and saves it', async () => {
  const saveName = jest.fn(() => Promise.resolve(null));
  mockNameMutation = { ...mockIdleMutation, mutateAsync: saveName };
  await renderScreen();
  await fireEvent.press(await screen.findByLabelText('Namensvorschlag „Brocken – Torfhaus“ übernehmen'));

  expect(screen.getByLabelText('Tourname').props.value).toBe('Brocken – Torfhaus');
  expect(screen.queryByLabelText(/^Namensvorschlag/)).toBeNull();
  // Saved at once: going back right away must not lose it.
  expect(saveName).toHaveBeenCalledWith({ name: 'Brocken – Torfhaus' });
});

test('a new tour without a name is finished with the visible suggestion, a typed name wins', async () => {
  const saveName = jest.fn((_: { name: string }) => Promise.resolve(null));
  mockNameMutation = { ...mockIdleMutation, mutateAsync: saveName };
  markNewTourDraft('tour-1');
  const view = await renderScreen();
  await fireEvent.press(await screen.findByLabelText('Fertig'));
  expect(saveName).toHaveBeenCalledWith({ name: 'Brocken – Torfhaus' });
  await view.unmount();

  saveName.mockClear();
  markNewTourDraft('tour-1');
  await renderScreen();
  await fireEvent.changeText(await screen.findByLabelText('Tourname'), 'Meine Runde');
  await add('3 • Achtermann');
  expect(screen.getByLabelText('Tourname').props.value).toBe('Meine Runde');
  await fireEvent.press(screen.getByLabelText('Fertig'));
  expect(saveName.mock.calls).toEqual([[{ name: 'Meine Runde' }]]);
});

test('a parking spot at the end can become the start, and undo takes back one step each', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await renderScreen();
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
  await add('P • Parkplatz für 57');
  expect(alertSpy).toHaveBeenCalledWith(parkingQuestion, expect.stringContaining('Parkplatz für 57'), expect.any(Array));

  await answer(alertSpy, 'Ja');
  expect(stations()).toEqual(['Parkplatz für 57', 'Brocken', 'Torfhaus', 'Parkplatz für 57']);
  expect(screen.queryByText('Zurück zum Start')).toBeNull();
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: ['parking-1', 'stamp-1', 'stamp-2', 'parking-1'] });

  await undo();
  expect(stations()).toEqual(['Brocken', 'Torfhaus', 'Parkplatz für 57']);
  await undo();
  expect(stations()).toEqual(['Brocken', 'Torfhaus']);
  alertSpy.mockRestore();
});

test('"Nein" keeps the tour and does not ask again for this parking spot', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await renderScreen();
  await add('P • Parkplatz für 57');
  await answer(alertSpy, 'Nein');
  expect(stations()).toEqual(['Brocken', 'Torfhaus', 'Parkplatz für 57']);

  await undo();
  await add('P • Parkplatz für 57');
  expect(stations()).toEqual(['Brocken', 'Torfhaus', 'Parkplatz für 57']);
  expect(alertSpy).toHaveBeenCalledTimes(1);
  alertSpy.mockRestore();
});

test('a round trip keeps its return, so a parking spot added to it is not offered', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await renderScreen();
  await fireEvent.press(await screen.findByText('Zurück zum Start'));
  await add('P • Parkplatz für 57');
  expect(stations()[3]).toBe('Brocken');
  expect(alertSpy).not.toHaveBeenCalled();
  alertSpy.mockRestore();
});

describe('start with a pin', () => {
  const moveMap = (latitude: number, longitude: number) => fireEvent(screen.getByTestId('start-map'), 'regionChangeComplete',
    { latitude, longitude, latitudeDelta: 0.02, longitudeDelta: 0.02 });
  const save = () => act(async () => { jest.advanceTimersByTime(1000); });
  const fakeTimers = () => jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });

  test('is placed, moved and removed together with the way back', async () => {
    await renderScreen();
    fakeTimers();
    await fireEvent.press(await screen.findByText('Start mit Stecknadel setzen'));
    await moveMap(51.805, 10.57);
    await fireEvent.press(screen.getByText('Hier starten'));
    expect(stations()).toEqual(['Stecknadel', 'Brocken', 'Torfhaus']);
    expect(screen.getByText(/^Nur du siehst deine Stecknadel/)).toBeTruthy();
    expect(screen.getByLabelText('Tourname').props.placeholder).toBe('Brocken – Torfhaus');
    await fireEvent.press(screen.getByText('Zurück zum Start'));
    await save();
    const pin = 'pin:51.80500,10.57000';
    expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: [pin, 'stamp-1', 'stamp-2', pin] });
    // The stops only change places among themselves.
    expect(screen.getByLabelText('Brocken nach oben verschieben').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText('Torfhaus nach unten verschieben').props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(screen.getAllByLabelText('Stecknadel auf der Karte verschieben')[0]);
    await moveMap(51.806, 10.571);
    await fireEvent.press(screen.getByText('Hier starten'));
    await save();
    const moved = 'pin:51.80600,10.57100';
    expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: [moved, 'stamp-1', 'stamp-2', moved] });

    await fireEvent.press(screen.getAllByLabelText('Stecknadel entfernen')[0]);
    expect(stations()).toEqual(['Brocken', 'Torfhaus']);
  });

  test('cancelling changes nothing, and a tapped marker takes precedence', async () => {
    await renderScreen();
    await fireEvent.press(await screen.findByText('Start mit Stecknadel setzen'));
    await moveMap(51.805, 10.57);
    await fireEvent.press(screen.getAllByLabelText('Abbrechen')[0]);
    expect(stations()).toEqual(['Brocken', 'Torfhaus']);

    await fireEvent.press(screen.getByText('Start mit Stecknadel setzen'));
    await fireEvent.press(screen.getByLabelText(/^Parkplatz für 57/));
    expect(screen.queryByTestId('start-pin')).toBeNull();
    await fireEvent.press(screen.getByText('Hier starten'));
    expect(stations()).toEqual(['Parkplatz für 57', 'Brocken', 'Torfhaus']);
  });

  test('says what to change when no way leads from it', async () => {
    mockUpdateTour.mockRejectedValue(new HttpStatusError(422, 'x', '{"error":{"code":"TOUR_START_UNREACHABLE"}}'));
    await renderScreen();
    fakeTimers();
    await fireEvent.press(await screen.findByText('Start mit Stecknadel setzen'));
    await moveMap(51.805, 10.57);
    await fireEvent.press(screen.getByText('Hier starten'));
    await save();
    expect(screen.getByText(/^Von deiner Stecknadel führt kein Wanderweg/)).toBeTruthy();
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Alert, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import TourDetailScreen from '@/app/tours/[id]/index';
import * as api from '@/lib/api';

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
    tour: { ID: 'tour-1', name: 'Brockenrunde', createdBy: 'user-1', distance: 1000, duration: 600, stampCount: 2 },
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
    parkingSpots: [],
  },
};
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
  mockParams = { id: 'tour-1', edit: '1', created: '1' };
});

afterEach(() => {
  jest.useRealTimers();
});

test('adding a POI confirms immediately and shows a route loading indicator until the route is saved', async () => {
  let resolveSave: (value: unknown) => void = () => undefined;
  mockUpdateTour.mockImplementation(() => new Promise((resolve) => { resolveSave = resolve; }));
  await renderScreen();
  jest.useFakeTimers();

  await fireEvent.press(await screen.findByLabelText('3 • Achtermann'));
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();

  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));

  expect(screen.getByText('Achtermann hinzugefügt')).toBeTruthy();
  // The selection closes, so a second tap cannot add the same stop twice.
  expect(screen.queryByLabelText('Zur Tour hinzufügen')).toBeNull();
  expect(screen.getByTestId('tour-route-updating')).toBeTruthy();
  expect(screen.getByText('Route wird aktualisiert …')).toBeTruthy();

  await act(async () => {
    jest.advanceTimersByTime(400);
  });
  expect(mockUpdateTour).toHaveBeenCalledWith({ poiIds: ['stamp-1', 'stamp-2', 'stamp-3'] });
  expect(screen.getByTestId('tour-route-updating')).toBeTruthy();

  await act(async () => {
    resolveSave({
      ID: 'tour-1',
      distance: 2000,
      duration: 1200,
      path: [
        ...mockPath,
        { rank: 2, travelTime: { fromPoi: 'stamp-2', toPoi: 'stamp-3', durationSeconds: 600, distanceMeters: 1000 } },
      ],
    });
  });

  expect(screen.queryByTestId('tour-route-updating')).toBeNull();
});

test('search results name their distance as straight line, separate from a long address', async () => {
  const searchSpy = jest.spyOn(api, 'searchPlacesByName').mockResolvedValue([
    { placeId: 'p1', name: 'Achtermannshof', formattedAddress: 'Lange Straße 1, 38700 Braunlage', latitude: 51.9, longitude: 10.56 },
  ] as Awaited<ReturnType<typeof api.searchPlacesByName>>);
  await renderScreen();
  const input = await screen.findByLabelText('Tourpunkte suchen');
  await fireEvent(input, 'focus');
  await fireEvent.changeText(screen.getByLabelText('Tourpunkte suchen'), 'Achtermann');

  expect(await screen.findByText('Lange Straße 1, 38700 Braunlage')).toBeTruthy();
  expect(screen.getAllByText(/^• \d+(,\d)? k?m Luftlinie$/)).toHaveLength(2);
  searchSpy.mockRestore();
});

test('editing the tour name alone does not show the route loading indicator', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const failingNameMutation = {
    isPending: false,
    isError: false,
    mutateAsync: jest.fn(() => Promise.reject(new Error('Serverfehler'))),
  };
  mockNameMutation = failingNameMutation;
  await renderScreen();
  const nameInput = await screen.findByDisplayValue('Brockenrunde');
  jest.useFakeTimers();

  await fireEvent.changeText(nameInput, '');
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();

  await fireEvent(nameInput, 'blur');
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();

  await fireEvent.changeText(nameInput, 'Harzrunde');
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  expect(failingNameMutation.mutateAsync).toHaveBeenCalledWith({ name: 'Harzrunde' });
  expect(alertSpy).toHaveBeenCalledWith('Name konnte nicht gespeichert werden', 'Serverfehler');
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();
  expect(mockUpdateTour).not.toHaveBeenCalled();
  alertSpy.mockRestore();
});

test('a failed route save is not retried automatically and hides the loading indicator', async () => {
  mockUpdateTour.mockImplementation(() => Promise.reject(new Error('Serverfehler')));
  await renderScreen();
  jest.useFakeTimers();

  await fireEvent.press(await screen.findByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  expect(screen.getByTestId('tour-route-updating')).toBeTruthy();

  for (let tick = 0; tick < 5; tick += 1) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }

  expect(mockUpdateTour).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText('Speichern fehlgeschlagen').length).toBeGreaterThan(0);
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();

  await fireEvent.press(screen.getByLabelText('2 • Torfhaus'));
  await fireEvent.press(screen.getByLabelText('Nochmals hinzufügen'));
  expect(screen.getByTestId('tour-route-updating')).toBeTruthy();
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(mockUpdateTour).toHaveBeenCalledTimes(2);
});

const SAVE_RESPONSE_WITH_STAMP_3 = {
  ID: 'tour-1',
  distance: 2000,
  duration: 1200,
  path: [
    ...mockPath,
    { rank: 2, travelTime: { fromPoi: 'stamp-2', toPoi: 'stamp-3', durationSeconds: 600, distanceMeters: 1000 } },
  ],
};

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

test('a point added while a failing save runs is still saved afterwards', async () => {
  let rejectFirstSave: (error: Error) => void = () => undefined;
  mockUpdateTour
    .mockImplementationOnce(() => new Promise((_, reject) => { rejectFirstSave = reject; }))
    .mockImplementationOnce(() => Promise.resolve(SAVE_RESPONSE_WITH_STAMP_3));
  await renderScreen();
  jest.useFakeTimers();

  await fireEvent.press(await screen.findByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  await advance(400);
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);

  await fireEvent.press(screen.getByLabelText('1 • Brocken'));
  await fireEvent.press(screen.getByLabelText('Nochmals hinzufügen'));
  await advance(400);
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);

  await act(async () => {
    rejectFirstSave(new Error('Serverfehler'));
  });
  await advance(400);

  expect(mockUpdateTour).toHaveBeenCalledTimes(2);
  expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: ['stamp-1', 'stamp-2', 'stamp-3', 'stamp-1'] });
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();
  expect(screen.queryAllByText('Speichern fehlgeschlagen')).toHaveLength(0);
});

test('renaming after a failed route save keeps the route error and claims no success', async () => {
  mockUpdateTour.mockImplementation(() => Promise.reject(new Error('Serverfehler')));
  const nameMutation = { isPending: false, isError: false, mutateAsync: jest.fn(() => Promise.resolve(null)) };
  mockNameMutation = nameMutation;
  await renderScreen();
  const nameInput = await screen.findByDisplayValue('Brockenrunde');
  jest.useFakeTimers();

  await fireEvent.press(screen.getByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  await advance(1000);
  expect(screen.getAllByText('Speichern fehlgeschlagen').length).toBeGreaterThan(0);

  await fireEvent.changeText(nameInput, 'Harzrunde');
  expect(screen.getAllByText('Speichern fehlgeschlagen').length).toBeGreaterThan(0);

  await advance(2500);
  expect(nameMutation.mutateAsync).toHaveBeenCalledWith({ name: 'Harzrunde' });
  expect(screen.getAllByText('Speichern fehlgeschlagen').length).toBeGreaterThan(0);
  expect(screen.queryByText(/Gespeichert/)).toBeNull();
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);
});

test('"Fertig" still saves the route after a failed rename was reverted', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockUpdateTour
    .mockImplementationOnce(() => Promise.reject(new Error('Serverfehler')))
    .mockImplementationOnce(() => Promise.resolve(SAVE_RESPONSE_WITH_STAMP_3));
  // The name mutation reports its last failure until it is reset or retried.
  mockNameMutation = { isPending: false, isError: true, mutateAsync: jest.fn(() => Promise.reject(new Error('Namensfehler'))) };
  await renderScreen();
  const nameInput = await screen.findByDisplayValue('Brockenrunde');
  jest.useFakeTimers();

  await fireEvent.press(screen.getByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  await advance(1000);
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);

  await fireEvent.changeText(nameInput, 'Harzrunde');
  await advance(2500);
  expect(alertSpy).toHaveBeenCalledWith('Name konnte nicht gespeichert werden', 'Namensfehler');
  await fireEvent.changeText(nameInput, 'Brockenrunde');

  await fireEvent.press(screen.getByLabelText('Fertig'));
  await advance(100);

  expect(mockUpdateTour).toHaveBeenCalledTimes(2);
  expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: ['stamp-1', 'stamp-2', 'stamp-3'] });
  alertSpy.mockRestore();
});

test('after a failed save, removing and re-adding the stop clears the error and saves again', async () => {
  mockUpdateTour
    .mockImplementationOnce(() => Promise.reject(new Error('Serverfehler')))
    .mockImplementationOnce(() => Promise.resolve(SAVE_RESPONSE_WITH_STAMP_3));
  await renderScreen();
  jest.useFakeTimers();

  await fireEvent.press(await screen.findByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  await advance(1000);
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText('Speichern fehlgeschlagen').length).toBeGreaterThan(0);

  await fireEvent.press(screen.getByLabelText('Letzte Änderung rückgängig machen'));
  await advance(1000);
  expect(screen.queryAllByText('Speichern fehlgeschlagen')).toHaveLength(0);
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);

  await fireEvent.press(screen.getByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  expect(screen.getByTestId('tour-route-updating')).toBeTruthy();
  await advance(1000);

  expect(mockUpdateTour).toHaveBeenCalledTimes(2);
  expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: ['stamp-1', 'stamp-2', 'stamp-3'] });
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();
});

test('a failed save is not retried when the draft went back to the saved stops meanwhile', async () => {
  let rejectSave: (error: Error) => void = () => undefined;
  mockUpdateTour.mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject; }));
  await renderScreen();
  jest.useFakeTimers();

  await fireEvent.press(await screen.findByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  await advance(400);
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);

  await fireEvent.press(screen.getByLabelText('Letzte Änderung rückgängig machen'));
  await act(async () => {
    rejectSave(new Error('Serverfehler'));
  });
  await advance(1000);

  expect(mockUpdateTour).toHaveBeenCalledTimes(1);
  expect(screen.queryAllByText('Speichern fehlgeschlagen')).toHaveLength(0);
  expect(screen.queryByText(/Gespeichert/)).toBeNull();
  expect(screen.queryByTestId('tour-route-updating')).toBeNull();
});

test('the incomplete route warning disappears once the failing stop is removed', async () => {
  mockUpdateTour.mockImplementationOnce(() => Promise.reject(new api.HttpStatusError(422, 'Unprocessable')));
  await renderScreen();
  jest.useFakeTimers();

  await fireEvent.press(await screen.findByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  await advance(1000);
  expect(screen.getByText(/nicht vollständig berechnet/)).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('Letzte Änderung rückgängig machen'));
  await advance(1000);

  expect(screen.queryByText(/nicht vollständig berechnet/)).toBeNull();
  expect(mockUpdateTour).toHaveBeenCalledTimes(1);
});

test('nearby stamps are added with one tap and the way back closes the loop', async () => {
  mockUpdateTour.mockImplementation(() => Promise.resolve(SAVE_RESPONSE_WITH_STAMP_3));
  await renderScreen();
  jest.useFakeTimers();

  await fireEvent.press(await screen.findByLabelText('Achtermann direkt hinzufügen'));
  await fireEvent.press(screen.getByText('Zurück zum Start'));
  await advance(1000);
  expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: ['stamp-1', 'stamp-2', 'stamp-3', 'stamp-1'] });
  expect(screen.queryByText('Zurück zum Start')).toBeNull();

  await fireEvent.press(screen.getByLabelText('Letzte Änderung rückgängig machen'));
  await fireEvent.press(screen.getByLabelText('Letzte Änderung rückgängig machen'));
  await advance(1000);
  expect(mockUpdateTour).toHaveBeenLastCalledWith({ poiIds: ['stamp-1', 'stamp-2'] });
  expect(screen.queryByLabelText('Letzte Änderung rückgängig machen')).toBeNull();
});

test('a tour of someone else opens in the tour view instead of the editor', async () => {
  mockActiveTourQuery = { ...mockTourQuery, data: { ...mockTourQuery.data, tour: { ...mockTourQuery.data.tour, createdBy: 'user-2' } } };
  await renderScreen();
  expect(mockRouter.setParams).toHaveBeenCalledWith({ edit: '0' });
  expect(screen.queryByLabelText('Torfhaus entfernen')).toBeNull();
});

test('web lets the user keep or discard a pending change to a saved tour', async () => {
  mockParams = { id: 'tour-1', edit: '1' };
  await renderScreen();
  jest.useFakeTimers();
  await fireEvent.press(await screen.findByLabelText('3 • Achtermann'));
  await fireEvent.press(screen.getByLabelText('Zur Tour hinzufügen'));
  const platform = Platform.OS;
  const previous = window.confirm;
  try {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    window.confirm = jest.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const back = screen.getByLabelText('Zurück zu den Touren');
    await fireEvent.press(back);
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(back);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    window.confirm = previous;
  }
});

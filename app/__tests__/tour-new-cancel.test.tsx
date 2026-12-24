import { usePreventRemove } from 'expo-router';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import TourDetailScreen from '@/app/tours/[id]/index';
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
const mockDisableLeaveGuard = jest.fn();
const mockDeleteTour = jest.fn(() => Promise.resolve(null));
const mockLoadingTourQuery = { data: undefined, error: null, isPending: true, isFetching: true, refetch: jest.fn() };
let mockActiveTourQuery: unknown;
const mockTourQuery = {
  data: {
    tour: { ID: 'tour-1', name: 'Neue Tour', createdBy: 'user-1', distance: 0, duration: 0, stampCount: 0 },
    path: [],
  },
  error: null,
  isPending: false,
  isFetching: false,
  refetch: jest.fn(),
};
const mockMapQuery = { data: { stamps: [], parkingSpots: [] } };
const mockDeleteMutation = { isPending: false, mutateAsync: mockDeleteTour };
const mockAuth = { accessToken: 'test-token', canPerformWrites: true, isOffline: false, logout: jest.fn() };
const mockClaims = { sub: 'user-1' };
const mockGroup = { groupUserIds: ['user-1'], selectedFriendIds: [] };
const mockQueryClient = { getQueriesData: () => [], setQueryData: jest.fn(), invalidateQueries: jest.fn() };
const mockIdleMutation = { isPending: false, isError: false, mutateAsync: jest.fn() };
const mockPendingMutation = { isPending: true, isError: false, mutateAsync: jest.fn() };
let mockNameMutation: typeof mockIdleMutation = mockIdleMutation;

jest.mock('@/lib/config', () => ({
  appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' },
}));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  usePreventRemove: jest.fn(() => mockDisableLeaveGuard),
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
jest.mock('@/components/stamping-success-toast', () => ({ StampingSuccessToast: () => null }));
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
  useUpdateTourByPOIListMutation: () => mockIdleMutation,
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
  clearNewTourDraft('tour-1');
});

test('cancelling a freshly created empty tour deletes it and leaves the editor', async () => {
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  await renderScreen();

  await fireEvent.press(await screen.findByLabelText('Neue Tour abbrechen'));

  expect(mockDeleteTour).toHaveBeenCalledTimes(1);
  // Without lifting the guard first, the router would block its own way back.
  expect(mockDisableLeaveGuard).toHaveBeenCalledTimes(1);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test('a freshly created tour blocks swipe/hardware back until it is discarded', async () => {
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  await renderScreen();
  await screen.findByLabelText('Neue Tour abbrechen');

  const calls = (usePreventRemove as jest.Mock).mock.calls;
  const [isPrevented, onPreventRemove] = calls[calls.length - 1];
  expect(isPrevented).toBe(true);

  const repeat = jest.fn();
  await act(async () => {
    onPreventRemove({ repeat });
  });

  expect(mockDeleteTour).toHaveBeenCalledTimes(1);
  expect(repeat).toHaveBeenCalledTimes(1);
});

test('cancelling a new tour with a custom name asks before deleting', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  await renderScreen();

  await fireEvent.changeText(await screen.findByDisplayValue('Neue Tour'), 'Brockenrunde');
  await fireEvent.press(screen.getByLabelText('Neue Tour abbrechen'));

  expect(mockDeleteTour).not.toHaveBeenCalled();
  expect(alertSpy).toHaveBeenCalledWith('Neue Tour verwerfen?', expect.any(String), expect.any(Array));
  const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  await act(async () => {
    buttons.find((button) => button.text === 'Verwerfen')?.onPress?.();
  });

  expect(mockDeleteTour).toHaveBeenCalledTimes(1);
  alertSpy.mockRestore();
});

test('editing an existing tour does not offer to delete it', async () => {
  mockParams = { id: 'tour-1', edit: '1', created: '1' };
  await renderScreen();
  await screen.findByLabelText('Fertig');

  expect(screen.queryByLabelText('Neue Tour abbrechen')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Zurück zu den Touren'));
  expect(mockDeleteTour).not.toHaveBeenCalled();
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test('a freshly created tour is already guarded while its details are loading', async () => {
  mockActiveTourQuery = mockLoadingTourQuery;
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  await renderScreen();

  const calls = (usePreventRemove as jest.Mock).mock.calls;
  expect(calls[calls.length - 1][0]).toBe(true);
});

test('cancelling during a running name save discards the tour once the save settles', async () => {
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  mockNameMutation = mockPendingMutation;
  const view = await renderScreen();

  await fireEvent.press(await screen.findByLabelText('Neue Tour abbrechen'));
  expect(mockDeleteTour).not.toHaveBeenCalled();

  mockNameMutation = mockIdleMutation;
  await view.rerender(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <TourDetailScreen />
      </SafeAreaProvider>
    );

  expect(mockDeleteTour).toHaveBeenCalledTimes(1);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test('offline, leaving a new tour keeps it after confirmation', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockAuth.canPerformWrites = false;
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  await renderScreen();

  await fireEvent.press(await screen.findByLabelText('Zurück zu den Touren'));
  expect(alertSpy).toHaveBeenCalledWith('Offline', expect.any(String), expect.any(Array));
  const leaveAlert = alertSpy.mock.calls.find((call) => Array.isArray(call[2]));
  const buttons = leaveAlert?.[2] as { text: string; onPress?: () => void }[];
  await act(async () => {
    buttons.find((button) => button.text === 'Trotzdem verlassen')?.onPress?.();
  });

  expect(mockDeleteTour).not.toHaveBeenCalled();
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  alertSpy.mockRestore();
});

test('a queued "Fertig" wins over a later cancel while the name is still saving', async () => {
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  mockNameMutation = mockPendingMutation;
  await renderScreen();

  await fireEvent.press(await screen.findByLabelText('Fertig'));
  await fireEvent.press(screen.getByLabelText('Zurück zu den Touren'));

  expect(mockDeleteTour).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Neue Tour abbrechen')).toBeDisabled();
});

test('"Fertig" saves a name whose autosave is still waiting', async () => {
  const saveName = jest.fn(() => Promise.resolve(null));
  mockNameMutation = { ...mockIdleMutation, mutateAsync: saveName };
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  await renderScreen();

  await fireEvent.changeText(await screen.findByDisplayValue('Neue Tour'), 'Brockenrunde');
  await fireEvent.press(screen.getByLabelText('Fertig'));

  expect(saveName).toHaveBeenCalledWith({ name: 'Brockenrunde' });
  expect(mockRouter.setParams).toHaveBeenCalledWith({ edit: '0' });
});

test('a new tour cannot be cancelled while "Fertig" is still saving', async () => {
  let finishSave: (value: null) => void = () => undefined;
  mockNameMutation = { ...mockIdleMutation, mutateAsync: jest.fn(() => new Promise((resolve) => { finishSave = resolve; })) };
  mockParams = { id: 'tour-1', edit: '1' };
  markNewTourDraft('tour-1');
  await renderScreen();

  await fireEvent.changeText(await screen.findByDisplayValue('Neue Tour'), 'Brockenrunde');
  await fireEvent.press(screen.getByLabelText('Fertig'));
  expect(screen.getByLabelText('Neue Tour abbrechen')).toBeDisabled();
  await fireEvent.press(screen.getByLabelText('Zurück zu den Touren'));

  await act(async () => finishSave(null));
  expect(mockDeleteTour).not.toHaveBeenCalled();
  expect(mockRouter.setParams).toHaveBeenCalledWith({ edit: '0' });
});

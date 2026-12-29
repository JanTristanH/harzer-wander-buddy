import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import ParkingDetailScreen from '@/app/parking/[id]';

let mockIsOffline = false;
let mockRoute: object | null = null;

jest.mock('@/hooks/use-open-tab', () => ({ useOpenTab: () => jest.fn() }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'torfhaus' }),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: async () => ({ granted: true }),
  getCurrentPositionAsync: async () => ({ coords: { latitude: 51.8, longitude: 10.5 } }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: 'token', isAuthenticated: true, isOffline: mockIsOffline }),
  useAdminAccess: () => ({ isAdmin: false }),
}));
jest.mock('@/lib/auth-actions', () => ({ useRequireSignInAction: () => jest.fn() }));
jest.mock('@/lib/queries', () => ({
  useParkingDetailQuery: () => ({
    data: {
      parking: { ID: 'torfhaus', name: 'Torfhaus', latitude: 51.835, longitude: 10.5 },
      nearbyStamps: [],
      nearbyParking: [
        { ID: 'a', name: 'Mit Route', distanceKm: 5.4, durationMinutes: 81, elevationGainMeters: 120, elevationLossMeters: 80 },
        { ID: 'b', name: 'Ohne Route', distanceKm: 3.9, durationMinutes: null, elevationGainMeters: null, elevationLossMeters: null, isStraightLine: true },
      ],
    },
    refetch: jest.fn(),
  }),
  useRouteToStampFromPositionQuery: () => ({ data: mockRoute, isPending: !mockRoute, refetch: jest.fn() }),
}));

test('names the straight line for nearby parking only when no walking route is known', async () => {
  await render(<ParkingDetailScreen />);
  expect(screen.getByText('5,4 km • 81 Min • ↑120 m ↓80 m')).toBeTruthy();
  expect(screen.getByText('3,9 km Luftlinie')).toBeTruthy();
});

test.each([
  ['offline as straight line', true, null, '3,9 km Luftlinie'],
  [
    'online as walking route',
    false,
    { distanceMeters: 5400, durationSeconds: 4860, elevationGainMeters: 120, elevationLossMeters: 80, isStraightLine: false },
    '5,4 km zu Fuß • ↑120 m ↓80 m',
  ],
  [
    'online as walking route without elevation when that is unknown',
    false,
    { distanceMeters: 5300, durationSeconds: 4860, elevationGainMeters: null, elevationLossMeters: null, isStraightLine: false },
    '5,3 km zu Fuß',
  ],
  [
    'online without a mode when an older backend does not name it, and with a measured elevation of 0 m',
    false,
    { distanceMeters: 5300, durationSeconds: 4860, elevationGainMeters: 0, elevationLossMeters: 0 },
    '5,3 km • ↑0 m ↓0 m',
  ],
  [
    'online as straight line when the backend found no walking route',
    false,
    { distanceMeters: 3892, durationSeconds: null, elevationGainMeters: null, elevationLossMeters: null, isStraightLine: true },
    '3,9 km Luftlinie',
  ],
])('shows the distance from the current position %s', async (_label, isOffline, route, text) => {
  mockIsOffline = isOffline;
  mockRoute = route;
  await render(<ParkingDetailScreen />);
  const before = screen.queryAllByText(text).length;
  await fireEvent.press(screen.getByText('Distanz berechnen'));
  await screen.findByText('Aktuelle Position');
  expect(screen.getAllByText(text)).toHaveLength(before + 1);
});

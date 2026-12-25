import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import FriendBookletScreen from '@/app/profile/booklets/[id]';
import { HttpStatusError } from '@/lib/api';

type Result = { data?: unknown; error?: unknown; refetch: jest.Mock };
const mockResults: Record<'booklets' | 'stamps' | 'overview', Result> = {
  booklets: { refetch: jest.fn() }, stamps: { refetch: jest.fn() }, overview: { refetch: jest.fn() },
};

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'dog', userId: 'mia' }),
  useRouter: () => ({ push: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/components/auth-locked-state', () => ({ SignInRequiredScreen: () => null }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isAuthenticated: true, isOffline: false }) }));
jest.mock('@/lib/queries', () => ({
  useStampBookletsQuery: () => mockResults.booklets,
  useFriendBookletStampsQuery: () => mockResults.stamps,
  useStampsOverviewQuery: () => mockResults.overview,
  useUserProfileOverviewQuery: () => ({ data: { name: 'Mia' } }),
}));

beforeEach(() => {
  mockResults.booklets = { data: [{ ID: 'dog', name: 'Bello', isPrimary: false, visitedCount: 1, totalCount: 2 }], refetch: jest.fn() };
  mockResults.stamps = { data: ['a'], refetch: jest.fn() };
  mockResults.overview = { data: { stamps: [{ ID: 'a', number: '1', name: 'Brocken' }, { ID: 'b', number: '2', name: 'Ilsestein' }] }, refetch: jest.fn() };
});

test('shows and filters collected and missing stamps without any way to change the booklet', async () => {
  await render(<FriendBookletScreen />);
  expect(screen.getByText('Heft von Mia')).toBeTruthy();
  expect(screen.getByLabelText('1, Brocken, Vorhanden')).toBeTruthy();
  expect(screen.getByLabelText('2, Ilsestein, Fehlt')).toBeTruthy();
  expect(screen.queryByText(/Umbenennen|Löschen|Primärheft|Kamera/)).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: 'Fehlt' }));
  expect(screen.queryByText('Brocken')).toBeNull();
  expect(screen.getByText('Ilsestein')).toBeTruthy();
});

test('explains hidden booklets and offers a retry after a failure', async () => {
  mockResults.booklets = { data: [], refetch: jest.fn() };
  const { unmount } = await render(<FriendBookletScreen />);
  expect(screen.getByText(/nicht mehr oder es ist für dich nicht sichtbar/)).toBeTruthy();
  await unmount();

  mockResults.booklets = { data: [{ ID: 'dog', name: 'Bello', isPrimary: false, visitedCount: 1, totalCount: 2 }], refetch: jest.fn() };
  // Deleted or hidden while the list of booklets was still cached.
  mockResults.stamps = { data: ['a'], error: new HttpStatusError(404, ''), refetch: jest.fn() };
  const gone = await render(<FriendBookletScreen />);
  expect(screen.getByText(/nicht mehr oder es ist für dich nicht sichtbar/)).toBeTruthy();
  expect(screen.queryByText('Brocken')).toBeNull();
  await gone.unmount();

  mockResults.stamps = { error: new Error('x'), refetch: jest.fn() };
  await render(<FriendBookletScreen />);
  await fireEvent.press(screen.getByText('Erneut versuchen'));
  expect(mockResults.stamps.refetch).toHaveBeenCalled();
  expect(mockResults.overview.refetch).not.toHaveBeenCalled();
});

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AccountLinkScreen from '@/app/account-link';
import { linkLegacyAccount } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const mockReplace = jest.fn();
const mockDismiss = jest.fn(async () => undefined);
const mockOffer = { found: true, name: 'Alte Wanderin', picture: 'https://example.com/alt.jpg', stampCount: 12, tourCount: 1, friendCount: 3,
  currentStampCount: 0, currentTourCount: 0 };
let mockCurrentOffer: object | null = mockOffer;
let mockResolved = true;
jest.mock('expo-router', () => ({
  Redirect: () => null,
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ replace: mockReplace, canDismiss: () => false }),
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ cancelQueries: jest.fn(async () => undefined), clear: jest.fn() }),
}));
jest.mock('@/lib/api', () => ({ linkLegacyAccount: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/query-persistence', () => ({ clearPersistedQueryCache: jest.fn(async () => undefined) }));
jest.mock('@/lib/legacy-account', () => ({
  useLegacyAccountOffer: () => ({ offer: mockCurrentOffer, dismissed: false, isResolved: mockResolved, dismiss: mockDismiss }),
}));
let mockOfflineVisits: object[] = [];
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => ({ isNative: true, canRecord: true, entries: mockOfflineVisits }) }));
jest.mock('@/lib/offline-notes', () => ({ useOfflineNotes: () => ({ isNative: true, ready: true, entries: [] }) }));
const preloadCurrentUserProfile = jest.fn(async () => ({ id: 'auth0|legacy', onboardingCompleted: true }));

beforeEach(() => {
  jest.clearAllMocks();
  mockOfflineVisits = [];
  mockCurrentOffer = mockOffer;
  mockResolved = true;
  (useAuth as jest.Mock).mockReturnValue({ canPerformWrites: true, isAuthenticated: true, isLoading: false,
    currentUserProfile: { id: 'supabase|new', onboardingCompleted: false },
    getValidAccessToken: async () => 'token', preloadCurrentUserProfile });
});

test('shows the found legacy account and takes it over', async () => {
  (linkLegacyAccount as jest.Mock).mockResolvedValue('ok');
  await render(<AccountLinkScreen />);
  expect(screen.getByText('Hey, bist du das?')).toBeTruthy();
  expect(screen.getByText('Alte Wanderin')).toBeTruthy();
  expect(screen.getByText('12 Stempelstellen')).toBeTruthy();
  expect(screen.getByTestId('legacy-account-picture')).toBeTruthy();
  expect(screen.queryByText(/alte App/)).toBeNull();
  await fireEvent.press(screen.getByLabelText('Ja, das bin ich – Konto weiterführen'));
  await waitFor(() => expect(screen.getByText('Schön, dass du wieder da bist!')).toBeTruthy());
  expect(screen.getByText(/alte App .*löschen/)).toBeTruthy();
  expect(linkLegacyAccount).toHaveBeenCalledWith('token');
  expect(preloadCurrentUserProfile).toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Weiter wandern'));
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('declining remembers the choice and continues with the onboarding', async () => {
  await render(<AccountLinkScreen />);
  await fireEvent.press(screen.getByLabelText('Nein, ich starte neu'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/onboarding'));
  expect(mockDismiss).toHaveBeenCalled();
  expect(linkLegacyAccount).not.toHaveBeenCalled();
});

test('a takeover whose response was lost is detected and not repeated', async () => {
  (linkLegacyAccount as jest.Mock).mockRejectedValue(new Error('Network request failed'));
  await render(<AccountLinkScreen />);
  await fireEvent.press(screen.getByLabelText('Ja, das bin ich – Konto weiterführen'));
  await waitFor(() => expect(screen.getByText('Schön, dass du wieder da bist!')).toBeTruthy());
  expect(linkLegacyAccount).toHaveBeenCalledTimes(1);
});

test('unsynced offline visits block the takeover', async () => {
  mockOfflineVisits = [{ id: 'v1', status: 'pending' }];
  await render(<AccountLinkScreen />);
  expect(screen.getByText(/offline gespeicherte Stempel/)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Ja, das bin ich – Konto weiterführen'));
  expect(linkLegacyAccount).not.toHaveBeenCalled();
});

test('shows the loading state while the account is searched', async () => {
  mockCurrentOffer = null;
  mockResolved = false;
  await render(<AccountLinkScreen />);
  expect(screen.getByLabelText('Konto wird gesucht')).toBeTruthy();
});

test('falls back to the initial when the legacy account has no picture', async () => {
  mockCurrentOffer = { ...mockOffer, picture: null };
  await render(<AccountLinkScreen />);
  expect(screen.queryByTestId('legacy-account-picture')).toBeNull();
  expect(screen.getByText('A')).toBeTruthy();
});

test('an offer that is revoked on refresh is not kept visible', async () => {
  const view = await render(<AccountLinkScreen />);
  expect(screen.getByTestId('legacy-account-picture')).toBeTruthy();
  mockCurrentOffer = null;
  await view.rerender(<AccountLinkScreen />);
  expect(screen.queryByTestId('legacy-account-picture')).toBeNull();
  expect(screen.getByText('Kein bisheriges Konto gefunden')).toBeTruthy();
});

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AccountPrivacyScreen from '@/app/account-privacy';
import { deleteMyAccount } from '@/lib/api';
import { useAuth } from '@/lib/auth';

jest.mock('@/lib/api', () => ({ deleteMyAccount: jest.fn(), exportMyData: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
let mockPremium: object | undefined;
jest.mock('@/lib/premium', () => ({ usePremiumStatus: () => ({ data: mockPremium }) }));
const mockHasAppleIdentity = jest.fn(async () => false);
const mockRequestAppleCode = jest.fn(async (): Promise<string | null> => 'apple-code');
let mockNativeApple = true;
jest.mock('@/lib/apple-auth', () => ({
  MANUAL_APPLE_REVOCATION_HINT: 'Manueller Apple-Widerruf: account.apple.com',
  hasAppleIdentity: () => mockHasAppleIdentity(),
  requestAppleAuthorizationCode: () => mockRequestAppleCode(),
  supportsNativeAppleSignIn: () => mockNativeApple,
}));
const mockLegacyOffer = jest.fn((_options: { active: boolean }) => ({ offer: null as object | null, dismissed: false, isResolved: true, dismiss: jest.fn() }));
jest.mock('@/lib/legacy-account', () => ({ useLegacyAccountOffer: (options: { active: boolean }) => mockLegacyOffer(options) }));
const logout = jest.fn();
const getValidAccessToken = jest.fn(async () => 'token');
beforeEach(() => {
  jest.clearAllMocks();
  mockNativeApple = true;
  mockPremium = undefined;
  mockHasAppleIdentity.mockResolvedValue(false);
  mockRequestAppleCode.mockResolvedValue('apple-code');
  (useAuth as jest.Mock).mockReturnValue({ isAuthenticated: true, isOffline: false, logout, getValidAccessToken });
});
test('deletion requires typing and final confirmation, then reports success and logs out', async () => {
  (deleteMyAccount as jest.Mock).mockResolvedValue('Deine App-Daten wurden gelöscht.');
  await render(<AccountPrivacyScreen />);
  const deleteButton = screen.getAllByText('Konto endgültig löschen').at(-1)!;
  await fireEvent.press(deleteButton);
  expect(deleteMyAccount).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Bestätigung der Kontolöschung'), 'LÖSCHEN');
  await fireEvent.press(deleteButton);
  expect(screen.getByText('Konto wirklich endgültig löschen?')).toBeTruthy();
  expect(deleteMyAccount).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Abbrechen' }));
  expect(screen.queryByText('Konto wirklich endgültig löschen?')).toBeNull();
  expect(deleteMyAccount).not.toHaveBeenCalled();
  await fireEvent.press(deleteButton);
  await fireEvent.press(screen.getByRole('button', { name: 'Jetzt endgültig löschen' }));
  await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  expect(logout).toHaveBeenCalledWith({ discardOfflineData: true });
  expect(deleteMyAccount).toHaveBeenCalledWith('token', null);
  expect(mockRequestAppleCode).not.toHaveBeenCalled();
  expect(screen.getByText('Deine App-Daten wurden gelöscht.')).toBeTruthy();
});
test('a failed deletion keeps the session and explains the error', async () => {
  (deleteMyAccount as jest.Mock).mockRejectedValue(new Error('Vorübergehend nicht verfügbar'));
  await render(<AccountPrivacyScreen />);
  await fireEvent.changeText(screen.getByLabelText('Bestätigung der Kontolöschung'), 'LÖSCHEN');
  await fireEvent.press(screen.getAllByText('Konto endgültig löschen').at(-1)!);
  await fireEvent.press(screen.getByRole('button', { name: 'Jetzt endgültig löschen' }));
  expect(screen.queryByText('Konto wirklich endgültig löschen?')).toBeNull();
  await waitFor(() => expect(screen.getByText('Vorübergehend nicht verfügbar')).toBeTruthy());
  expect(logout).not.toHaveBeenCalled();
});
test('offers the takeover of a legacy account with the same e-mail address', async () => {
  await render(<AccountPrivacyScreen />);
  expect(screen.queryByText('Bisheriges Konto übernehmen')).toBeNull();
  mockLegacyOffer.mockReturnValue({ offer: { found: true }, dismissed: true, isResolved: true, dismiss: jest.fn() });
  await render(<AccountPrivacyScreen />);
  expect(screen.getByText('Bisheriges Konto übernehmen')).toBeTruthy();
  expect(screen.getByText('Bisheriges Konto ansehen')).toBeTruthy();
});
test('offline keeps deletion disabled even with the confirmation typed', async () => {
  (useAuth as jest.Mock).mockReturnValue({ isAuthenticated: true, isOffline: true, logout, getValidAccessToken });
  await render(<AccountPrivacyScreen />);
  await fireEvent.changeText(screen.getByLabelText('Bestätigung der Kontolöschung'), 'LÖSCHEN');
  await fireEvent.press(screen.getAllByText('Konto endgültig löschen').at(-1)!);
  expect(deleteMyAccount).not.toHaveBeenCalled();
  expect(screen.getByText('Für Export und Löschung brauchst du eine Internetverbindung.')).toBeTruthy();
});
test('Apple accounts confirm their Apple ID so the backend can revoke the Apple token', async () => {
  mockHasAppleIdentity.mockResolvedValue(true);
  (deleteMyAccount as jest.Mock).mockResolvedValue('Deine App-Daten wurden gelöscht.');
  await render(<AccountPrivacyScreen />);
  await fireEvent.changeText(screen.getByLabelText('Bestätigung der Kontolöschung'), 'LÖSCHEN');
  await fireEvent.press(screen.getAllByText('Konto endgültig löschen').at(-1)!);
  // Erst die Bestätigung im Dialog öffnet Apples Abfrage.
  expect(mockRequestAppleCode).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Jetzt endgültig löschen' }));
  await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  expect(deleteMyAccount).toHaveBeenCalledWith('token', 'apple-code');
  expect(screen.getByText('Kontolöschung bestätigt')).toBeTruthy();
});
test('canceling the Apple confirmation keeps the account and the session', async () => {
  mockHasAppleIdentity.mockResolvedValue(true);
  mockRequestAppleCode.mockResolvedValue(null);
  await render(<AccountPrivacyScreen />);
  await fireEvent.changeText(screen.getByLabelText('Bestätigung der Kontolöschung'), 'LÖSCHEN');
  await fireEvent.press(screen.getAllByText('Konto endgültig löschen').at(-1)!);
  await fireEvent.press(screen.getByRole('button', { name: 'Jetzt endgültig löschen' }));
  await waitFor(() => expect(screen.getByText(/Kontolöschung abgebrochen/)).toBeTruthy());
  expect(deleteMyAccount).not.toHaveBeenCalled();
  expect(logout).not.toHaveBeenCalled();
});
test('without native Apple sign-in the manual revocation hint is shown and deletion proceeds without a code', async () => {
  mockNativeApple = false;
  mockHasAppleIdentity.mockResolvedValue(true);
  (deleteMyAccount as jest.Mock).mockResolvedValue('Deine App-Daten wurden gelöscht.');
  await render(<AccountPrivacyScreen />);
  await waitFor(() => expect(screen.getByText('Manueller Apple-Widerruf: account.apple.com')).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText('Bestätigung der Kontolöschung'), 'LÖSCHEN');
  await fireEvent.press(screen.getAllByText('Konto endgültig löschen').at(-1)!);
  await fireEvent.press(screen.getByRole('button', { name: 'Jetzt endgültig löschen' }));
  await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  expect(mockRequestAppleCode).not.toHaveBeenCalled();
  expect(deleteMyAccount).toHaveBeenCalledWith('token', null);
});

test.each([['annual', true], ['pass', false]])('before the deletion only the yearly subscription is said to go on (%s)', async (kind, shown) => {
  mockPremium = { enabled: true, premium: true, kind };
  await render(<AccountPrivacyScreen />);
  expect(!!screen.queryByText(/Premium-Abo läuft im Store weiter/)).toBe(shown);
});

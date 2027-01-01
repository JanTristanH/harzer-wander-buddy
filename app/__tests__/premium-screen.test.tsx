import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { StyleSheet } from 'react-native';

import PremiumScreen from '@/app/premium';
import { BuddyColors } from '@/constants/theme';
import type { PremiumStatus } from '@/lib/api';

const free: PremiumStatus = {
  enabled: true, premium: false, kind: null, unconfirmed: false, purchasesReady: true, limit: 5, remaining: 3,
};
let mockStatus: PremiumStatus | undefined;
let mockStatusError = false;
let mockFresh = true;
let mockAuthenticated = true;
let mockCanPurchase = true;
const mockRefetch = jest.fn();
const mockOffers = jest.fn();
const mockRestore = jest.fn();
const mockRouter = { push: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  Link: ({ children }: { children: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text accessibilityRole="link">{children}</Text>;
  },
}));
jest.mock('@/components/auth-locked-state', () => ({
  SignInRequiredScreen: ({ title }: { title: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text>{title}</Text>;
  },
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ isAuthenticated: mockAuthenticated, isOffline: false }), useIdTokenClaims: () => ({ sub: 'alice' }),
}));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn() }));
jest.mock('@/lib/premium', () => ({
  formatPassEnd: () => '14.08.2027, 12:00 Uhr',
  usePremiumStatus: () => {
    const [, update] = require('react').useReducer((n: number) => n + 1, 0);
    return {
      data: mockStatus, isError: mockStatusError, isFetching: false, isFetchedAfterMount: mockFresh,
      refetch: async () => { const result = await mockRefetch(); update(); return result ?? { data: mockStatus, isError: mockStatusError }; },
    };
  },
}));
jest.mock('@/lib/revenuecat', () => ({
  canPurchase: () => mockCanPurchase, isTestStore: () => false,
  loadPremiumOffers: () => mockOffers(), restorePurchases: () => mockRestore(), getSubscriptionManagementUrl: async () => null,
}));

const offers = (buy: jest.Mock = jest.fn(async () => 'done')) => ({ annual: { price: '7,99 €', buy }, pass: { price: '2,99 €', buy } });

let client: QueryClient;
const show = () => render(<QueryClientProvider client={client}><PremiumScreen /></QueryClientProvider>);
/** Labels of the green buttons; Design.md allows one per page. */
const primaryButtons = () => screen.queryAllByRole('button')
  .filter(({ props }) => StyleSheet.flatten(typeof props.style === 'function' ? props.style({ pressed: false }) : props.style)?.backgroundColor === BuddyColors.primary)
  .map((button) => within(button).getByText(/\S/).props.children);

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient();
  mockStatus = free;
  mockStatusError = false;
  mockFresh = true;
  mockAuthenticated = true;
  mockCanPurchase = true;
  mockRefetch.mockReset();
  mockRestore.mockReset().mockResolvedValue(undefined);
  mockOffers.mockReset().mockResolvedValue(offers());
});
afterEach(() => client.clear());

test('shows what is free, what Premium adds, and both offers with the prices of the store', async () => {
  await show();
  expect(await screen.findByText('7,99 € pro Jahr')).toBeTruthy();
  expect(screen.getByText('2,99 € einmalig')).toBeTruthy();
  expect(screen.getByText(/Noch 3 von 5/)).toBeTruthy();
  expect(screen.getByText(/Stempeln, Karte, Freunde/)).toBeTruthy();
  expect(screen.getByText('Datenschutz')).toBeTruthy();
  expect(screen.getByText('Nutzungshinweise')).toBeTruthy();
  expect(screen.queryByText(/Gruppenpass|Freundespass/)).toBeNull();
  expect(primaryButtons()).toEqual(['Für 7,99 € pro Jahr abonnieren']);
  await fireEvent.press(screen.getByRole('radio', { name: /Urlaubspass/ }));
  expect(primaryButtons()).toEqual(['Einmalig für 2,99 € kaufen']);
});

test('a purchase counts once the server confirms it, and is not offered again before that', async () => {
  const buy = jest.fn(async () => 'done');
  mockOffers.mockResolvedValue(offers(buy));
  await show();
  await fireEvent.press(await screen.findByRole('button', { name: 'Für 7,99 € pro Jahr abonnieren' }));
  expect(await screen.findByText(/Freischaltung dauert noch einen Moment/)).toBeTruthy();
  expect(primaryButtons()).toEqual(['Status aktualisieren']);
  expect(screen.queryByRole('radio')).toBeNull();
  mockStatus = { ...free, premium: true, kind: 'annual', remaining: null };
  await fireEvent.press(screen.getByRole('button', { name: 'Status aktualisieren' }));
  expect(await screen.findByText('Dein Premium ist aktiv')).toBeTruthy();
  expect(primaryButtons()).toEqual(['Runde planen']);
  expect(buy).toHaveBeenCalledTimes(1);
});

test('a cancelled purchase and a failing store leave the offer open', async () => {
  const buy = jest.fn().mockResolvedValueOnce('cancelled').mockRejectedValueOnce(new Error('x'));
  mockOffers.mockResolvedValue(offers(buy));
  await show();
  const button = await screen.findByRole('button', { name: 'Für 7,99 € pro Jahr abonnieren' });
  await fireEvent.press(button);
  expect(await screen.findByText(/Es wurde nichts abgebucht/)).toBeTruthy();
  await fireEvent.press(button);
  expect(await screen.findByText(/Store ist gerade nicht erreichbar/)).toBeTruthy();
  expect(primaryButtons()).toEqual(['Für 7,99 € pro Jahr abonnieren']);
});

test('an active pass shows its end and no offers', async () => {
  mockStatus = { ...free, premium: true, kind: 'pass', passExpiresAt: '2027-08-14T10:00:00Z', remaining: null };
  await show();
  expect(screen.getByText(/Gültig bis 14.08.2027, 12:00 Uhr/)).toBeTruthy();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Abo verwalten' })).toBeNull();
  expect(mockOffers).not.toHaveBeenCalled();
});

test('only the yearly subscription can be managed', async () => {
  mockStatus = { ...free, premium: true, kind: 'annual', remaining: null };
  await show();
  await fireEvent.press(screen.getByRole('button', { name: 'Abo verwalten' }));
  expect(await screen.findByText(/in dem Store, in dem du es abgeschlossen hast/)).toBeTruthy();
});

test('nothing is sold to an account that may have paid already', async () => {
  mockStatus = { ...free, unconfirmed: true };
  await show();
  expect(screen.getByText(/kann gerade nicht geprüft werden/)).toBeTruthy();
  expect(primaryButtons()).toEqual(['Status aktualisieren']);
  expect(mockOffers).not.toHaveBeenCalled();
});

test('an old status neither sells nor denies a purchase', async () => {
  mockFresh = false;
  const view = await show();
  expect(screen.getByLabelText('Premium wird geladen')).toBeTruthy();
  await view.unmount();
  mockFresh = true;
  mockStatusError = true;
  await show();
  expect(primaryButtons()).toEqual(['Status aktualisieren']);
  await fireEvent.press(screen.getByRole('button', { name: 'Käufe wiederherstellen' }));
  expect(await screen.findByText(/versuche es später erneut/)).toBeTruthy();
  expect(mockOffers).not.toHaveBeenCalled();
});

test('while a payment is pending nothing else can be bought', async () => {
  mockOffers.mockResolvedValue(offers(jest.fn(async () => 'pending')));
  await show();
  await fireEvent.press(await screen.findByRole('button', { name: 'Für 7,99 € pro Jahr abonnieren' }));
  expect(await screen.findByText(/wartet noch auf eine Bestätigung/)).toBeTruthy();
  expect(primaryButtons()).toEqual(['Status aktualisieren']);
});

test('restoring says what the server found', async () => {
  await show();
  const button = await screen.findByRole('button', { name: 'Käufe wiederherstellen' });
  await fireEvent.press(button);
  expect(await screen.findByText('Es wurde kein laufender Kauf gefunden.')).toBeTruthy();
  mockRefetch.mockImplementation(async () => { mockStatus = { ...free, premium: true, kind: 'annual' }; });
  await fireEvent.press(button);
  expect(await screen.findByText('Premium ist für dein Konto aktiv.')).toBeTruthy();
});

test('without a store, as in the web app, the page explains where to buy', async () => {
  mockCanPurchase = false;
  await show();
  expect(screen.getByText('Käufe sind gerade nicht möglich.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Käufe wiederherstellen' })).toBeNull();
  expect(primaryButtons()).toEqual(['Runde planen']);
});

test('missing offers can be loaded again', async () => {
  mockOffers.mockRejectedValueOnce(new Error('offline'));
  await show();
  await fireEvent.press(await screen.findByRole('button', { name: 'Angebote erneut laden' }));
  await waitFor(() => expect(primaryButtons()).toEqual(['Für 7,99 € pro Jahr abonnieren']));
});

test('switched off, not signed in or without an answer nothing is offered', async () => {
  mockStatus = { enabled: false };
  const { unmount } = await show();
  expect(screen.getByText('Diese Seite ist gerade nicht verfügbar.')).toBeTruthy();
  expect(primaryButtons()).toEqual([]);
  await unmount();
  mockStatus = undefined;
  mockStatusError = true;
  const second = await show();
  expect(primaryButtons()).toEqual(['Erneut versuchen']);
  await second.unmount();
  mockAuthenticated = false;
  await act(async () => { await show(); });
  expect(screen.getByText('Premium gehört zu deinem Konto')).toBeTruthy();
  expect(mockOffers).not.toHaveBeenCalled();
});

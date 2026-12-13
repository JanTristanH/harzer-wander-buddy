import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { TourPremium } from '@/components/tour-premium';
import { loadPremiumOffers, restorePremium, subscriptionsEnabled } from '@/lib/revenuecat';

jest.mock('expo-router', () => ({ Link: jest.requireActual('react-native').Text }));
jest.mock('@/lib/revenuecat', () => ({
  subscriptionsEnabled: jest.fn(), isTestStore: () => true,
  loadPremiumOffers: jest.fn(), restorePremium: jest.fn(),
}));
const quota = { enabled: true, purchasesReady: true, remaining: 3, limit: 5 };
const purchase = jest.fn();
const refresh = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(subscriptionsEnabled).mockReturnValue(true);
  jest.mocked(loadPremiumOffers).mockResolvedValue({ annual: { price: '7,99 €', purchase }, pass: null });
});

test('displays the quota without a store and hides purchase controls', () => {
  jest.mocked(subscriptionsEnabled).mockReturnValue(false);
  render(<TourPremium quota={quota} refresh={refresh} />);
  expect(screen.getByText('3 von 5 Berechnungen frei')).toBeTruthy();
  expect(screen.queryByText('Premium entdecken')).toBeNull();
});

test('only buys on explicit tap, refreshes the server and prevents duplicate purchases', async () => {
  purchase.mockResolvedValue(true);
  render(<TourPremium quota={quota} refresh={refresh} />);
  fireEvent.press(screen.getByText('Premium entdecken'));
  const button = await screen.findByText('Für 7,99 € pro Jahr abonnieren');
  expect(purchase).not.toHaveBeenCalled();
  fireEvent.press(button);
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/pro Jahr abonnieren/)).toBeNull();
});

test('a cancelled payment leaves the quota intact', async () => {
  purchase.mockRejectedValue({ userCancelled: true });
  render(<TourPremium quota={quota} refresh={refresh} />);
  fireEvent.press(screen.getByText('Premium entdecken'));
  fireEvent.press(await screen.findByText(/pro Jahr abonnieren/));
  expect(await screen.findByText('Kauf abgebrochen.')).toBeTruthy();
  expect(refresh).not.toHaveBeenCalled();
});

test('restores without an available offering', async () => {
  jest.mocked(loadPremiumOffers).mockResolvedValue({ annual: null, pass: null });
  jest.mocked(restorePremium).mockResolvedValue(true);
  render(<TourPremium quota={quota} refresh={refresh} />);
  fireEvent.press(screen.getByText('Premium entdecken'));
  await screen.findByText(/Angebot ist gerade/);
  fireEvent.press(screen.getByText('Käufe wiederherstellen'));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
});

test('can recheck an active subscription without offering a second purchase', async () => {
  jest.mocked(restorePremium).mockResolvedValue(true);
  render(<TourPremium quota={{ ...quota, premium: true }} refresh={refresh} />);
  fireEvent.press(screen.getByText('Abo verwalten'));
  fireEvent.press(screen.getByText('Käufe wiederherstellen'));
  expect(await screen.findByText(/Premium-Abo wiederhergestellt/)).toBeTruthy();
  expect(loadPremiumOffers).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('immediate 14-day pass is separate from the recurring annual plan', async () => {
  const buyPass = jest.fn().mockResolvedValue(true);
  jest.mocked(loadPremiumOffers).mockResolvedValue({
    annual: { price: '7,99 €', purchase }, pass: { price: '2,99 €', purchase: buyPass },
  });
  render(<TourPremium quota={quota} refresh={refresh} />);
  fireEvent.press(screen.getByText('Premium entdecken'));
  const pass = await screen.findByText('Urlaubspass');
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  expect(screen.queryByText(/Einmalig für/)).toBeNull();
  fireEvent.press(pass);
  expect(screen.queryByText(/pro Jahr abonnieren/)).toBeNull();
  expect(buyPass).not.toHaveBeenCalled();
  expect(screen.getByText(/Gilt sofort ab Kauf/)).toBeTruthy();
  fireEvent.press(screen.getByText('Einmalig für 2,99 € kaufen'));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(buyPass).toHaveBeenCalledTimes(1);
  expect(purchase).not.toHaveBeenCalled();
});

test('active pass shows expiry instead of a subscription management button', () => {
  render(<TourPremium quota={{ ...quota, premium: true, passExpiresAt: '2027-01-03T13:00:00Z' }} refresh={refresh} />);
  expect(screen.getByText(/Gültig bis/)).toBeTruthy();
  fireEvent.press(screen.getByText('Passdetails'));
  expect(screen.queryByText('Abo verwalten')).toBeNull();
  expect(loadPremiumOffers).not.toHaveBeenCalled();
});

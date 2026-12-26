import React from 'react';
import { dehydrate, hydrate, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { NewsletterConsentCard } from '@/components/newsletter-consent-card';
import { fetchNewsletterConsent, grantNewsletterConsent, withdrawNewsletterConsent } from '@/lib/api';
import { queryPersistOptions } from '@/lib/query-persistence';

const mockAuth = { isAuthenticated: true, isOffline: false };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth, useIdTokenClaims: () => ({ sub: 'user' }) }));
jest.mock('@/lib/queries', () => ({ useAuthorizedRequest: () => (request: (token: string) => unknown) => request('token') }));
jest.mock('@/lib/api', () => ({
  HttpStatusError: class HttpStatusError extends Error {},
  fetchNewsletterConsent: jest.fn(), grantNewsletterConsent: jest.fn(), withdrawNewsletterConsent: jest.fn(),
}));

const off = { granted: false, grantedAt: null, email: 'a@example.com', textVersion: 'v1', text: 'Einwilligung an a@example.com' };
const on = { ...off, granted: true, grantedAt: '2026-12-22T12:00:00.000Z' };
let client: QueryClient;
const show = () => render(
  <QueryClientProvider client={client}><NewsletterConsentCard /></QueryClientProvider>
);
async function loadedClient(state: typeof off | typeof on) {
  await client.fetchQuery({ queryKey: ['newsletter-consent', 'user'], queryFn: () => state });
  return client;
}
const NAME = 'Newsletter per E-Mail';
/** The switch once the server confirmed the state. */
const toggle = () => screen.findByRole('switch', { name: NAME, disabled: false });

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.isOffline = false;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.mocked(fetchNewsletterConsent).mockResolvedValue(off);
});
afterEach(() => client.clear());

test('is off by default, shows only the confirmed state and withdraws with the same switch', async () => {
  let confirm!: (value: typeof on) => void;
  jest.mocked(grantNewsletterConsent).mockReturnValue(new Promise((resolve) => { confirm = resolve; }));
  jest.mocked(withdrawNewsletterConsent).mockResolvedValue(off);
  await show();
  expect((await toggle()).props.value).toBe(false);
  expect(screen.getByText(off.text)).toBeTruthy();

  await fireEvent(await toggle(), 'valueChange', true);
  await screen.findByText('Wird gespeichert…');
  expect(screen.getByRole('switch', { name: NAME, disabled: true }).props.value).toBe(false);
  await act(async () => confirm(on));
  await waitFor(async () => expect((await toggle()).props.value).toBe(true));
  expect(grantNewsletterConsent).toHaveBeenCalledWith('token', off, 'profile');

  await fireEvent(await toggle(), 'valueChange', false);
  await screen.findByText('Deine Einwilligung ist widerrufen.');
  expect((await toggle()).props.value).toBe(false);
});

test('a failed withdrawal keeps showing the consent; a lost response shows what the server saved', async () => {
  jest.mocked(fetchNewsletterConsent).mockResolvedValue(on);
  jest.mocked(withdrawNewsletterConsent).mockRejectedValue(new TypeError('Failed to fetch'));
  await show();
  await fireEvent(await toggle(), 'valueChange', false);
  await screen.findByText('Deine Änderung wurde nicht gespeichert. Bitte versuche es noch einmal.');
  expect((await toggle()).props.value).toBe(true);

  jest.mocked(fetchNewsletterConsent).mockResolvedValue(off);
  await fireEvent(await toggle(), 'valueChange', false);
  await waitFor(async () => expect((await toggle()).props.value).toBe(false));
  expect(screen.queryByText(/nicht gespeichert/)).toBeNull();
});

test('keeps a failed withdrawal visible when the state cannot be reloaded', async () => {
  jest.mocked(fetchNewsletterConsent).mockResolvedValueOnce(on).mockRejectedValue(new TypeError('Failed to fetch'));
  jest.mocked(withdrawNewsletterConsent).mockRejectedValue(new TypeError('Failed to fetch'));
  await show();
  await fireEvent(await toggle(), 'valueChange', false);
  await screen.findByText('Erneut laden');
  expect(screen.getByText(/Änderung wurde nicht bestätigt/)).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('without a confirmed state there is no switch', async () => {
  jest.mocked(fetchNewsletterConsent).mockRejectedValue(new Error('500'));
  const failed = await show();
  await screen.findByText('Erneut laden');
  expect(screen.queryByRole('switch')).toBeNull();
  await failed.unmount();

  mockAuth.isOffline = true;
  await show();
  expect(screen.getByText(/mit einer Internetverbindung/)).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('the stored state shows right away but stays locked until the server corrected it', async () => {
  const stored = dehydrate(await loadedClient(on), queryPersistOptions.dehydrateOptions);
  // Written by an earlier app session.
  stored.queries[0].state.dataUpdatedAt -= 60_000;
  client.clear();
  hydrate(client, stored);
  let answer!: (value: typeof off) => void;
  jest.mocked(fetchNewsletterConsent).mockReturnValue(new Promise((resolve) => { answer = resolve; }));

  await show();
  const locked = screen.getByRole('switch', { name: NAME, disabled: true });
  expect(locked.props.value).toBe(true);
  expect(screen.getByText('Zugestimmt am 22. Dezember 2026')).toBeTruthy();
  expect(screen.queryByText('Wird geladen…')).toBeNull();
  await fireEvent(locked, 'valueChange', false);
  await fireEvent(locked, 'valueChange', true);
  expect(withdrawNewsletterConsent).not.toHaveBeenCalled();
  expect(grantNewsletterConsent).not.toHaveBeenCalled();

  await act(async () => answer(off));
  await waitFor(async () => expect((await toggle()).props.value).toBe(false));
  expect(grantNewsletterConsent).not.toHaveBeenCalled();
});

test('a stored state never shows for another account', async () => {
  client.setQueryData(['newsletter-consent', 'other'], on);
  jest.mocked(fetchNewsletterConsent).mockReturnValue(new Promise(() => {}));
  await show();
  expect(screen.getByRole('switch', { name: NAME, disabled: true }).props.value).toBe(false);
  expect(screen.getByText('Wird geladen…')).toBeTruthy();
  expect(screen.queryByText(on.text)).toBeNull();
});

test('an answer that arrives after the logout stores nothing', async () => {
  let confirm!: (value: typeof on) => void;
  jest.mocked(grantNewsletterConsent).mockReturnValue(new Promise((resolve) => { confirm = resolve; }));
  const view = await show();
  await fireEvent(await toggle(), 'valueChange', true);
  await view.unmount();
  client.clear();
  await act(async () => confirm(on));
  expect(client.getQueryCache().getAll()).toEqual([]);
});

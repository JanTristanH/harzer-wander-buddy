import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import LoginScreen from '@/app/login';
import { AuthProvider } from '@/lib/auth';

const mockSignUp = jest.fn();
const mockResend = jest.fn();
jest.mock('@tanstack/react-query', () => ({ useIsRestoring: () => false }));
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text>{children}</Text>;
  },
  Redirect: () => null,
  useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ mode: 'signup' }),
}));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock('expo-auth-session', () => ({ makeRedirectUri: () => 'harzerwanderbuddyapp://auth/callback' }));
jest.mock('expo-linking', () => ({ addEventListener: () => ({ remove: jest.fn() }), getInitialURL: async () => null }));
jest.mock('@/lib/config', () => ({
  appConfig: { authMode: 'sso', supabaseUrl: 'https://test.supabase.co', supabaseOAuthProviders: ['google', 'apple'] },
  getMissingConfig: () => [],
}));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
jest.mock('@/lib/auth-storage', () => ({
  clearLegacyAuthStorage: async () => {},
  authStorage: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
}));
jest.mock('@/lib/supabase', () => ({ supabaseStorageKey: 'session-key', getSupabase: () => ({ auth: {
  getSession: async () => ({ data: { session: null }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }),
  startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn(),
  signUp: mockSignUp, resend: mockResend,
} }) }));
jest.mock('@/lib/api', () => ({ fetchCurrentUserProfile: jest.fn() }));
jest.mock('@/lib/query-client', () => ({ queryClient: { cancelQueries: jest.fn(async () => {}), clear: jest.fn() } }));
jest.mock('@/lib/query-persistence', () => ({ clearPersistedQueryCache: jest.fn(async () => {}) }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));

const SENT = /(haben|wurde).*(gesendet|verschickt|zugestellt)/;
let now: jest.SpyInstance;
beforeEach(() => { jest.clearAllMocks(); now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000); });
afterEach(() => now.mockRestore());

async function submitSignup() {
  const view = await render(<AuthProvider><LoginScreen /></AuthProvider>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Konto erstellen' })).toBeEnabled());
  await fireEvent.changeText(screen.getByLabelText('E-Mail'), 'test@example.invalid');
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'test-only-password');
  await fireEvent.changeText(screen.getByLabelText('Passwort wiederholen'), 'test-only-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));
  return view;
}

it('shows the same neutral next step for new and already confirmed addresses, also after a resend', async () => {
  mockResend.mockResolvedValue({ data: {}, error: null });
  const views: unknown[] = [];
  // Supabase answers a repeated signup with HTTP 200 and an empty identities list.
  for (const identities of [[{ provider: 'email' }], []]) {
    now.mockReturnValue(1_000_000);
    mockSignUp.mockResolvedValueOnce({ data: { user: { id: 'synthetic', identities }, session: null }, error: null });
    const view = await submitSignup();
    expect(screen.getByText(/Falls du schon ein Konto hast, geh zur Anmeldung.*Google, Apple/)).toBeTruthy();
    expect(screen.queryByText(SENT)).toBeNull();
    const first = view.toJSON();

    now.mockReturnValue(1_000_000 + 90_000);
    await screen.findByText('E-Mail erneut anfordern', {}, { timeout: 5000 });
    await fireEvent.press(screen.getByText('E-Mail erneut anfordern'));
    expect(mockResend).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'signup', email: 'test@example.invalid' }));
    expect(screen.getByText(/^Anfrage erhalten/)).toBeTruthy();
    expect(screen.queryByText(SENT)).toBeNull();
    expect(screen.getByText('Erneut anfordern in 90 s')).toBeTruthy();
    views.push(JSON.stringify([first, view.toJSON()]));

    await fireEvent.press(screen.getByText('Zur Anmeldung'));
    expect(screen.getByText('Mit Google anmelden')).toBeTruthy();
    await view.unmount();
  }
  expect(mockResend).toHaveBeenCalledTimes(2);
  expect(views[1]).toBe(views[0]);
});

it.each([
  ['over_email_send_rate_limit', /Zu viele Anfragen/],
  ['weak_password', /Passwort ist zu schwach/],
  [undefined, /Registrierung ist fehlgeschlagen/],
])('keeps the form open and explains a rejected signup (%s)', async (code, message) => {
  mockSignUp.mockResolvedValueOnce({ data: { user: null, session: null }, error: { code } });
  await submitSignup();
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(screen.getByRole('button', { name: 'Konto erstellen' })).toBeTruthy();
});

it('reports a failed resend without claiming success and allows a retry', async () => {
  mockSignUp.mockResolvedValueOnce({ data: { user: {}, session: null }, error: null });
  mockResend.mockResolvedValueOnce({ data: {}, error: { code: undefined } });
  await submitSignup();
  now.mockReturnValue(1_000_000 + 90_000);
  await screen.findByText('E-Mail erneut anfordern', {}, { timeout: 5000 });
  await fireEvent.press(screen.getByText('E-Mail erneut anfordern'));
  expect(screen.getByRole('alert')).toHaveTextContent(/konnte nicht erneut angefordert werden/);
  expect(screen.queryByText(/^Anfrage erhalten/)).toBeNull();
  expect(screen.getByRole('button', { name: 'E-Mail erneut anfordern' })).toBeEnabled();
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';

import LoginScreen from '@/app/login';
import { useAuth } from '@/lib/auth';

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text>{children}</Text>;
  },
  Redirect: () => null,
  useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ mode: mockRequestedMode, save: mockSave }),
}));
let mockRequestedMode: string | undefined;
let mockSave: string | undefined;

jest.mock('expo-apple-authentication', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    AppleAuthenticationButtonStyle: { WHITE_OUTLINE: 1 },
    AppleAuthenticationButtonType: { SIGN_IN: 0, SIGN_UP: 2 },
    // Der Systembutton beschriftet sich nativ; hier reicht ein lesbares Abbild.
    AppleAuthenticationButton: ({ buttonType, buttonStyle, onPress }: { buttonType: number; buttonStyle: number; onPress: () => void }) => (
      <Pressable accessibilityRole="button" onPress={onPress}>
        <Text>{`Apple-Systembutton ${buttonType === 2 ? 'SIGN_UP' : 'SIGN_IN'} ${buttonStyle === 1 ? 'WHITE_OUTLINE' : buttonStyle}`}</Text>
      </Pressable>
    ),
  };
});

jest.mock('@/lib/onboarding-plan-draft', () => ({ readOnboardingPlanDraft: jest.fn().mockResolvedValue(null) }));

jest.mock('@/lib/auth', () => ({
  useAuth: jest.fn(),
}));

let mockAuthMode = 'sso';
let mockProviders: string[] = [];
jest.mock('@/lib/config', () => ({
  appConfig: {
    get authMode() { return mockAuthMode; },
    get supabaseOAuthProviders() { return mockProviders; },
  },
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;

function buildAuth(overrides: Partial<ReturnType<typeof useAuth>> = {}) {
  return {
    authError: null,
    configError: null,
    hasCompletedOnboarding: true,
    isAuthenticated: false,
    isLoading: false,
    login: jest.fn(),
    signup: jest.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useAuth>;
}

beforeEach(() => { mockAuthMode = 'sso'; mockProviders = []; mockRequestedMode = undefined; mockSave = undefined; });

it('opens the registration first when a guest wants to save a planned round', async () => {
  mockRequestedMode = 'signup';
  mockSave = '1';
  const signup = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ signup }));
  await render(<LoginScreen />);
  expect(screen.getByRole('tab', { name: 'Registrieren', selected: true })).toBeTruthy();
  expect(screen.getByText('Dein neues Konto')).toBeTruthy();
  expect(screen.getByText('Deine Runde wartet')).toBeTruthy();
  expect(screen.queryByText('Neu hier?')).toBeNull();
});

describe('LoginScreen user interaction', () => {

  it('clears form feedback on exit without discarding incoming callback errors on mount', async () => {
    const clearAuthFeedback = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ clearAuthFeedback, authError: 'Link abgelaufen' }));
    const view = await render(<LoginScreen />);
    expect(screen.getByText('Link abgelaufen')).toBeTruthy();
    expect(clearAuthFeedback).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));
    await view.unmount();
    expect(clearAuthFeedback).toHaveBeenCalledTimes(1);
  });

  it('submits Basic credentials from the form and hides signup', async () => {
    mockAuthMode = 'basic';
    const login = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ login }));
    await render(<LoginScreen />);
    await fireEvent.changeText(screen.getByLabelText('Nutzername'), 'user1@hwb.de');
    await fireEvent.changeText(screen.getByLabelText('Passwort'), 'test-password');
    await fireEvent.press(screen.getByText('Anmelden'));
    expect(login).toHaveBeenCalledWith('user1@hwb.de', 'test-password');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByText('Konto erstellen')).toBeNull();
  });

  it('does not call login while a config error blocks the form', async () => {
    const login = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ configError: 'Missing OAuth config', login }));
    await render(<LoginScreen />);

    expect(screen.getByText('Missing OAuth config')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));

    expect(login).not.toHaveBeenCalled();
  });
});

it('offers signup before form entry and submits only the active tab’s password', async () => {
  const signup = jest.fn();
  const login = jest.fn();
  const resetPassword = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ signup, login, resetPassword }));
  await render(<LoginScreen />);

  expect(screen.getByRole('tab', { name: 'Anmelden', selected: true })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Konto erstellen' })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('E-Mail'), 'test@example.invalid');
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'login-password');
  await fireEvent.press(screen.getByRole('tab', { name: 'Registrieren' }));

  expect(screen.getByRole('tab', { name: 'Registrieren', selected: true })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Anmelden' })).toBeNull();
  expect(screen.queryByText('Passwort vergessen?')).toBeNull();
  expect(screen.getByLabelText('E-Mail')).toHaveDisplayValue('test@example.invalid');
  expect(screen.getByLabelText('Passwort')).toHaveDisplayValue('');
  expect(screen.getByLabelText('Passwort')).toHaveProp('autoComplete', 'new-password');
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'test-only-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));
  expect(signup).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Passwort wiederholen'), 'different');
  await fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Die Passwörter stimmen nicht überein.');
  expect(signup).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Passwort wiederholen'), 'test-only-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));
  expect(signup).toHaveBeenCalledWith('test@example.invalid', 'test-only-password');
  expect(login).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('tab', { name: 'Anmelden' }));
  expect(screen.getByLabelText('Passwort')).toHaveDisplayValue('login-password');
  expect(screen.getByLabelText('Passwort')).toHaveProp('autoComplete', 'current-password');
  await fireEvent.press(screen.getByText('Passwort vergessen?'));
  expect(resetPassword).toHaveBeenCalledWith('test@example.invalid');
  await fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));
  expect(login).toHaveBeenCalledWith('test@example.invalid', 'login-password');
});

it('keeps auth feedback with the form that submitted and blocks tab switches while busy', async () => {
  const invalidCredentials = 'Nutzername oder Passwort ist falsch.';
  mockUseAuth.mockReturnValue(buildAuth({ authError: invalidCredentials }));
  const view = await render(<LoginScreen />);
  expect(screen.getByRole('alert')).toHaveTextContent(invalidCredentials);

  await fireEvent.press(screen.getByRole('tab', { name: 'Registrieren' }));
  expect(screen.queryByRole('alert')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'signup-password');
  await fireEvent.changeText(screen.getByLabelText('Passwort wiederholen'), 'signup-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));

  mockUseAuth.mockReturnValue(buildAuth({ isLoading: true }));
  await view.rerender(<LoginScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Anmelden', disabled: true }));
  expect(screen.getByRole('tab', { name: 'Registrieren', selected: true })).toBeTruthy();

  mockUseAuth.mockReturnValue(buildAuth({ authError: 'Registrierung fehlgeschlagen' }));
  await view.rerender(<LoginScreen />);
  expect(screen.getByRole('alert')).toHaveTextContent('Registrierung fehlgeschlagen');
  await fireEvent.press(screen.getByRole('tab', { name: 'Anmelden' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
  ['ios', /auf diesem Handy\. Danach geht es automatisch in der App weiter/],
  ['android', /auf diesem Handy\. Danach geht es automatisch in der App weiter/],
  ['web', /auf diesem Gerät im selben Browser/],
] as const)('explains where to open the confirmation link on %s', async (os, hint) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  try {
    mockUseAuth.mockReturnValue(buildAuth({
      pendingConfirmation: { email: 'test@example.invalid', resendAt: 0 },
    }));
    await render(<LoginScreen />);
    expect(screen.getByText(hint)).toBeTruthy();
  } finally {
    platform.restore();
  }
});

it('allows resending only after the confirmation countdown and resets it after success', async () => {
  // React Native's StatusBar keeps its last setImmediate handle across tests. A fake one
  // would reach the real clearImmediate later and hang Jest on Node 22 (CI).
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
  try {
    const resendConfirmation = jest.fn();
    const clearAuthFeedback = jest.fn();
    const showConfirmation = () => mockUseAuth.mockReturnValue(buildAuth({
      pendingConfirmation: { email: 'test@example.invalid', resendAt: Date.now() + 90_000 },
      resendConfirmation, clearAuthFeedback,
    }));
    showConfirmation();
    const view = await render(<LoginScreen />);
    expect(screen.getByText(/Spam-Ordner/)).toBeTruthy();
    expect(screen.queryByLabelText('Passwort')).toBeNull();
    await act(() => jest.advanceTimersByTime(89_000));
    await fireEvent.press(screen.getByText('Erneut anfordern in 1 s'));
    expect(resendConfirmation).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(1000));
    await fireEvent.press(screen.getByText('E-Mail erneut anfordern'));
    expect(resendConfirmation).toHaveBeenCalledTimes(1);
    showConfirmation();
    await view.rerender(<LoginScreen />);
    expect(screen.getByText('Erneut anfordern in 90 s')).toBeTruthy();
    await fireEvent.press(screen.getByText('Zur Anmeldung'));
    expect(clearAuthFeedback).toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it('allows an authenticated recovery session to submit a new password', async () => {
  const updatePassword = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ isAuthenticated: true, passwordRecovery: true, updatePassword }));
  await render(<LoginScreen />);
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByLabelText('E-Mail')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'new-test-only-password');
  await fireEvent.press(screen.getByText('Neues Passwort speichern'));
  expect(updatePassword).toHaveBeenCalledWith('new-test-only-password');
});

it('clears the credential warning on correction and leaves connection errors unmarked', async () => {
  mockUseAuth.mockReturnValue(buildAuth({ authError: 'Nutzername oder Passwort ist falsch.' }));
  const view = await render(<LoginScreen />);
  expect(screen.getByLabelText('Passwort')).toHaveStyle({ borderColor: '#b42318' });
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'changed');
  expect(screen.queryByRole('alert')).toBeNull();
  mockUseAuth.mockReturnValue(buildAuth({ authError: 'Verbindung fehlgeschlagen' }));
  await view.rerender(<LoginScreen />);
  expect(screen.getByRole('alert')).toHaveTextContent('Verbindung fehlgeschlagen');
  expect(screen.getByLabelText('Passwort')).not.toHaveStyle({ borderColor: '#b42318' });
});

it('shows configured social providers above the email form and starts the provider login', async () => {
  mockProviders = ['google', 'apple'];
  const loginWithProvider = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ loginWithProvider }));
  await render(<LoginScreen />);
  expect(screen.getByText('Apple-Systembutton SIGN_IN WHITE_OUTLINE')).toBeTruthy();
  expect(screen.queryByText('Mit Apple anmelden')).toBeNull();
  await fireEvent.press(screen.getByText('Mit Google anmelden'));
  expect(loginWithProvider).toHaveBeenCalledWith('google');
  await fireEvent.press(screen.getByRole('tab', { name: 'Registrieren' }));
  await fireEvent.press(screen.getByText('Apple-Systembutton SIGN_UP WHITE_OUTLINE'));
  expect(loginWithProvider).toHaveBeenLastCalledWith('apple');
  await fireEvent.press(screen.getByRole('tab', { name: 'Anmelden' }));
  expect(screen.getByText('Mit Google anmelden')).toBeTruthy();
});

it('hides the social section when no provider is configured and in Basic mode', async () => {
  mockUseAuth.mockReturnValue(buildAuth());
  const view = await render(<LoginScreen />);
  expect(screen.queryByText('oder')).toBeNull();
  mockProviders = ['google'];
  mockAuthMode = 'basic';
  await view.rerender(<LoginScreen />);
  expect(screen.queryByText('Mit Google anmelden')).toBeNull();
});

it('offers another attempt while the account cannot be loaded after signing in', async () => {
  const login = jest.fn();
  const retryStart = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ isAuthenticated: true, isLoading: true, login, retryStart,
    // A confirmation link signs in while its waiting screen is still open.
    pendingConfirmation: { email: 'a@example.org', resendAt: 0 } }));
  await render(<LoginScreen />);
  expect(screen.getByRole('alert')).toHaveTextContent(/Du bleibst angemeldet/);
  await fireEvent.press(screen.getByRole('button', { name: 'Erneut versuchen' }));
  expect(retryStart).toHaveBeenCalledTimes(1);
  expect(login).not.toHaveBeenCalled();
});

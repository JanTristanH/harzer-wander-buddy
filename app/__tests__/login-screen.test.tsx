import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';

import LoginScreen from '@/app/login';
import { useAuth } from '@/lib/auth';

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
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

it('opens the registration first when a guest wants to save a planned round', () => {
  mockRequestedMode = 'signup';
  mockSave = '1';
  const signup = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ signup }));
  render(<LoginScreen />);
  expect(screen.getByRole('tab', { name: 'Registrieren', selected: true })).toBeTruthy();
  expect(screen.getByText('Dein neues Konto')).toBeTruthy();
  expect(screen.getByText('Deine Runde wartet')).toBeTruthy();
  expect(screen.queryByText('Neu hier?')).toBeNull();
});

describe('LoginScreen user interaction', () => {

  it('clears form feedback on exit without discarding incoming callback errors on mount', () => {
    const clearAuthFeedback = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ clearAuthFeedback, authError: 'Link abgelaufen' }));
    const view = render(<LoginScreen />);
    expect(screen.getByText('Link abgelaufen')).toBeTruthy();
    expect(clearAuthFeedback).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));
    view.unmount();
    expect(clearAuthFeedback).toHaveBeenCalledTimes(1);
  });

  it('submits Basic credentials from the form and hides signup', () => {
    mockAuthMode = 'basic';
    const login = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ login }));
    render(<LoginScreen />);
    fireEvent.changeText(screen.getByLabelText('Nutzername'), 'user1@hwb.de');
    fireEvent.changeText(screen.getByLabelText('Passwort'), 'test-password');
    fireEvent.press(screen.getByText('Anmelden'));
    expect(login).toHaveBeenCalledWith('user1@hwb.de', 'test-password');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByText('Konto erstellen')).toBeNull();
  });

  it('does not call login while a config error blocks the form', () => {
    const login = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ configError: 'Missing OAuth config', login }));
    render(<LoginScreen />);

    expect(screen.getByText('Missing OAuth config')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));

    expect(login).not.toHaveBeenCalled();
  });
});

it('offers signup before form entry and submits only the active tab’s password', () => {
  const signup = jest.fn();
  const login = jest.fn();
  const resetPassword = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ signup, login, resetPassword }));
  render(<LoginScreen />);

  expect(screen.getByRole('tab', { name: 'Anmelden', selected: true })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Konto erstellen' })).toBeNull();
  fireEvent.changeText(screen.getByLabelText('E-Mail'), 'test@example.invalid');
  fireEvent.changeText(screen.getByLabelText('Passwort'), 'login-password');
  fireEvent.press(screen.getByRole('tab', { name: 'Registrieren' }));

  expect(screen.getByRole('tab', { name: 'Registrieren', selected: true })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Anmelden' })).toBeNull();
  expect(screen.queryByText('Passwort vergessen?')).toBeNull();
  expect(screen.getByLabelText('E-Mail')).toHaveDisplayValue('test@example.invalid');
  expect(screen.getByLabelText('Passwort')).toHaveDisplayValue('');
  expect(screen.getByLabelText('Passwort')).toHaveProp('autoComplete', 'new-password');
  fireEvent.changeText(screen.getByLabelText('Passwort'), 'test-only-password');
  fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));
  expect(signup).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText('Passwort wiederholen'), 'different');
  fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Die Passwörter stimmen nicht überein.');
  expect(signup).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText('Passwort wiederholen'), 'test-only-password');
  fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));
  expect(signup).toHaveBeenCalledWith('test@example.invalid', 'test-only-password');
  expect(login).not.toHaveBeenCalled();

  fireEvent.press(screen.getByRole('tab', { name: 'Anmelden' }));
  expect(screen.getByLabelText('Passwort')).toHaveDisplayValue('login-password');
  expect(screen.getByLabelText('Passwort')).toHaveProp('autoComplete', 'current-password');
  fireEvent.press(screen.getByText('Passwort vergessen?'));
  expect(resetPassword).toHaveBeenCalledWith('test@example.invalid');
  fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));
  expect(login).toHaveBeenCalledWith('test@example.invalid', 'login-password');
});

it('keeps auth feedback with the form that submitted and blocks tab switches while busy', () => {
  const invalidCredentials = 'Nutzername oder Passwort ist falsch.';
  mockUseAuth.mockReturnValue(buildAuth({ authError: invalidCredentials }));
  const view = render(<LoginScreen />);
  expect(screen.getByRole('alert')).toHaveTextContent(invalidCredentials);

  fireEvent.press(screen.getByRole('tab', { name: 'Registrieren' }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.changeText(screen.getByLabelText('Passwort'), 'signup-password');
  fireEvent.changeText(screen.getByLabelText('Passwort wiederholen'), 'signup-password');
  fireEvent.press(screen.getByRole('button', { name: 'Konto erstellen' }));

  mockUseAuth.mockReturnValue(buildAuth({ isLoading: true }));
  view.rerender(<LoginScreen />);
  fireEvent.press(screen.getByRole('tab', { name: 'Anmelden', disabled: true }));
  expect(screen.getByRole('tab', { name: 'Registrieren', selected: true })).toBeTruthy();

  mockUseAuth.mockReturnValue(buildAuth({ authError: 'Registrierung fehlgeschlagen' }));
  view.rerender(<LoginScreen />);
  expect(screen.getByRole('alert')).toHaveTextContent('Registrierung fehlgeschlagen');
  fireEvent.press(screen.getByRole('tab', { name: 'Anmelden' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
  ['ios', /auf diesem Handy\. Danach geht es automatisch in der App weiter/],
  ['android', /auf diesem Handy\. Danach geht es automatisch in der App weiter/],
  ['web', /auf diesem Gerät im selben Browser/],
] as const)('explains where to open the confirmation link on %s', (os, hint) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  try {
    mockUseAuth.mockReturnValue(buildAuth({
      pendingConfirmation: { email: 'test@example.invalid', resendAt: 0 },
    }));
    render(<LoginScreen />);
    expect(screen.getByText(hint)).toBeTruthy();
  } finally {
    platform.restore();
  }
});

it('allows resending only after the confirmation countdown and resets it after success', () => {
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
    const view = render(<LoginScreen />);
    expect(screen.getByText(/Spam-Ordner/)).toBeTruthy();
    expect(screen.queryByLabelText('Passwort')).toBeNull();
    act(() => jest.advanceTimersByTime(89_000));
    fireEvent.press(screen.getByText('Erneut anfordern in 1 s'));
    expect(resendConfirmation).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1000));
    fireEvent.press(screen.getByText('E-Mail erneut anfordern'));
    expect(resendConfirmation).toHaveBeenCalledTimes(1);
    showConfirmation();
    view.rerender(<LoginScreen />);
    expect(screen.getByText('Erneut anfordern in 90 s')).toBeTruthy();
    fireEvent.press(screen.getByText('Zur Anmeldung'));
    expect(clearAuthFeedback).toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it('allows an authenticated recovery session to submit a new password', () => {
  const updatePassword = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ isAuthenticated: true, passwordRecovery: true, updatePassword }));
  render(<LoginScreen />);
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByLabelText('E-Mail')).toBeNull();
  fireEvent.changeText(screen.getByLabelText('Passwort'), 'new-test-only-password');
  fireEvent.press(screen.getByText('Neues Passwort speichern'));
  expect(updatePassword).toHaveBeenCalledWith('new-test-only-password');
});

it('clears the credential warning on correction and leaves connection errors unmarked', () => {
  mockUseAuth.mockReturnValue(buildAuth({ authError: 'Nutzername oder Passwort ist falsch.' }));
  const view = render(<LoginScreen />);
  expect(screen.getByLabelText('Passwort')).toHaveStyle({ borderColor: '#b42318' });
  fireEvent.changeText(screen.getByLabelText('Passwort'), 'changed');
  expect(screen.queryByRole('alert')).toBeNull();
  mockUseAuth.mockReturnValue(buildAuth({ authError: 'Verbindung fehlgeschlagen' }));
  view.rerender(<LoginScreen />);
  expect(screen.getByRole('alert')).toHaveTextContent('Verbindung fehlgeschlagen');
  expect(screen.getByLabelText('Passwort')).not.toHaveStyle({ borderColor: '#b42318' });
});

it('shows configured social providers below the email form and starts the provider login', () => {
  mockProviders = ['google', 'apple'];
  const loginWithProvider = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ loginWithProvider }));
  render(<LoginScreen />);
  expect(screen.getByText('Mit Social Account anmelden')).toBeTruthy();
  expect(screen.getByText('Apple-Systembutton SIGN_IN WHITE_OUTLINE')).toBeTruthy();
  expect(screen.queryByText('Mit Apple anmelden')).toBeNull();
  fireEvent.press(screen.getByText('Mit Google anmelden'));
  expect(loginWithProvider).toHaveBeenCalledWith('google');
  fireEvent.press(screen.getByRole('tab', { name: 'Registrieren' }));
  fireEvent.press(screen.getByText('Apple-Systembutton SIGN_UP WHITE_OUTLINE'));
  expect(loginWithProvider).toHaveBeenLastCalledWith('apple');
  fireEvent.press(screen.getByRole('tab', { name: 'Anmelden' }));
  expect(screen.getByText('Mit Google anmelden')).toBeTruthy();
});

it('hides the social section when no provider is configured and in Basic mode', () => {
  mockUseAuth.mockReturnValue(buildAuth());
  const view = render(<LoginScreen />);
  expect(screen.queryByText('Mit Social Account anmelden')).toBeNull();
  mockProviders = ['google'];
  mockAuthMode = 'basic';
  view.rerender(<LoginScreen />);
  expect(screen.queryByText('Mit Google anmelden')).toBeNull();
});

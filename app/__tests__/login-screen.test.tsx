import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import LoginScreen from '@/app/login';
import { useAuth } from '@/lib/auth';

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  Redirect: () => null,
  useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/lib/onboarding-plan-draft', () => ({ readOnboardingPlanDraft: jest.fn().mockResolvedValue(null) }));

jest.mock('@/lib/auth', () => ({
  useAuth: jest.fn(),
}));

let mockAuthMode = 'sso';
let mockProviders = '';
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

beforeEach(() => { mockAuthMode = 'sso'; mockProviders = ''; });

describe('LoginScreen user interaction', () => {

  it('submits Basic credentials from the form and hides signup', () => {
    mockAuthMode = 'basic';
    const login = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ login }));
    render(<LoginScreen />);
    fireEvent.changeText(screen.getByLabelText('Nutzername'), 'user1@hwb.de');
    fireEvent.changeText(screen.getByLabelText('Passwort'), 'test-password');
    fireEvent.press(screen.getByText('Anmelden'));
    expect(login).toHaveBeenCalledWith('user1@hwb.de', 'test-password');
    expect(screen.queryByText('Konto erstellen')).toBeNull();
  });

  it('does not call login while a config error blocks the form', () => {
    const login = jest.fn();
    mockUseAuth.mockReturnValue(buildAuth({ configError: 'Missing OAuth config', login }));
    render(<LoginScreen />);

    expect(screen.getByText('Missing OAuth config')).toBeTruthy();
    fireEvent.press(screen.getByText('Anmelden'));

    expect(login).not.toHaveBeenCalled();
  });
});

it('submits Supabase signup and password reset using the entered email', () => {
  const signup = jest.fn(), resetPassword = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ signup, resetPassword }));
  render(<LoginScreen />);
  fireEvent.changeText(screen.getByLabelText('E-Mail'), 'test@example.invalid');
  fireEvent.changeText(screen.getByLabelText('Passwort'), 'test-only-password');
  fireEvent.press(screen.getByText('Konto erstellen'));
  expect(signup).toHaveBeenCalledWith('test@example.invalid', 'test-only-password');
  fireEvent.press(screen.getByText('Passwort vergessen?'));
  expect(resetPassword).toHaveBeenCalledWith('test@example.invalid');
});
it('allows an authenticated recovery session to submit a new password', () => {
  const updatePassword = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ isAuthenticated: true, passwordRecovery: true, updatePassword }));
  render(<LoginScreen />);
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

it('shows configured social providers above the email form and starts the provider login', () => {
  mockProviders = 'google, apple';
  const loginWithProvider = jest.fn();
  mockUseAuth.mockReturnValue(buildAuth({ loginWithProvider }));
  render(<LoginScreen />);
  expect(screen.getByText('Mit Social Account anmelden')).toBeTruthy();
  expect(screen.getByText('Mit Apple anmelden')).toBeTruthy();
  fireEvent.press(screen.getByText('Mit Google anmelden'));
  expect(loginWithProvider).toHaveBeenCalledWith('google');
});

it('hides the social section when no provider is configured and in Basic mode', () => {
  mockUseAuth.mockReturnValue(buildAuth());
  const view = render(<LoginScreen />);
  expect(screen.queryByText('Mit Social Account anmelden')).toBeNull();
  mockProviders = 'google';
  mockAuthMode = 'basic';
  view.rerender(<LoginScreen />);
  expect(screen.queryByText('Mit Google anmelden')).toBeNull();
});

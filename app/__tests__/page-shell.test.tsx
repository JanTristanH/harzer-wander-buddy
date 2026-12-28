import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { PageShell } from '@/components/page-shell';

jest.mock('expo-router', () => ({ useRouter: jest.fn() }));
const router = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() };
beforeEach(() => {
  jest.clearAllMocks();
  (useRouter as jest.Mock).mockReturnValue(router);
});

test('back button returns to the previous screen when history exists', async () => {
  router.canGoBack.mockReturnValue(true);
  const view = await render(<PageShell title="Titel"><Text>Inhalt</Text></PageShell>);
  await fireEvent.press(view.getByLabelText('Zurück'));
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

test('back button falls back to a stable route after a direct page load', async () => {
  router.canGoBack.mockReturnValue(false);
  const view = await render(<PageShell fallbackHref="/account-privacy" title="Titel"><Text>Inhalt</Text></PageShell>);
  await fireEvent.press(view.getByLabelText('Zurück'));
  expect(router.replace).toHaveBeenCalledWith('/account-privacy');
  expect(router.back).not.toHaveBeenCalled();
});

test('a custom back handler replaces the default navigation', async () => {
  const onBack = jest.fn();
  const view = await render(<PageShell onBack={onBack} title="Titel"><Text>Inhalt</Text></PageShell>);
  await fireEvent.press(view.getByLabelText('Zurück'));
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(router.back).not.toHaveBeenCalled();
});

test('sign-in screen shows back only on pushed pages and always offers the sign-in action', async () => {
  const onSignIn = jest.fn();
  const tab = await render(<SignInRequiredScreen body="Text" onSignIn={onSignIn} title="Profil" />);
  expect(tab.queryByLabelText('Zurück')).toBeNull();
  await fireEvent.press(tab.getByLabelText('Anmelden'));
  expect(onSignIn).toHaveBeenCalledTimes(1);
  await tab.unmount();
  const pushed = await render(<SignInRequiredScreen body="Text" onSignIn={onSignIn} showBack title="Themenhefte" />);
  expect(pushed.getByLabelText('Zurück')).toBeTruthy();
});

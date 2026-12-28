import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Application from 'expo-application';
import { Linking, Platform } from 'react-native';
import { useQuery } from '@tanstack/react-query';

import { AppUpdatePromptHost } from '@/components/app-update-prompt-host';
import { selectUpdatePrompt, updatePromptRevision, type AppUpdatePrompt } from '@/lib/app-update-prompt';
import { useConnectivity } from '@/lib/connectivity';
import { isValidVersionRange, matchesVersionRange } from '@/lib/version-range';

jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn() }));
jest.mock('@/lib/api', () => ({ fetchAppUpdatePrompts: jest.fn() }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: jest.fn() }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://api.example.test' } }));
jest.mock('expo-application', () => ({ __esModule: true, nativeApplicationVersion: '1.9.0' }));

const query = jest.mocked(useQuery);
const connectivity = jest.mocked(useConnectivity);
const originalPlatform = Platform.OS;
const storeUrl = 'https://play.google.com/store/apps/details?id=de.nordpfadsolutions.harzerwanderbuddy';
const optional: AppUpdatePrompt = {
  ID: 'optional',
  title: 'Neue Karten',
  message: 'Version 1.10 bringt Offline-Karten.',
  imageUrl: 'https://example.org/update.png',
  actionUrl: storeUrl,
  actionLabel: null,
  platform: 'all',
  versionRange: '<1.10.0',
  mode: 'optional',
  modifiedAt: '2026-12-10T10:00:00Z',
};
const required: AppUpdatePrompt = {
  ...optional,
  ID: 'required',
  title: 'Update nötig',
  actionLabel: 'Zu Google Play',
  platform: 'android',
  versionRange: '1.8 || 1.9.0',
  mode: 'required',
  modifiedAt: '2026-12-01T10:00:00Z',
};

function setPrompts(data: AppUpdatePrompt[], { success = true, fetched = true } = {}) {
  query.mockReturnValue({ data, isSuccess: success, isFetchedAfterMount: fetched } as ReturnType<typeof useQuery>);
}

function setInstalledVersion(value: string | null) {
  Object.defineProperty(Application, 'nativeApplicationVersion', { value, configurable: true });
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Platform.OS = 'android';
  setInstalledVersion('1.9.0');
  connectivity.mockReturnValue({ isOnline: true, isOffline: false, isReady: true });
  setPrompts([optional, required]);
});

afterEach(() => {
  Platform.OS = originalPlatform;
  jest.restoreAllMocks();
});

test('version ranges match single versions, series, comparisons, hyphen ranges and alternatives', () => {
  expect(matchesVersionRange('', '0.0.1')).toBe(true);
  expect(matchesVersionRange('1.8.0', '1.8.0')).toBe(true);
  expect(matchesVersionRange('1.8', '1.8.4')).toBe(true);
  expect(matchesVersionRange('1.8.x', '1.9.0')).toBe(false);
  expect(matchesVersionRange('<1.10.0', '1.9.9')).toBe(true);
  expect(matchesVersionRange('<1.10.0', '1.10.0')).toBe(false);
  expect(matchesVersionRange('>= 1.2 < 1.5', '1.4.9')).toBe(true);
  expect(matchesVersionRange('1.2.0 - 1.4.5', '1.4.6')).toBe(false);
  expect(matchesVersionRange('1.0.0 || 2.x', '2.1.0')).toBe(true);
  expect(matchesVersionRange('<2.0.0', null)).toBe(false);
  for (const invalid of ['abc', '1.x.3', '<', '1.2.3.4', '1.0 -']) expect(isValidVersionRange(invalid)).toBe(false);
});

test('required prompts win; dismissed optional prompts stay hidden until edited', () => {
  expect(selectUpdatePrompt([optional, required], 'android', '1.9.0', new Set())?.ID).toBe('required');
  expect(selectUpdatePrompt([optional, required], 'ios', '1.9.0', new Set())?.ID).toBe('optional');
  expect(selectUpdatePrompt([optional, required], 'android', '1.10.0', new Set())).toBeNull();
  expect(selectUpdatePrompt([optional, required], 'web', '1.9.0', new Set())).toBeNull();
  expect(selectUpdatePrompt([optional], 'ios', null, new Set())).toBeNull();
  expect(selectUpdatePrompt([{ ...optional, versionRange: null }], 'ios', null, new Set())?.ID).toBe('optional');
  const dismissed = new Set([updatePromptRevision(optional)]);
  expect(selectUpdatePrompt([optional], 'ios', '1.9.0', dismissed)).toBeNull();
  expect(selectUpdatePrompt([{ ...optional, modifiedAt: '2026-12-11T00:00:00Z' }], 'ios', '1.9.0', dismissed)?.ID).toBe('optional');
});

test('a required update blocks the app and only offers the configured link', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await render(<AppUpdatePromptHost />);
  expect(await screen.findByText('Update nötig')).toBeTruthy();
  expect(screen.getByText('Update erforderlich')).toBeTruthy();
  expect(screen.queryByText('Später')).toBeNull();
  await fireEvent.press(screen.getByText('Zu Google Play'));
  expect(open).toHaveBeenCalledWith(storeUrl);
});

test('an optional update can be postponed and is remembered per revision', async () => {
  setPrompts([optional]);
  const first = await render(<AppUpdatePromptHost />);
  expect(await screen.findByText('Neue Karten')).toBeTruthy();
  expect(screen.getByText('Jetzt aktualisieren')).toBeTruthy();
  await fireEvent.press(screen.getByText('Später'));
  expect(screen.queryByText('Neue Karten')).toBeNull();
  expect(AsyncStorage.setItem).toHaveBeenCalledWith(
    'hwb-dismissed-update-prompts',
    JSON.stringify([updatePromptRevision(optional)])
  );
  await first.unmount();
  const second = await render(<AppUpdatePromptHost />);
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('Neue Karten')).toBeNull();
  setPrompts([{ ...optional, modifiedAt: '2026-12-12T00:00:00Z' }]);
  await second.rerender(<AppUpdatePromptHost />);
  expect(await screen.findByText('Neue Karten')).toBeTruthy();
});

test('offline starts, stale data, web and failed checks never block the app', async () => {
  connectivity.mockReturnValue({ isOnline: false, isOffline: true, isReady: true });
  const view = await render(<AppUpdatePromptHost />);
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
  expect(screen.queryByText('Update nötig')).toBeNull();
  connectivity.mockReturnValue({ isOnline: true, isOffline: false, isReady: true });
  for (const state of [{ fetched: false }, { success: false }]) {
    setPrompts([required], state);
    await view.rerender(<AppUpdatePromptHost />);
    expect(screen.queryByText('Update nötig')).toBeNull();
  }
  await view.unmount();
  Platform.OS = 'web';
  setPrompts([required]);
  await render(<AppUpdatePromptHost />);
  expect(screen.queryByText('Update nötig')).toBeNull();
});

it('compares partial update bounds as complete release lines', () => {
  expect(matchesVersionRange('<=2.10.x', '2.10.3')).toBe(true);
  expect(matchesVersionRange('>2.10.x', '2.10.3')).toBe(false);
  expect(matchesVersionRange('>2.10', '2.11.0')).toBe(true);
  expect(matchesVersionRange('<=2', '2.11.0')).toBe(true);
  expect(matchesVersionRange('<=2.10.0', '2.10.3')).toBe(false);
});

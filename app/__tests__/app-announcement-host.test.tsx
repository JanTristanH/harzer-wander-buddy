import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Application from 'expo-application';
import { Linking, Platform } from 'react-native';
import { useQuery } from '@tanstack/react-query';

import { AppAnnouncementHost } from '@/components/app-announcement-host';
import { fetchAppAnnouncement } from '@/lib/api';
import { androidStoreUrl, type AppAnnouncement } from '@/lib/app-announcement';
import { useConnectivity } from '@/lib/connectivity';

jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn() }));
jest.mock('@/lib/api', () => ({ fetchAppAnnouncement: jest.fn() }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: jest.fn() }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://api.example.test' } }));
jest.mock('expo-application', () => ({
  __esModule: true,
  nativeApplicationVersion: '1.9.9',
}));

const query = jest.mocked(useQuery);
const connectivity = jest.mocked(useConnectivity);
const originalPlatform = Platform.OS;
const bulletin: AppAnnouncement = {
  title: 'Neue Version',
  message: 'Bitte aktualisieren.',
  mode: 'required',
  revision: 'new',
  targetVersion: '1.10.0',
  platform: 'android',
  storeUrl: androidStoreUrl,
};

function setResult(data: AppAnnouncement, { success = true, fetched = true } = {}) {
  query.mockReturnValue({ data, isSuccess: success, isFetchedAfterMount: fetched } as ReturnType<typeof useQuery>);
}

function setInstalledVersion(value: string | null) {
  Object.defineProperty(Application, 'nativeApplicationVersion', { value, configurable: true });
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Platform.OS = 'android';
  setInstalledVersion('1.9.9');
  connectivity.mockReturnValue({ isOnline: true, isOffline: false, isReady: true });
  setResult(bulletin);
});

afterEach(() => {
  Platform.OS = originalPlatform;
  jest.restoreAllMocks();
});

test('only older matching native versions see the required store action', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const { rerender } = render(<AppAnnouncementHost />);
  expect(screen.getByText('Installiere mindestens Version 1.10.0, um die App weiter zu nutzen.')).toBeTruthy();
  expect(screen.queryByText('Später')).toBeNull();
  fireEvent.press(screen.getByText('Zu Google Play'));
  expect(open).toHaveBeenCalledWith(androidStoreUrl);

  for (const version of ['1.10.0', '1.10.1', null]) {
    setInstalledVersion(version);
    rerender(<AppAnnouncementHost />);
    expect(screen.queryByText('Neue Version')).toBeNull();
  }
  setInstalledVersion('1.9.9');
  for (const platform of ['web', 'ios'] as const) {
    Platform.OS = platform;
    rerender(<AppAnnouncementHost />);
    expect(screen.queryByText('Neue Version')).toBeNull();
  }
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
});

test('offline start, cached data and failed checks leave the app available', async () => {
  connectivity.mockReturnValue({ isOnline: false, isOffline: true, isReady: true });
  const { rerender } = render(<AppAnnouncementHost />);
  expect(screen.queryByText('Neue Version')).toBeNull();
  connectivity.mockReturnValue({ isOnline: true, isOffline: false, isReady: true });
  for (const state of [{ fetched: false }, { success: false }]) {
    setResult(bulletin, state);
    rerender(<AppAnnouncementHost />);
    expect(screen.queryByText('Neue Version')).toBeNull();
  }
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
});

test('reconnect refreshes a cached announcement even if the online event arrives before render', async () => {
  const { QueryClient, QueryClientProvider, onlineManager, useQuery: realUseQuery } =
    jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  query.mockImplementation(realUseQuery);
  const fetchAnnouncement = jest.mocked(fetchAppAnnouncement);
  fetchAnnouncement.mockResolvedValue(bulletin);
  const tree = () => <QueryClientProvider client={client}><AppAnnouncementHost /></QueryClientProvider>;
  const view = render(tree());

  try {
    expect(await screen.findByText('Neue Version')).toBeTruthy();
    act(() => onlineManager.setOnline(false));
    connectivity.mockReturnValue({ isOnline: false, isOffline: true, isReady: true });
    view.rerender(tree());
    expect(screen.queryByText('Neue Version')).toBeNull();

    fetchAnnouncement.mockResolvedValue(null);
    await act(async () => onlineManager.setOnline(true));
    connectivity.mockReturnValue({ isOnline: true, isOffline: false, isReady: true });
    view.rerender(tree());
    await waitFor(() => expect(fetchAnnouncement).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Neue Version')).toBeNull());
  } finally {
    view.unmount();
    client.clear();
    onlineManager.setOnline(true);
  }
});

test('web guests can dismiss an info message until a new revision is published', async () => {
  Platform.OS = 'web';
  const info = { ...bulletin, mode: 'info' as const, platform: null, targetVersion: null, storeUrl: null };
  setResult(info);
  const first = render(<AppAnnouncementHost />);
  fireEvent.press(await screen.findByText('Schließen'));
  expect(screen.queryByText('Neue Version')).toBeNull();
  first.unmount();
  const second = render(<AppAnnouncementHost />);
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('Neue Version')).toBeNull();
  setResult({ ...info, revision: 'next', title: 'Wartung' });
  second.rerender(<AppAnnouncementHost />);
  expect(await screen.findByText('Wartung')).toBeTruthy();
});

test('recommended updates can be postponed', async () => {
  setResult({ ...bulletin, mode: 'recommended' });
  render(<AppAnnouncementHost />);
  fireEvent.press(await screen.findByText('Später'));
  expect(screen.queryByText('Neue Version')).toBeNull();
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('hwb-dismissed-app-announcement', bulletin.revision);
});

test('a joint update opens the store for the installed platform', async () => {
  const appleStoreUrl = 'https://apps.apple.com/de/app/harzer-wander-buddy/id123456';
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  setResult({ ...bulletin, platform: 'both', storeUrl: appleStoreUrl });
  const { rerender } = render(<AppAnnouncementHost />);
  fireEvent.press(screen.getByText('Zu Google Play'));
  expect(open).toHaveBeenLastCalledWith(androidStoreUrl);
  Platform.OS = 'ios';
  rerender(<AppAnnouncementHost />);
  fireEvent.press(screen.getByText('Zum App Store'));
  expect(open).toHaveBeenLastCalledWith(appleStoreUrl);
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
});

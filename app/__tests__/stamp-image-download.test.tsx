import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import { act, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { autoSaveImages } from '@/lib/offline-stamp-images';
import { IMAGE_DOWNLOAD_DELAY_MS, StampImageDownloadBridge } from '@/lib/stamp-image-download';

jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: {}, useNetInfo: jest.fn() }));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false }), useIdTokenClaims: () => ({ sub: 'alice' }),
}));
jest.mock('@/lib/queries', () => ({ queryKeys: { stampsOverviewByFilter: (...parts: unknown[]) => ['stamps', ...parts] } }));
jest.mock('@/lib/offline-stamp-images', () => ({
  ...jest.requireActual('@/lib/offline-stamp-images'), autoSaveImages: jest.fn(async () => undefined),
}));
jest.mock('@/lib/stamp-image-storage', () => ({}));

const root = 'https://www.harzer-wander-buddy.de/assets/images/stampboxes/';
const stamps = [
  { number: '1', heroImageUrl: root + 'one.jpg' }, { number: '2', heroImageUrl: root + 'two.jpg' },
  { number: 'S1', stampType: 'special', heroImageUrl: root + 'special.jpg' },
];
const wifi = { type: 'wifi', isConnected: true, isInternetReachable: true, details: { isConnectionExpensive: false } };
const cellular = { ...wifi, type: 'cellular', details: { isConnectionExpensive: true } };
const setNetwork = (state: object) => jest.mocked(useNetInfo).mockReturnValue(state as ReturnType<typeof NetInfo.useNetInfo>);
const mockSave = jest.mocked(autoSaveImages);
let client: QueryClient;
let setAppState: (status: AppStateStatus) => void;
const app = () => <QueryClientProvider client={client}><StampImageDownloadBridge /></QueryClientProvider>;
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  mockSave.mockClear();
  client = new QueryClient();
  setNetwork(wifi);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    setAppState = listener as typeof setAppState;
    return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => { client.clear(); jest.restoreAllMocks(); jest.useRealTimers(); });

test('waits for the catalog and the delay, then requests regular stamps only', async () => {
  await render(app());
  await wait(IMAGE_DOWNLOAD_DELAY_MS * 2);
  expect(mockSave).not.toHaveBeenCalled();
  await act(async () => { client.setQueryData(['stamps', 'alice', 'validToday'], { stamps }); });
  await wait(IMAGE_DOWNLOAD_DELAY_MS - 100);
  expect(mockSave).not.toHaveBeenCalled();
  await wait(200);
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockSave.mock.calls[0][0]).toEqual([root + 'w256/one.jpg.webp', root + 'w256/two.jpg.webp']);
  await act(async () => { client.setQueryData(['stamps', 'alice', 'validToday'], { stamps: stamps.map(stamp => ({ ...stamp, hasVisited: true })) }); });
  await wait(IMAGE_DOWNLOAD_DELAY_MS * 2);
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockSave.mock.calls[0][1].signal.aborted).toBe(false);
});

test('stops on mobile data and in the background and starts again afterwards', async () => {
  client.setQueryData(['stamps', 'alice', 'validToday'], { stamps });
  setNetwork(cellular);
  const view = await render(app());
  await wait(IMAGE_DOWNLOAD_DELAY_MS * 2);
  expect(mockSave).not.toHaveBeenCalled();
  setNetwork(wifi);
  await view.rerender(app());
  await wait(IMAGE_DOWNLOAD_DELAY_MS + 100);
  expect(mockSave).toHaveBeenCalledTimes(1);
  setNetwork(cellular);
  await view.rerender(app());
  expect(mockSave.mock.calls[0][1].signal.aborted).toBe(true);
  setNetwork(wifi);
  await view.rerender(app());
  await act(async () => { setAppState('background'); });
  await wait(IMAGE_DOWNLOAD_DELAY_MS * 2);
  expect(mockSave).toHaveBeenCalledTimes(1);
  await act(async () => { setAppState('active'); });
  await wait(IMAGE_DOWNLOAD_DELAY_MS + 100);
  expect(mockSave).toHaveBeenCalledTimes(2);
});

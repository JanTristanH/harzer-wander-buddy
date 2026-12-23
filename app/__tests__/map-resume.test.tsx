import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

type MapResume = typeof import('@/lib/map-resume');

const HOUR = 60 * 60 * 1000;
const BROCKEN = { latitude: 51.79912345, longitude: 10.61561234, latitudeDelta: 0.05, longitudeDelta: 0.04 };
const RESTORED = { ...BROCKEN, latitude: 51.7991, longitude: 10.6156 };

let mockSegments: string[] = [];
let mockAuth: { isLoading: boolean; isAuthenticated: boolean; currentUserProfile: { id: string } | null };
jest.mock('expo-router', () => ({ useSegments: () => mockSegments }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
let mockResume: MapResume;
jest.mock('@/lib/map-resume', () => new Proxy({}, {
  get: (_target, key) => (key === '__esModule' ? true : mockResume[key as keyof MapResume]),
}));

/** A fresh module copy has the same empty memory as a restarted app. */
function restartApp() {
  jest.isolateModules(() => { mockResume = jest.requireActual<MapResume>('@/lib/map-resume'); });
}

const { MapResumeTracker } = jest.requireActual<typeof import('@/hooks/use-map-resume')>('@/hooks/use-map-resume');

const signIn = (id: string | null) => {
  mockAuth = { isLoading: false, isAuthenticated: id !== null, currentUserProfile: id ? { id } : null };
};

async function startApp() {
  mockSegments = [];
  const view = await render(<MapResumeTracker />);
  return {
    async open(...segments: string[]) { mockSegments = segments; await view.rerender(<MapResumeTracker />); },
    async kill() { await act(async () => { await mockResume.saveMapResume(); }); await view.unmount(); restartApp(); },
  };
}

let now: jest.SpyInstance;
beforeEach(async () => {
  await AsyncStorage.clear();
  now = jest.spyOn(Date, 'now').mockReturnValue(1_000 * HOUR);
  signIn('anna');
  restartApp();
});
afterEach(() => jest.restoreAllMocks());

async function leaveOnMap() {
  const app = await startApp();
  await app.open('(tabs)', 'map');
  mockResume.rememberMapRegion(BROCKEN);
  await app.kill();
}

test('continues with the last region when the app was closed on the map', async () => {
  await leaveOnMap();
  expect(mockResume.getLastMapRegion()).toBeNull();
  expect(await mockResume.resumeMapRegion('anna')).toBe(true);
  expect(mockResume.getLastMapRegion()).toEqual(RESTORED);
  // Later visits of the start route in the same launch open the list.
  expect(await mockResume.resumeMapRegion('anna')).toBe(false);
});

test.each([[24 * HOUR - 1, true], [24 * HOUR, false], [-1, false]])(
  'resumes only within 24 hours (%i ms later: %s)', async (elapsed, resumes) => {
    await leaveOnMap();
    now.mockReturnValue(1_000 * HOUR + elapsed);
    expect(await mockResume.resumeMapRegion('anna')).toBe(resumes);
    // Read once: nothing stays behind, not even an expired region.
    await mockResume.saveMapResume();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  }
);

test('the 24 hours count from leaving the app', async () => {
  const listener = jest.spyOn(AppState, 'addEventListener');
  const app = await startApp();
  await app.open('(tabs)', 'map');
  mockResume.rememberMapRegion(BROCKEN);
  now.mockReturnValue(1_010 * HOUR);
  await act(() => listener.mock.calls[0][1]('background'));
  await app.kill();
  now.mockReturnValue(1_030 * HOUR);
  expect(await mockResume.resumeMapRegion('anna')).toBe(true);
});

test.each([[['(tabs)']], [['(tabs)', 'tours']], [['stamps', '[id]']], [['auth', 'callback']]])(
  'starts normally when %j was open last', async (segments) => {
    const app = await startApp();
    await app.open('(tabs)', 'map');
    mockResume.rememberMapRegion(BROCKEN);
    await app.open(...segments);
    // A camera animation may still settle behind the new screen.
    mockResume.rememberMapRegion(BROCKEN);
    await app.kill();
    expect(await mockResume.resumeMapRegion('anna')).toBe(false);
  }
);

test('a start on another screen discards the stored map', async () => {
  await leaveOnMap();
  const app = await startApp();
  await app.open('stamps', '[id]');
  await app.kill();
  expect(await mockResume.resumeMapRegion('anna')).toBe(false);
});

test('another account never gets the region, neither after a restart nor in memory', async () => {
  await leaveOnMap();
  expect(await mockResume.resumeMapRegion('ben')).toBe(false);
  expect(mockResume.getLastMapRegion()).toBeNull();

  restartApp();
  const app = await startApp();
  await app.open('(tabs)', 'map');
  mockResume.rememberMapRegion(BROCKEN);
  signIn(null);
  await app.open('(tabs)', 'map');
  expect(mockResume.getLastMapRegion()).toBeNull();
  await app.kill();
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
});

test('ignores damaged records', async () => {
  for (const raw of ['{', 'null', JSON.stringify({ owner: 'anna', savedAt: Date.now(), region: { ...BROCKEN, latitude: null } })]) {
    restartApp();
    await AsyncStorage.setItem('@hwb:map-resume', raw);
    expect(await mockResume.resumeMapRegion('anna')).toBe(false);
  }
});

test('redirecting to the start route after logout cannot restore the previous map', async () => {
  await leaveOnMap();
  const app = await startApp();
  await app.open('auth', 'logout');
  await app.open();
  expect(await mockResume.resumeMapRegion('anna')).toBe(false);
  expect(mockResume.getLastMapRegion()).toBeNull();
});

test.each(['account switch', 'navigation'])('discards a delayed map read after %s', async (change) => {
  await leaveOnMap();
  const app = await startApp();
  const stored = await AsyncStorage.getItem('@hwb:map-resume');
  let finishRead!: (value: string | null) => void;
  const delayed = new Promise<string | null>(resolve => { finishRead = resolve; });
  jest.spyOn(AsyncStorage, 'getItem').mockReturnValueOnce(delayed);
  const resume = mockResume.resumeMapRegion('anna');
  await Promise.resolve();
  if (change === 'account switch') {
    signIn('ben');
    await app.open();
  } else {
    await app.open('stamps', '[id]');
  }
  finishRead(stored);
  expect(await resume).toBe(false);
  expect(mockResume.getLastMapRegion()).toBeNull();
});

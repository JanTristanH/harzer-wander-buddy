import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { Animated } from 'react-native';
import { launchHandoff } from '@/components/launch-handoff';
import { LaunchScreenHost } from '@/components/launch-screen';
import { MotionPreference } from '@/hooks/motion-preference';

const mockSetParams = jest.fn();
let mockIntro: string | undefined;
let mockSegments: string[];
let mockColdStart: boolean;
let mockRetryStart: jest.Mock | null = null;
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ retryStart: mockRetryStart }) }));
jest.mock('@/lib/cold-start', () => ({
  isColdStart: () => mockColdStart,
  endColdStart: () => { mockColdStart = false; },
}));
let mockSkips = false;
let mockChoiceRead: Promise<boolean>;
jest.mock('@/lib/launch-animation-preference', () => ({
  useSkipsLaunchAnimation: () => mockSkips,
  loadLaunchAnimationPreference: () => mockChoiceRead,
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ setParams: mockSetParams }),
  useSegments: () => mockSegments,
  useGlobalSearchParams: () => ({ intro: mockIntro }),
}));
jest.mock('expo-splash-screen', () => ({
  setOptions: jest.fn(), preventAutoHideAsync: jest.fn(() => Promise.resolve()), hide: jest.fn(),
}));

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Animated, 'timing').mockClear();
  mockIntro = '1';
  mockSegments = ['onboarding'];
  mockColdStart = true;
  mockSkips = false;
  mockChoiceRead = Promise.resolve(true);
  mockSetParams.mockReset().mockImplementation(() => { mockIntro = undefined; });
});
afterEach(() => jest.useRealTimers());

async function leave(reduced: boolean) {
  const host = () => <MotionPreference.Provider value={reduced}><LaunchScreenHost /></MotionPreference.Provider>;
  const view = await render(host());
  await fireEvent.press(screen.getByText('Los geht’s'));
  await view.rerender(host());
}

test('shows the welcome picture even if it never reports back', async () => {
  await leave(false);
  expect(launchHandoff.isHeroHidden()).toBe(true);
  await act(async () => { jest.advanceTimersByTime(3000); });
  expect(launchHandoff.isHeroHidden()).toBe(false);
  expect(screen.queryByText('Harzer Wander Buddy', { includeHiddenElements: true })).toBeNull();
});

test('switches at once with reduced motion', async () => {
  await leave(true);
  expect(launchHandoff.isHeroHidden()).toBe(false);
  expect(screen.queryByText('Harzer Wander Buddy', { includeHiddenElements: true })).toBeNull();
});

const picture = () => screen.queryByLabelText('Harzer Wander Buddy', { includeHiddenElements: true });

/** Opens the start route and then the list, as a normal start does. */
async function start({ reduced = false, reportsPicture = true } = {}) {
  mockIntro = undefined;
  mockSegments = [];
  const host = () => <MotionPreference.Provider value={reduced}><LaunchScreenHost /></MotionPreference.Provider>;
  const view = await render(host());
  if (reportsPicture) await fireEvent(picture()!, 'display');
  mockSegments = ['(tabs)'];
  await view.rerender(host());
}

/** Whether the circle around Buddy has begun to close. */
const shrinks = () => jest.mocked(Animated.timing).mock.calls.some(([, config]) => config.duration === 800);

test('closes the launch picture above the already usable list', async () => {
  await start();
  expect(picture()).toBeTruthy();
  expect(screen.queryByLabelText('Harzer Wander Buddy')).toBeNull();
  expect(mockColdStart).toBe(true);
  await act(async () => { jest.advanceTimersByTime(600); });
  expect(shrinks()).toBe(true);
  await act(async () => { jest.advanceTimersByTime(400); });
  expect(picture()).toBeNull();
  expect(mockColdStart).toBe(false);
});

test.each([false, true])('opens the list without the animation when it is switched off (reduced motion: %s)', async (reduced) => {
  mockSkips = true;
  // The picture need not have loaded; nothing waits for it.
  await start({ reduced, reportsPicture: false });
  expect(picture()).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(picture()).toBeNull();
  expect(shrinks()).toBe(false);
  expect(mockColdStart).toBe(false);
});

test('keeps the picture without the animation while the first screen is still being built', async () => {
  mockSkips = true;
  await start({ reportsPicture: false });
  // The UI thread was blocked, so the probe ends late. One calm probe afterwards (16 ms each here) is not enough.
  jest.setSystemTime(Date.now() + 300);
  await act(async () => { jest.advanceTimersByTime(40); });
  expect(picture()).toBeTruthy();
  // A picture that arrives only now does not start the wait again.
  await fireEvent(picture()!, 'display');
  await act(async () => { jest.advanceTimersByTime(10); });
  expect(picture()).toBeNull();
  expect(shrinks()).toBe(false);
});

test.each([
  ['never answers', () => new Promise<boolean>(() => {})],
  ['fails', () => Promise.resolve(false)],
])('opens without the animation when the storage %s', async (_case, read) => {
  mockChoiceRead = read();
  await start();
  for (let waited = 0; waited < 380; waited += 20) {
    await act(async () => { jest.advanceTimersByTime(20); });
    expect(picture()).toBeTruthy();
    expect(shrinks()).toBe(false);
  }
  await act(async () => { jest.advanceTimersByTime(40); });
  expect(picture()).toBeNull();
});

test('only fades with reduced motion', async () => {
  await start({ reduced: true });
  await act(async () => { jest.advanceTimersByTime(350); });
  expect(picture()).toBeNull();
});

test('never hangs when the picture does not load', async () => {
  jest.mocked(SplashScreen.hide).mockClear();
  await start({ reportsPicture: false });
  await act(async () => { jest.advanceTimersByTime(450); });
  expect(SplashScreen.hide).toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(picture()).toBeNull();
});

test('leaves a later visit to the start route at once', async () => {
  mockColdStart = false;
  await start();
  expect(picture()).toBeNull();
});

test('explains a slow start and offers another attempt once the account could not be loaded', async () => {
  mockIntro = undefined;
  mockSegments = [];
  const view = await render(<LaunchScreenHost />);
  expect(screen.queryByText(/Verbindung/)).toBeNull();
  await act(async () => { jest.advanceTimersByTime(8000); });
  expect(screen.getByText(/Verbindung ist gerade schwach/)).toBeTruthy();
  mockRetryStart = jest.fn();
  await view.rerender(<LaunchScreenHost />);
  await fireEvent.press(screen.getByText('Erneut versuchen'));
  expect(mockRetryStart).toHaveBeenCalledTimes(1);
  mockRetryStart = null;
});

test.each([
  ['the animation is switched off', true, true],
  ['the choice cannot be read', false, false],
])('shows a slow start without any movement when %s', async (_case, skips, known) => {
  mockSkips = skips;
  mockChoiceRead = Promise.resolve(known);
  mockIntro = undefined;
  mockSegments = [];
  await render(<LaunchScreenHost />);
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(screen.getByText('Wird geladen …')).toBeTruthy();
  expect(JSON.stringify(screen.toJSON())).not.toContain('ActivityIndicator');
});

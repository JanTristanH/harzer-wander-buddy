import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { launchHandoff } from '@/components/launch-handoff';
import { LaunchScreenHost } from '@/components/launch-screen';
import { MotionPreference } from '@/hooks/motion-preference';
import { setSkipsLaunchAnimation } from '@/lib/launch-animation-preference';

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
  mockIntro = '1';
  mockSegments = ['onboarding'];
  mockColdStart = true;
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

test('closes the launch picture above the already usable list', async () => {
  await start();
  expect(picture()).toBeTruthy();
  expect(screen.queryByLabelText('Harzer Wander Buddy')).toBeNull();
  expect(mockColdStart).toBe(true);
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(picture()).toBeNull();
  expect(mockColdStart).toBe(false);
});

test.each([false, true])('opens the list without the animation when it is switched off (reduced motion: %s)', async (reduced) => {
  await setSkipsLaunchAnimation(true);
  try {
    // The picture need not have loaded; nothing waits for it.
    await start({ reduced, reportsPicture: false });
    expect(screen.queryByTestId('launch-screen', { includeHiddenElements: true })).toBeTruthy();
    await act(async () => { jest.advanceTimersByTime(200); });
    expect(picture()).toBeNull();
    expect(mockColdStart).toBe(false);
  } finally {
    await setSkipsLaunchAnimation(false);
  }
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

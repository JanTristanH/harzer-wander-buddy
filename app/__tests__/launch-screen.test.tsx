import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { launchHandoff } from '@/components/launch-handoff';
import { LaunchScreenHost } from '@/components/launch-screen';
import { MotionPreference } from '@/hooks/motion-preference';

const mockSetParams = jest.fn();
let mockIntro: string | undefined;
jest.mock('expo-router', () => ({
  useRouter: () => ({ setParams: mockSetParams }),
  useSegments: () => ['onboarding'],
  useGlobalSearchParams: () => ({ intro: mockIntro }),
}));
jest.mock('expo-splash-screen', () => ({
  setOptions: jest.fn(), preventAutoHideAsync: jest.fn(() => Promise.resolve()), hide: jest.fn(),
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockIntro = '1';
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

import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen } from '@testing-library/react-native';
import IndexScreen from '@/app/index';

const mockAuth = {
  isAuthenticated: false, isLoading: false, hasCompletedOnboarding: false,
  currentUserProfile: null as { id: string } | null,
};
const mockResumeMapRegion = jest.fn((_owner: string) => Promise.resolve(false));
jest.mock('@/lib/map-resume', () => ({ resumeMapRegion: (owner: string) => mockResumeMapRegion(owner) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
const mockRedirect = ({ href }: { href: string }) => {
  const { Text } = require('react-native');
  return <Text>{href}</Text>;
};
jest.mock('expo-router', () => ({ Redirect: (props: { href: string }) => mockRedirect(props) }));
jest.mock('@/components/tab-redirect', () => ({ TabRedirect: (props: { href: string }) => mockRedirect(props) }));

beforeEach(async () => {
  await AsyncStorage.clear();
  Object.assign(mockAuth, { isAuthenticated: false, hasCompletedOnboarding: false, currentUserProfile: null });
  mockResumeMapRegion.mockReset().mockResolvedValue(false);
});

test('first visit offers onboarding from the launch picture', async () => {
  await render(<IndexScreen />);
  expect(await screen.findByText('/onboarding?intro=1')).toBeTruthy();
});

test('returning guests go straight to stamps', async () => {
  await AsyncStorage.setItem('hwb-onboarding-seen', '1');
  await render(<IndexScreen />);
  expect(await screen.findByText('/(tabs)')).toBeTruthy();
});

test('an unfinished account takes priority over guest history', async () => {
  await AsyncStorage.setItem('hwb-onboarding-seen', '1');
  mockAuth.isAuthenticated = true;
  await render(<IndexScreen />);
  expect(screen.getByText('/onboarding')).toBeTruthy();
});

test('storage failure keeps browsing available', async () => {
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('unavailable'));
  await render(<IndexScreen />);
  expect(await screen.findByText('/(tabs)')).toBeTruthy();
});

test('a returning account continues on the map it left', async () => {
  Object.assign(mockAuth, { isAuthenticated: true, hasCompletedOnboarding: true, currentUserProfile: { id: 'anna' } });
  mockResumeMapRegion.mockResolvedValue(true);
  await render(<IndexScreen />);
  expect(await screen.findByText('/(tabs)/map')).toBeTruthy();
  expect(mockResumeMapRegion).toHaveBeenCalledWith('anna');
});

test.each([true, false])('onboarding wins over a stored map (signed in: %s)', async (isAuthenticated) => {
  Object.assign(mockAuth, { isAuthenticated, currentUserProfile: isAuthenticated ? { id: 'anna' } : null });
  mockResumeMapRegion.mockResolvedValue(true);
  await render(<IndexScreen />);
  expect(await screen.findByText(isAuthenticated ? '/onboarding' : '/onboarding?intro=1')).toBeTruthy();
  expect(mockResumeMapRegion).not.toHaveBeenCalled();
});

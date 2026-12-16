import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderAsync, screen } from '@testing-library/react-native';
import IndexScreen from '@/app/index';

const mockAuth = { isAuthenticated: false, isLoading: false, hasCompletedOnboarding: false };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native');
    return <Text>{href}</Text>;
  },
}));

beforeEach(async () => {
  await AsyncStorage.clear();
  mockAuth.isAuthenticated = false;
});

test('first visit offers onboarding', async () => {
  await renderAsync(<IndexScreen />);
  expect(await screen.findByText('/onboarding')).toBeTruthy();
});

test('returning guests go straight to stamps', async () => {
  await AsyncStorage.setItem('hwb-onboarding-seen', '1');
  await renderAsync(<IndexScreen />);
  expect(await screen.findByText('/(tabs)')).toBeTruthy();
});

test('an unfinished account takes priority over guest history', async () => {
  await AsyncStorage.setItem('hwb-onboarding-seen', '1');
  mockAuth.isAuthenticated = true;
  await renderAsync(<IndexScreen />);
  expect(screen.getByText('/onboarding')).toBeTruthy();
});

test('storage failure keeps browsing available', async () => {
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('unavailable'));
  await renderAsync(<IndexScreen />);
  expect(await screen.findByText('/(tabs)')).toBeTruthy();
});

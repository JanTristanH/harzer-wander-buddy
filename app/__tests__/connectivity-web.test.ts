import NetInfo from '@react-native-community/netinfo';
import { configureQueryOnlineManager } from '@/lib/connectivity';

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://app.example.test/' } }));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { configure: jest.fn(), addEventListener: jest.fn(() => () => {}) },
}));

test('web checks the app backend within the production connect-src policy', async () => {
  configureQueryOnlineManager();
  const configure = jest.mocked(NetInfo.configure);
  expect(configure).toHaveBeenCalledTimes(1);
  const [options] = configure.mock.calls[0];
  expect(options.reachabilityUrl).toBe('https://app.example.test/health');
  expect(configure.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(NetInfo.addEventListener).mock.invocationCallOrder[0]);
  await expect(options.reachabilityTest!({ status: 200 } as Response)).resolves.toBe(true);
  await expect(options.reachabilityTest!({ status: 503 } as Response)).resolves.toBe(false);
});

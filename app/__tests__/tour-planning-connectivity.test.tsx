import { act, renderHook } from '@testing-library/react-native';
import { ConnectivityProvider, useSteadyConnectivity } from '@/lib/connectivity';

let mockConnected: boolean | null = null;
jest.mock('@react-native-community/netinfo', () => ({
  useNetInfo: () => ({ isConnected: mockConnected, isInternetReachable: mockConnected }),
}));

test('unknown startup and brief changes do not toggle planning availability', async () => {
  jest.useFakeTimers();
  try {
    const { result, rerender } = await renderHook(() => useSteadyConnectivity(), { wrapper: ConnectivityProvider });
    expect(result.current.confirmedOffline).toBe(false);
    async function hold(connected: boolean, ms: number) {
      mockConnected = connected;
      await rerender({});
      await act(async () => { jest.advanceTimersByTime(ms); });
    }
    await hold(false, 500);
    await hold(true, 2000);
    expect(result.current.confirmedOffline).toBe(false);
    await hold(false, 1500);
    expect(result.current.confirmedOffline).toBe(true);
    await hold(true, 1000);
    await hold(false, 6000);
    expect(result.current.confirmedOffline).toBe(true);
    await hold(true, 6000);
    expect(result.current.confirmedOffline).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

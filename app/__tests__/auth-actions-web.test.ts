import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { useRequireSignInAction } from '@/lib/auth-actions';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isAuthenticated: false }) }));

test('guests on the web reach login only after confirming the prompt', async () => {
  const platform = Platform.OS;
  const previous = window.confirm;
  try {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    window.confirm = jest.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { result } = await renderHook(() => useRequireSignInAction());
    expect(result.current('Zum Speichern anmelden?')).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
    expect(result.current()).toBe(false);
    expect(mockPush).toHaveBeenCalledWith('/login');
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    window.confirm = previous;
  }
});

import { render, renderHook } from '@testing-library/react-native';
import { SafeAreaView, useSafeAreaInsets } from '@/components/safe-area';

const adapted = { top: 90, right: 0, bottom: 0, left: 0 };
const plain = { top: 47, right: 0, bottom: 0, left: 0 };
const mockView = jest.fn((_props: object) => null);
const mockInsets = jest.fn((options?: { cornerAdaptation?: string }) =>
  options?.cornerAdaptation === 'vertical' ? adapted : plain);

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: (props: object) => mockView(props),
  useSafeAreaInsets: (options?: { cornerAdaptation?: string }) => mockInsets(options),
}));

test('keeps content below the window controls on iPad', async () => {
  const { result } = await renderHook(() => useSafeAreaInsets());
  expect(result.current.top).toBe(adapted.top);

  await render(<SafeAreaView edges={['top']} />);
  expect(mockView).toHaveBeenCalledWith(expect.objectContaining({ cornerAdaptation: 'vertical', edges: ['top'] }));
});

test('adds no space for rounded display corners on Android', () => {
  let android!: typeof import('@/components/safe-area');
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: 'android' } }));
    android = require('@/components/safe-area');
  });
  expect(android.useSafeAreaInsets().top).toBe(plain.top);
});

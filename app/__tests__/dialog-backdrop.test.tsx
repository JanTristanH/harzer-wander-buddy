import { render } from '@testing-library/react-native';

import { DialogBackdrop } from '@/components/ui/dialog-backdrop';

const mockGlass = { enabled: true };
jest.mock('@/components/control-glass', () => ({ useControlGlass: () => mockGlass }));
jest.mock('expo-glass-effect', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { GlassView: () => <View testID="blur" /> };
});

it.each([
  [true, false, 1],
  // Reduce Transparency, older iOS and Android: only the dimming.
  [false, false, 0],
  // Filters and menus keep the page behind them readable.
  [true, true, 0],
])('blurs behind dialogs only (glass %s, popover %s)', async (enabled, popover, count) => {
  mockGlass.enabled = enabled;
  const { queryAllByTestId } = await render(<DialogBackdrop popover={popover} />);
  expect(queryAllByTestId('blur', { includeHiddenElements: true })).toHaveLength(count);
});

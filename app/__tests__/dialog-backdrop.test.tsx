import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';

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

describe('web', () => {
  const { window } = globalThis;
  beforeEach(() => {
    mockGlass.enabled = false;
    jest.replaceProperty(Platform, 'OS', 'web');
  });
  afterEach(() => {
    jest.restoreAllMocks();
    globalThis.window = window;
  });

  it.each([
    ['blurs', { matchMedia: () => ({ matches: false }) }, true],
    ['only dims with reduced transparency', { matchMedia: () => ({ matches: true }) }, false],
    ['blurs without matchMedia', {}, true],
    ['renders without a window in the static export', undefined, false],
  ])('%s', async (_name, value, blurred) => {
    globalThis.window = value as unknown as typeof window;
    const { toJSON } = await render(<DialogBackdrop />);
    expect(JSON.stringify(toJSON()).includes('backdropFilter')).toBe(blurred);
  });
});

import { act, renderHook } from '@testing-library/react-native';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { AccessibilityInfo } from 'react-native';

import { ControlGlassProvider, useControlGlass } from '@/components/control-glass';

jest.mock('expo-glass-effect', () => ({
  isGlassEffectAPIAvailable: () => true,
  isLiquidGlassAvailable: jest.fn(),
  GlassView: 'GlassView',
}));

afterEach(() => jest.restoreAllMocks());

it('keeps the original fill without Liquid Glass', async () => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(false);
  const { result } = await renderHook(useControlGlass, { wrapper: ControlGlassProvider });
  expect(result.current.style).toBeFalsy();
  expect(result.current.background(24)).toBeNull();
});

it('respects live Reduce Transparency changes even before the initial read completes', async () => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(true);
  let resolveRead!: (value: boolean) => void;
  jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockReturnValue(new Promise(resolve => {
    resolveRead = resolve;
  }));
  const events = jest.spyOn(AccessibilityInfo, 'addEventListener');
  const { result } = await renderHook(useControlGlass, { wrapper: ControlGlassProvider });
  const change = events.mock.calls.find(([name]) => name === 'reduceTransparencyChanged')![1];
  expect(result.current.enabled).toBe(false);
  await act(() => change(true));
  await act(async () => resolveRead(false));
  expect(result.current.enabled).toBe(false);
  await act(() => change(false));
  expect(result.current.background(24)).toBeTruthy();
  await act(() => change(true));
  expect(result.current.style).toBeFalsy();
});

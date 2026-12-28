import { act, render, screen } from '@testing-library/react-native';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import React from 'react';
import { Text } from 'react-native';

import TabLayout from '@/app/(tabs)/_layout';
import { useDuoTabs } from '@/hooks/use-duo-tabs';

let mockFocused = false;
const mockScreen = jest.fn();

jest.mock('expo-glass-effect', () => ({ isLiquidGlassAvailable: jest.fn(), isGlassEffectAPIAvailable: () => true, GlassView: 'GlassView' }));
jest.mock('expo-hinge', () => ({ isAvailable: () => false, getHinge: () => null, addHingeListener: jest.fn() }));
jest.mock('expo-router/react-navigation', () => ({ useIsFocused: () => mockFocused }));
jest.mock('expo-router', () => {
  const { Text: Label } = jest.requireActual('react-native');
  return { Tabs: Object.assign(() => <Label>Eigene Leiste</Label>, { Screen: () => null }) };
});
jest.mock('expo-router/native-tabs', () => {
  const NativeTabs = ({ screenLayout: Layout }: { screenLayout: React.ComponentType<React.PropsWithChildren> }) => <Layout>{mockScreen()}</Layout>;
  return { NativeTabs: Object.assign(NativeTabs, { Trigger: () => null }) };
});

function Screen() {
  return <Text>{useDuoTabs() ? 'Systemleiste' : 'keine Systemleiste'}</Text>;
}
beforeEach(() => {
  mockFocused = false;
  mockScreen.mockReturnValue(<Screen />);
});

it('keeps its own tab bar without Liquid Glass', async () => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(false);
  await render(<TabLayout />);
  expect(screen.getByText('Eigene Leiste')).toBeTruthy();
});

it('uses the tab bar of iOS with Liquid Glass and mounts a screen on its first visit only', async () => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(true);
  await render(<TabLayout />);
  expect(screen.queryByText('Systemleiste')).toBeNull();
  mockFocused = true;
  await act(async () => screen.rerender(<TabLayout />));
  expect(screen.getByText('Systemleiste')).toBeTruthy();
  mockFocused = false;
  await act(async () => screen.rerender(<TabLayout />));
  expect(screen.getByText('Systemleiste')).toBeTruthy();
});

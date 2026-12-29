import { act, fireEvent, screen } from '@testing-library/react-native';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { getFocusedRouteNameFromRoute, useScrollToTop } from 'expo-router/react-navigation';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import TabLayout from '@/app/(tabs)/_layout';
import { useDuoTabs } from '@/hooks/use-duo-tabs';
import { triggerHaptic } from '@/lib/haptics-preferences';

jest.mock('expo-glass-effect', () => ({ isLiquidGlassAvailable: jest.fn(), isGlassEffectAPIAvailable: () => true, GlassView: 'GlassView' }));
jest.mock('expo-hinge', () => ({ isAvailable: () => false, getHinge: () => null, addHingeListener: jest.fn() }));

jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn(async () => {}) }));

const mounted: string[] = [];
const scrollToTop = jest.fn();
let focusedInStack: string | undefined;
const tab = (name: string) => function Tab() {
  const { stampId } = useLocalSearchParams<{ stampId?: string }>();
  const isSystemBar = useDuoTabs();
  useScrollToTop(React.useRef({ scrollToTop: () => scrollToTop(name) }));
  React.useEffect(() => { mounted.push(name); }, []);
  return <Text>{`${name} ${stampId ?? '-'} ${isSystemBar ? 'Systemleiste' : 'eigene Leiste'}`}</Text>;
};
// The root layout turns off the back swipe while the map tab is in front.
const Root = () => (
  <Stack>
    <Stack.Screen name="(tabs)" options={({ route }) => { focusedInStack = getFocusedRouteNameFromRoute(route); return {}; }} />
  </Stack>
);
const routes = {
  _layout: Root,
  '(tabs)/_layout': TabLayout, '(tabs)/index': tab('Stempel'), '(tabs)/map': tab('Karte'),
  '(tabs)/tours': tab('Touren'), '(tabs)/friends': tab('Freunde'), '(tabs)/profile': tab('Profil'),
};
beforeEach(() => { mounted.length = 0; jest.clearAllMocks(); });

it.each([[true, 'Systemleiste'], [false, 'eigene Leiste']])('with Liquid Glass %s, mounts each tab on its first visit only and keeps it (%s)', async (hasGlass, bar) => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(hasGlass);
  await renderRouter(routes, { initialUrl: '/' });
  await act(async () => {});
  expect(screen.getByText(`Stempel - ${bar}`)).toBeTruthy();
  expect(mounted).toEqual(['Stempel']);

  await act(async () => router.navigate('/map?stampId=7'));
  expect(screen.getByText(`Karte 7 ${bar}`)).toBeTruthy();
  expect(focusedInStack).toBe('map');
  await act(async () => router.navigate('/'));
  expect(focusedInStack).toBe('index');
  await act(async () => router.navigate('/map'));
  expect(mounted).toEqual(['Stempel', 'Karte']);
});

it('vibrates when the system bar changes the tab, and scrolls up on another tap of the active one', async () => {
  jest.useFakeTimers();
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(true);
  await renderRouter(routes, { initialUrl: '/' });
  const choose = async (from: string, selectedScreenKey: string) => {
    await fireEvent(screen.getByText(`${from} - Systemleiste`), 'tabSelected', { nativeEvent: { selectedScreenKey, provenance: 1, actionOrigin: 'user', isRepeated: false, hasTriggeredSpecialEffect: false } });
    await act(async () => { jest.advanceTimersByTime(100); });
  };
  await choose('Stempel', 'map');
  expect(screen.getByText('Karte - Systemleiste')).toBeTruthy();
  expect(triggerHaptic).toHaveBeenCalledTimes(1);
  expect(scrollToTop).not.toHaveBeenCalled();
  await choose('Karte', 'map');
  expect(triggerHaptic).toHaveBeenCalledTimes(1);
  expect(scrollToTop).toHaveBeenCalledWith('Karte');
  jest.useRealTimers();
});

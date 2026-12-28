import { act, screen } from '@testing-library/react-native';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { router, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import TabLayout from '@/app/(tabs)/_layout';
import { useDuoTabs } from '@/hooks/use-duo-tabs';

jest.mock('expo-glass-effect', () => ({ isLiquidGlassAvailable: jest.fn(), isGlassEffectAPIAvailable: () => true, GlassView: 'GlassView' }));
jest.mock('expo-hinge', () => ({ isAvailable: () => false, getHinge: () => null, addHingeListener: jest.fn() }));

const mounted: string[] = [];
const tab = (name: string) => function Tab() {
  const { stampId } = useLocalSearchParams<{ stampId?: string }>();
  const isSystemBar = useDuoTabs();
  React.useEffect(() => { mounted.push(name); }, []);
  return <Text>{`${name} ${stampId ?? '-'} ${isSystemBar ? 'Systemleiste' : 'eigene Leiste'}`}</Text>;
};
const routes = {
  '(tabs)/_layout': TabLayout, '(tabs)/index': tab('Stempel'), '(tabs)/map': tab('Karte'),
  '(tabs)/tours': tab('Touren'), '(tabs)/friends': tab('Freunde'), '(tabs)/profile': tab('Profil'),
};
beforeEach(() => { mounted.length = 0; });

it.each([[true, 'Systemleiste'], [false, 'eigene Leiste']])('with Liquid Glass %s, mounts each tab on its first visit only and keeps it (%s)', async (hasGlass, bar) => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(hasGlass);
  await renderRouter(routes, { initialUrl: '/' });
  await act(async () => {});
  expect(screen.getByText(`Stempel - ${bar}`)).toBeTruthy();
  expect(mounted).toEqual(['Stempel']);

  await act(async () => router.navigate('/map?stampId=7'));
  expect(screen.getByText(`Karte 7 ${bar}`)).toBeTruthy();
  await act(async () => router.navigate('/'));
  await act(async () => router.navigate('/map'));
  expect(mounted).toEqual(['Stempel', 'Karte']);
});

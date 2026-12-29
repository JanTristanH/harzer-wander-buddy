import { act, screen } from '@testing-library/react-native';
import { Redirect, router, Stack, useLocalSearchParams, useNavigation, usePreventRemove, type Href } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Platform, Text } from 'react-native';

import TabLayout from '@/app/(tabs)/_layout';
import { TabRedirect } from '@/components/tab-redirect';
import { useOpenTab } from '@/hooks/use-open-tab';

jest.mock('expo-glass-effect', () => ({ isLiquidGlassAvailable: () => false, isGlassEffectAPIAvailable: () => false, GlassView: 'GlassView' }));
jest.mock('expo-hinge', () => ({ isAvailable: () => false, getHinge: () => null, addHingeListener: jest.fn() }));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn(async () => {}) }));

let openTab: ReturnType<typeof useOpenTab>;
let stack: () => string[];
let confirmLeave: (() => void) | undefined;
let hasUnsavedChanges = false;
const mounted: string[] = [];

const tab = (name: string) => function Tab() {
  const { stampId } = useLocalSearchParams<{ stampId?: string }>();
  React.useEffect(() => { mounted.push(name); }, []);
  return <Text>{`${name} ${stampId ?? '-'}`}</Text>;
};
function Page() {
  const open = useOpenTab();
  const navigation = useNavigation();
  React.useEffect(() => {
    openTab = open;
    stack = () => navigation.getState()!.routes.map((route) => route.name);
  });
  return <Text>Seite</Text>;
}
function EditedPage() {
  usePreventRemove(hasUnsavedChanges, ({ repeat }) => { confirmLeave = repeat; });
  return <Page />;
}
const routes = {
  _layout: () => <Stack />,
  '(tabs)/_layout': TabLayout, '(tabs)/index': tab('Stempel'), '(tabs)/map': tab('Karte'),
  '(tabs)/tours': tab('Touren'), '(tabs)/friends': tab('Freunde'), '(tabs)/profile': tab('Profil'),
  'stamps/[id]': Page, 'parking/[id]': Page, 'tours/[id]': EditedPage, login: Page,
  index: () => <TabRedirect href="/(tabs)" />, start: () => <Redirect href="/" />,
};
const push = (href: string) => act(async () => router.push(href as Href));
const open = (href: Href, options?: { replace?: boolean }) => act(async () => openTab(href, options));

const platform = Platform.OS;
beforeEach(() => { mounted.length = 0; confirmLeave = undefined; hasUnsavedChanges = false; });
afterEach(() => { Platform.OS = platform; });

it.each(['ios', 'android'] as const)('on %s, returns to the open tabs and closes every page above', async (os) => {
  Platform.OS = os;
  await renderRouter(routes, { initialUrl: '/' });
  await push('/stamps/1');
  await push('/parking/2');
  await open({ pathname: '/(tabs)/map', params: { stampId: '1' } });
  expect(screen.getByText('Karte 1')).toBeTruthy();
  expect(stack()).toEqual(['(tabs)']);
  expect(router.canDismiss()).toBe(false);

  await push('/stamps/1');
  await open('/(tabs)');
  expect(stack()).toEqual(['(tabs)']);
  // The list keeps its scroll position because its screen is never mounted again.
  expect(mounted).toEqual(['Stempel', 'Karte']);
});

it('puts the tabs at the bottom when a link opened the page without them', async () => {
  await renderRouter(routes, { initialUrl: '/stamps/1' });
  await push('/parking/2');
  await open('/(tabs)/profile', { replace: true });
  expect(screen.getByText('Profil -')).toBeTruthy();
  expect(stack()).toEqual(['(tabs)']);
});

it.each(['/stamps/1', '/'])('a link to the start of the app closes the pages above the tabs (app opened with %s)', async (initialUrl) => {
  await renderRouter(routes, { initialUrl });
  await push('/parking/2');
  await push('/start');
  expect(screen.getByText('Stempel -')).toBeTruthy();
  expect(stack()).toEqual(['(tabs)']);
});

it('asks once about unsaved changes further down and then opens the tab', async () => {
  hasUnsavedChanges = true;
  await renderRouter(routes, { initialUrl: '/' });
  await push('/tours/1');
  await push('/stamps/1');
  await open({ pathname: '/(tabs)/map', params: { stampId: '1' } });
  expect(stack()).toEqual(['(tabs)', 'tours/[id]', 'stamps/[id]']);
  await act(async () => confirmLeave!());
  expect(screen.getByText('Karte 1')).toBeTruthy();
  expect(stack()).toEqual(['(tabs)']);
});

it('closes nothing behind a dialog that the user cancels, also after a link', async () => {
  hasUnsavedChanges = true;
  await renderRouter(routes, { initialUrl: '/tours/1' });
  await push('/stamps/1');
  await open({ pathname: '/(tabs)/map', params: { stampId: '1' } });
  // Cancelled: the page stays in front, and going back never leads from the tabs to a page.
  expect(confirmLeave).toBeTruthy();
  expect(stack()).toEqual(['(tabs)', 'tours/[id]', 'stamps/[id]']);

  await open({ pathname: '/(tabs)/map', params: { stampId: '2' } });
  await act(async () => confirmLeave!());
  expect(screen.getByText('Karte 2')).toBeTruthy();
  expect(stack()).toEqual(['(tabs)']);
});

it('keeps the page in the history of the browser unless the tab replaces it', async () => {
  Platform.OS = 'web';
  await renderRouter(routes, { initialUrl: '/' });
  await push('/stamps/1');
  await open('/(tabs)/map');
  expect(stack()).toEqual(['(tabs)', 'stamps/[id]', '(tabs)']);
  await act(async () => router.dismiss());
  await open('/(tabs)/profile', { replace: true });
  expect(stack()).toEqual(['(tabs)', '(tabs)']);
});

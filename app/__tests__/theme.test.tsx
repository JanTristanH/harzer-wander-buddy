import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { DarkFill, DarkInk } from '@/constants/dark-colors';
import { OnImage, Themes, type Theme } from '@/constants/theme';
import { ThemeContext, themedStyles, useChosenTheme } from '@/hooks/use-theme';
import { setAppearancePreference } from '@/lib/appearance-preference';

let mockSystem: 'light' | 'dark' = 'light';
jest.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => mockSystem }));

const useStyles = themedStyles(({ buddy }) => ({ text: { color: buddy.body } }));
function Label() {
  return <Text style={useStyles().text}>Text</Text>;
}
function App() {
  return <ThemeContext.Provider value={useChosenTheme()}><Label /></ThemeContext.Provider>;
}
const color = () => StyleSheet.flatten(screen.getByText('Text').props.style).color;

test('follows the system design until someone chooses otherwise', async () => {
  mockSystem = 'dark';
  await render(<App />);
  expect(color()).toBe(Themes.dark.buddy.body);
  await act(() => setAppearancePreference('light'));
  expect(color()).toBe(Themes.light.buddy.body);

  mockSystem = 'light';
  await act(() => setAppearancePreference('dark'));
  expect(color()).toBe(Themes.dark.buddy.body);
  expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@hwb:appearance', 'dark');
});

type Rgb = [number, number, number];
/** Blends a translucent #RRGGBBAA color over an opaque background. */
function rgb(hex: string, over: Rgb = [0, 0, 0]): Rgb {
  const channel = (index: number) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  const alpha = hex.length === 9 ? channel(3) / 255 : 1;
  return [0, 1, 2].map((index) => channel(index) * alpha + over[index] * (1 - alpha)) as Rgb;
}
function luminance(value: Rgb) {
  const [r, g, b] = value.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(front: string, back: Rgb) {
  const [high, low] = [luminance(rgb(front)), luminance(back)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

describe.each(['light', 'dark'] as const)('%s design', (scheme) => {
  // WCAG 1.4.3: normal text needs 4.5:1 on every surface it appears on.
  test.each<[string, (theme: Theme) => [string[], string[]]]>([
    ['Buddy text', ({ buddy }) => [
      [buddy.titleText, buddy.cardTitle, buddy.body, buddy.hint, buddy.label, buddy.lockedText, buddy.link, buddy.icon, buddy.error, buddy.accent],
      [buddy.gradient[0], buddy.card, buddy.tile, buddy.dialog],
    ]],
    ['input text', ({ buddy }) => [[buddy.titleText, buddy.placeholder], [buddy.input]]],
    ['selected tile', ({ buddy }) => [[buddy.titleText, buddy.icon, buddy.body], [buddy.selected]]],
    ['buttons', ({ buddy }) => [[buddy.onPrimary], [buddy.primary, buddy.error]]],
    ['secondary button', ({ buddy }) => [[buddy.onSecondary], [buddy.secondary]]],
    ['app text', ({ app }) => [
      [app.text, app.textSecondary, app.textMuted, app.primary, app.primaryStrong, app.warning],
      [app.background, app.surface, app.subtle, app.actionSurface, app.discoverySurface],
    ]],
    ['route order badge', ({ buddy }) => [[OnImage], [buddy.routeOrder]]],
    ['app buttons', ({ app }) => [[app.onPrimary, app.background], [app.primary]]],
  ])('%s is readable', (_name, pick) => {
    const [fronts, backs] = pick(Themes[scheme]);
    const page = rgb(Themes[scheme].buddy.gradient[2]);
    for (const front of fronts) for (const back of backs) {
      expect({ front, back, ok: contrast(front, rgb(back, page)) >= 4.5 }).toEqual({ front, back, ok: true });
    }
  });

  // WCAG 1.4.11: borders of controls and icons need 3:1.
  test('input borders and chevrons stand out', () => {
    const { app, buddy, fill, ink } = Themes[scheme];
    const backs = [buddy.input, buddy.gradient[2], app.background, app.surface, buddy.dialog, fill('#e9e2d6')];
    const weak = [buddy.inputBorderStrong, ink('#778277')].flatMap((front) => backs.filter((back) => contrast(front, rgb(back)) < 3));
    expect(weak).toEqual([]);
  });

  test('the nearby hint in the photo viewer is readable', () => {
    // rgba(227, 239, 252, 0.98) over the dark viewer.
    expect(contrast(Themes[scheme].buddy.routeOrder, rgb('#e3effcfa', rgb('#0f1310')))).toBeGreaterThanOrEqual(4.5);
  });

  test('muted text is readable on sand', () => {
    const { app, fill } = Themes[scheme];
    expect(contrast(app.textMuted, rgb(fill('#e9e2d6')))).toBeGreaterThanOrEqual(4.5);
  });
});

// WCAG 1.4.11 as well; the light design leaves most switch tracks to each screen.
test('dark switches stand out', () => {
  const { app, buddy, fill } = Themes.dark;
  const pairs: [string, string][] = [
    // Track of ThemeSwitch against its thumb and the card, then the switches in the map filter.
    ...[buddy.inputBorderStrong, buddy.switchOn].flatMap((track) =>
      [OnImage, app.surface, buddy.dialog, fill('#e9e2d6')].map((other): [string, string] => [other, track])),
    [app.surface, fill('#d5ddd4')], [fill('#d5ddd4'), buddy.dialog],
  ];
  expect(pairs.filter(([front, back]) => contrast(front, rgb(back)) < 3)).toEqual([]);
});

test('every dark counterpart of a text color is readable on cards or on action buttons', () => {
  // Tick marks of the time dial, not text.
  const drawings = ['#a4b5a0'];
  const card = rgb(DarkFill['#ffffff']);
  const action = rgb(DarkFill['#2e6b4b']);
  const unreadable = Object.entries(DarkInk).filter(([light, dark]) => !drawings.includes(light)
    && contrast(dark, card) < 4.5 && contrast(dark, action) < 4.5);
  expect(unreadable).toEqual([]);
});

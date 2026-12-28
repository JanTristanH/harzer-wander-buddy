import { createContext, useContext, useEffect } from 'react';
import { Appearance, Platform, StyleSheet } from 'react-native';

import { Themes, type Theme } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppearancePreference } from '@/lib/appearance-preference';

type Styles = Parameters<typeof StyleSheet.create>[0];

export const ThemeContext = createContext<Theme>(Themes.light);

/** Combines the stored choice with the system design; only the root layout needs it. */
export function useChosenTheme(): Theme {
  const system = useColorScheme() === 'dark' ? 'dark' : 'light';
  const choice = useAppearancePreference();
  const theme = Themes[choice === 'system' ? system : choice];

  // Keyboards, system dialogs, date pickers and Apple Maps.
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(choice === 'system' ? 'auto' : choice);
  }, [choice]);

  // Scrollbars, form controls and the area behind the page when it overscrolls.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // The first render is always light. A hidden dark start waits for the real design, see app/+html.tsx.
    const { dataset, style: page } = document.documentElement;
    if (theme.scheme === 'dark') delete dataset.darkStart;
    else if ('darkStart' in dataset) return;
    page.colorScheme = theme.scheme;
    page.backgroundColor = document.body.style.backgroundColor = theme.buddy.gradient[0];
  }, [theme]);
  return theme;
}

export function useTheme() {
  return useContext(ThemeContext);
}

/** Icons of the status bar contrast with the page behind them. */
export function useStatusBarStyle() {
  return useTheme().scheme === 'dark' ? 'light' : 'dark';
}

/** Like StyleSheet.create, but returns a hook with the styles of the current design. */
export function themedStyles<S extends Styles>(create: (theme: Theme) => S & Styles) {
  const styles = { light: StyleSheet.create(create(Themes.light)), dark: StyleSheet.create(create(Themes.dark)) };
  return function useThemedStyles() {
    return styles[useTheme().scheme];
  };
}

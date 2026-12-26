import { createContext, useContext } from 'react';
import { StyleSheet } from 'react-native';

import { Themes, type Theme } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppearancePreference } from '@/lib/appearance-preference';

type Styles = Parameters<typeof StyleSheet.create>[0];

export const ThemeContext = createContext<Theme>(Themes.light);

/** Combines the stored choice with the system design; only the root layout needs it. */
export function useChosenTheme(): Theme {
  const system = useColorScheme() === 'dark' ? 'dark' : 'light';
  const choice = useAppearancePreference();
  return Themes[choice === 'system' ? system : choice];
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

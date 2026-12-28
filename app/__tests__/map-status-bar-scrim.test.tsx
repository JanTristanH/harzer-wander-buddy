import { render, screen } from '@testing-library/react-native';

import { MapStatusBarScrim } from '@/components/maps/map-status-bar-scrim';
import { Themes } from '@/constants/theme';
import { ThemeContext } from '@/hooks/use-theme';

test('darkens the map behind the status bar only in the dark design', async () => {
  const scrim = (theme: typeof Themes.light) => <ThemeContext.Provider value={theme}><MapStatusBarScrim /></ThemeContext.Provider>;
  const view = await render(scrim(Themes.light));
  expect(screen.queryByTestId('map-status-bar-scrim')).toBeNull();
  await view.rerender(scrim(Themes.dark));
  expect(screen.getByTestId('map-status-bar-scrim')).toBeTruthy();
});

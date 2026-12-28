import { render, screen } from '@testing-library/react-native';

import { MapStatusBarScrim } from '@/components/maps/map-status-bar-scrim';
import { Themes } from '@/constants/theme';
import { ThemeContext } from '@/hooks/use-theme';
import type { MapViewChoice } from '@/lib/map-view-preference';

test('darkens the area behind the status bar only where the dark design shows a light map', async () => {
  const scrim = (theme: typeof Themes.light, mapView: MapViewChoice) => (
    <ThemeContext.Provider value={theme}><MapStatusBarScrim mapView={mapView} /></ThemeContext.Provider>
  );
  const view = await render(scrim(Themes.light, 'satellite'));
  expect(screen.queryByTestId('map-status-bar-scrim')).toBeNull();
  await view.rerender(scrim(Themes.dark, 'satellite'));
  expect(screen.getByTestId('map-status-bar-scrim')).toBeTruthy();
  await view.rerender(scrim(Themes.dark, 'standard'));
  expect(screen.queryByTestId('map-status-bar-scrim')).toBeNull();
});

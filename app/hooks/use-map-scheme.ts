import { createContext } from 'react';
import { Platform } from 'react-native';

import type { ColorScheme } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useMapSchemePreference } from '@/lib/map-scheme-preference';
import { useMapStylePreference } from '@/lib/map-style-preferences';
import type { MapViewChoice } from '@/lib/map-view-preference';

/** Markers read the scheme of the map they are on. */
export const MapSchemeContext = createContext<ColorScheme>('light');

/** Satellite images and Google's terrain exist only once; on the web „Hell“ is a light map by name. */
export function useCanMapBeDark(mapView: MapViewChoice = 'standard') {
  const isNamedLight = useMapStylePreference() === 'light';
  return Platform.OS === 'web' ? !isNamedLight : mapView === 'standard' || mapView === 'offline';
}

/** Whether a map, and everything drawn on it, is light or dark. */
export function useMapScheme(mapView?: MapViewChoice): ColorScheme {
  const { scheme } = useTheme();
  const choice = useMapSchemePreference();
  const canBeDark = useCanMapBeDark(mapView);
  return scheme === 'dark' && choice === 'auto' && canBeDark ? 'dark' : 'light';
}

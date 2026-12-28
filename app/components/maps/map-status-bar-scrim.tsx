import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMapScheme } from '@/hooks/use-map-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { MapViewChoice } from '@/lib/map-view-preference';

/** Satellite, terrain and maps kept light need a dark ground for the light status bar symbols of the dark design. */
export function MapStatusBarScrim({ mapView }: { mapView?: MapViewChoice }) {
  const colors = useTheme();
  const { top } = useSafeAreaInsets();
  const mapScheme = useMapScheme(mapView);
  if (colors.scheme !== 'dark' || mapScheme === 'dark') return null;
  return <View pointerEvents="none" style={[styles.scrim, { height: top }]} testID="map-status-bar-scrim" />;
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(23, 29, 26, 0.72)' },
});

import { Platform, StyleSheet, View, type ColorValue } from 'react-native';

/** Carries the background of a width-limited footer on to the edges of a wide window, so it does not end as a box. */
export function WideFill({ color }: { color: ColorValue }) {
  // In a browser it would make the page scroll sideways.
  if (Platform.OS === 'web') return null;
  return <View pointerEvents="none" style={[styles.fill, { backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  // Half of any window: the column in the middle takes part of it already.
  fill: { position: 'absolute', top: 0, bottom: 0, left: -1000, right: -1000 },
});

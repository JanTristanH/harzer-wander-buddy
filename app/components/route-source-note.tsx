import React from 'react';
import { Linking, Text } from 'react-native';

import { themedStyles } from '@/hooks/use-theme';
import type { RouteSource } from '@/lib/api';

/** Names OpenStreetMap wherever at least one of the shown routes was calculated with its data. */
export function RouteSourceNote({ sources }: { sources: Iterable<RouteSource | undefined> }) {
  const styles = useStyles();
  if (![...sources].includes('osm')) return null;
  return (
    <Text
      accessibilityRole="link"
      onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => undefined)}
      style={styles.note}>
      Wege: <Text style={styles.link}>© OpenStreetMap-Mitwirkende</Text>
    </Text>
  );
}

const useStyles = themedStyles((colors) => ({
  note: { color: colors.app.textMuted, fontSize: 13, lineHeight: 20 },
  link: { textDecorationLine: 'underline' },
}));

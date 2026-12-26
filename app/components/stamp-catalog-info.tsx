import { themedStyles } from '@/hooks/use-theme';
import React from 'react';
import { Text, View } from 'react-native';
import type { Stampbox } from '@/lib/api';
import { isSpecialStamp, stampThemes, stampThemeLabels } from '@/lib/stamp-catalog';

export function StampCatalogInfo({ stamp }: { stamp: Stampbox }) {
  const styles = useStyles();
  if (!isSpecialStamp(stamp)) return null;
  const themes = stampThemes(stamp);
  return <View style={styles.card}>
    <Text style={styles.title}>Sonderstempel · zählt getrennt von den 222 regulären Stellen</Text>
    {themes.length ? <Text style={styles.body}>{themes.map(key => stampThemeLabels[key] || key).join(' · ')}</Text> : null}
    {stamp.identityStatus === 'unverified' ? <Text style={styles.body}>Die genaue Stempelidentität ist noch ungeklärt.</Text> : null}
    {stamp.locationStatus === 'mobile' ? <Text style={styles.body}>Mobiler Zugstempel, ohne festen Kartenstandort.</Text>
      : stamp.locationStatus === 'unverified' ? <Text style={styles.body}>Standortkoordinaten sind noch nicht bestätigt.</Text> : null}
    {stamp.availability === 'withdrawn' ? <Text style={styles.body}>Laut offizieller Meldung entfallen. Frühere Besuche bleiben erhalten.</Text> : null}
  </View>;
}
const useStyles = themedStyles((colors) => ({
  card: { backgroundColor: colors.fill('#f2edf8'), borderRadius: 14, padding: 14, gap: 8 },
  title: { color: colors.ink('#5b3285'), fontWeight: '700', lineHeight: 21 },
  body: { color: colors.ink('#5f5469'), lineHeight: 21 },
}));

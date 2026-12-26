import Feather from '@expo/vector-icons/Feather';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Text, View } from 'react-native';

import { MotionButton } from '@/components/ui/motion';
import { OnImage, Radii } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { StampBooklet } from '@/lib/api';

export function bookletPercent({ visitedCount, totalCount }: Pick<StampBooklet, 'visitedCount' | 'totalCount'>) {
  return totalCount > 0 ? Math.round((visitedCount / totalCount) * 100) : 0;
}

/** Name, progress and role of a booklet in the colors of the stamp progress card; a button when it can be opened. */
export function StampBookletCard({ booklet, showRole = true, onPress }: {
  booklet: StampBooklet;
  /** Off with a single booklet, where the role means nothing. */
  showRole?: boolean;
  onPress?: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const isPrimary = showRole && booklet.isPrimary;
  const { name, visitedCount, totalCount, firstVisitAt } = booklet;
  const progress = `${visitedCount} von ${totalCount} Stempeln`;
  const since = firstVisitAt
    ? `seit ${new Date(firstVisitAt).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}`
    // Friends' further booklets come without dates.
    : visitedCount ? null : 'noch leer';
  const content = <LinearGradient colors={colors.app.progressGradient} style={styles.card}>
    <View style={styles.row}>
      <Text style={styles.name}>{name}</Text>
      {isPrimary ? <Text style={styles.pill}>Primärheft</Text> : null}
      {onPress ? <Feather color={OnImage} name="chevron-right" size={20} /> : null}
    </View>
    <View style={styles.track}><View style={[styles.bar, { width: `${bookletPercent(booklet)}%` }]} /></View>
    <View style={styles.row}>
      <Text style={[styles.hint, styles.grow]}>{progress}</Text>
      {since ? <Text style={styles.hint}>{since}</Text> : null}
    </View>
  </LinearGradient>;
  if (!onPress) return content;
  return (
    <MotionButton accessibilityLabel={[name, isPrimary && 'Primärheft', progress, since].filter(Boolean).join(', ')}
      accessibilityRole="button" onPress={onPress}>
      {content}
    </MotionButton>
  );
}

const useStyles = themedStyles((colors) => ({
  card: {
    gap: 10, padding: 18, borderWidth: 1, borderColor: 'rgba(0, 0, 0, 0.12)', borderTopColor: 'rgba(255, 255, 255, 0.24)', borderRadius: 24,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flexGrow: 1 },
  name: { flex: 1, minWidth: 120, color: OnImage, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  pill: {
    paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden', borderRadius: Radii.pill,
    backgroundColor: OnImage, color: '#24543c', fontSize: 12, fontWeight: '700',
  },
  track: { height: 8, overflow: 'hidden', borderRadius: Radii.pill, backgroundColor: 'rgba(255, 255, 255, 0.25)' },
  bar: { height: '100%', borderRadius: Radii.pill, backgroundColor: OnImage },
  hint: { color: OnImage, fontSize: 13, lineHeight: 18 },
}));

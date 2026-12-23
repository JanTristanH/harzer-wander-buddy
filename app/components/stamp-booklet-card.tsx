import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { MotionButton } from '@/components/ui/motion';
import { BuddyColors, Radii } from '@/constants/theme';
import type { StampBooklet } from '@/lib/api';

export function bookletPercent({ visitedCount, totalCount }: Pick<StampBooklet, 'visitedCount' | 'totalCount'>) {
  return totalCount > 0 ? Math.round((visitedCount / totalCount) * 100) : 0;
}

/** Name, progress and role of a booklet; a button when it can be opened. */
export function StampBookletCard({ booklet, onPress }: { booklet: StampBooklet; onPress?: () => void }) {
  const { name, isPrimary, visitedCount, totalCount, firstVisitAt } = booklet;
  const progress = `${visitedCount} von ${totalCount} Stempeln`;
  const since = firstVisitAt
    ? `seit ${new Date(firstVisitAt).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}` : 'noch leer';
  const content = <>
    <View style={styles.row}>
      <Text style={styles.name}>{name}</Text>
      {isPrimary ? <Text style={styles.pill}>Primärheft</Text> : null}
      {onPress ? <Feather color={BuddyColors.hint} name="chevron-right" size={20} /> : null}
    </View>
    <View style={styles.track}><View style={[styles.bar, { width: `${bookletPercent(booklet)}%` }]} /></View>
    <View style={styles.row}>
      <Text style={[styles.hint, styles.grow]}>{progress}</Text>
      <Text style={styles.hint}>{since}</Text>
    </View>
  </>;
  const style = [styles.card, isPrimary && styles.primary];
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <MotionButton accessibilityLabel={[name, isPrimary && 'Primärheft', progress, since].filter(Boolean).join(', ')}
      accessibilityRole="button" onPress={onPress} style={style}>
      {content}
    </MotionButton>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10, padding: 18, borderWidth: 1, borderColor: BuddyColors.border, borderRadius: 24, backgroundColor: BuddyColors.card,
  },
  primary: { borderColor: BuddyColors.accent, backgroundColor: BuddyColors.selected },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flexGrow: 1 },
  name: { flex: 1, minWidth: 120, color: BuddyColors.titleText, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  pill: {
    paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden', borderRadius: Radii.pill,
    backgroundColor: BuddyColors.accent, color: BuddyColors.onPrimary, fontSize: 12, fontWeight: '700',
  },
  track: { height: 6, overflow: 'hidden', borderRadius: Radii.pill, backgroundColor: BuddyColors.border },
  bar: { height: '100%', borderRadius: Radii.pill, backgroundColor: BuddyColors.accent },
  hint: { color: BuddyColors.hint, fontSize: 13, lineHeight: 18 },
});

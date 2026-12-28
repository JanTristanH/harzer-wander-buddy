import { IconSwap } from '@/components/ui/feedback';
import { Expandable } from '@/components/ui/motion';
import React, { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { PageButton, PageCard } from '@/components/page-shell';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { ThemeCatalogItem } from '@/lib/api';

export function ThemeBookletsView({ collections, loading = false, error, onStampPress, onRefresh, onBadgePress }: {
  collections: ThemeCatalogItem[]; loading?: boolean; error?: string;
  onStampPress: (id: string) => void; onBadgePress?: (id: string) => void; onRefresh: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [missingOnly, setMissingOnly] = useState(false);
  return <View style={styles.content}>
    <Text style={styles.note}>Deine digitale Sammlung ersetzt den Nachweis im offiziellen Wanderpass und Begleitheft nicht.</Text>
    <PageButton icon="refresh-cw" label="Fortschritt aktualisieren" onPress={onRefresh} />
    {loading ? <Text style={styles.body}>Themenhefte werden geladen …</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {!loading && !error && !collections.length ? <Text style={styles.body}>Es sind noch keine vollständig zugeordneten Themenhefte freigegeben.</Text> : null}
    {collections.map(collection => <PageCard key={collection.ID} style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === collection.ID }} onPress={() => setExpanded(expanded === collection.ID ? null : collection.ID)} style={styles.summary}>
        <View style={styles.summaryText}>
          <Text style={styles.eyebrow}>{collection.kind === 'trail' ? 'Themenweg' : 'Themenheft'} · Ausgabe {collection.edition}</Text>
          <Text style={styles.heading}>{collection.name}</Text>
          <Text style={styles.progress}>{collection.collectedCount} / {collection.expectedStampCount} Stempel gesammelt</Text>
          <View accessible={false} style={styles.track}><View style={[styles.fill, { width: `${Math.min(100, collection.expectedStampCount ? collection.collectedCount / collection.expectedStampCount * 100 : 0)}%` }]} /></View>
          <Text style={styles.body}>{collection.complete ? 'Sammelziel erreicht' : 'Weiter sammeln'}</Text>
        </View>
        <IconSwap color={colors.buddy.icon} name={expanded === collection.ID ? 'chevron-up' : 'chevron-down'} size={22} />
      </Pressable>
      <Expandable open={expanded === collection.ID}><View style={styles.details}>
        {collection.badgeId && onBadgePress ? <Pressable accessibilityRole="button" onPress={() => onBadgePress(collection.badgeId!)}><Text style={styles.link}>Abzeichen im Album ansehen</Text></Pressable> : null}
        {collection.rulesNote ? <Text style={styles.body}>{collection.rulesNote}</Text> : null}
        <Text style={styles.body}>Pflichtstempel: {collection.requiredCollected} / {collection.requiredCount}</Text>
        {collection.minimumOptionalCount > 0 ? <Text style={styles.body}>Wahlstempel: {Math.min(collection.optionalCollected, collection.minimumOptionalCount)} / {collection.minimumOptionalCount}</Text> : null}
        {collection.regularVisitTarget > 0 ? <Text style={styles.body}>Reguläre HWN-Stempel: {collection.regularVisited} / {collection.regularVisitTarget}</Text> : null}
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: missingOnly }} onPress={() => setMissingOnly(value => !value)} style={[styles.filter, missingOnly && styles.filterActive]}>
          <IconSwap color={colors.buddy.icon} name={missingOnly ? 'check-square' : 'square'} size={18} />
          <Text style={styles.filterLabel}>Nur fehlende Stempel</Text>
        </Pressable>
        {collection.stamps.filter(stamp => !missingOnly || !stamp.visited).map(stamp => <Pressable key={stamp.stampId} accessibilityRole="button" onPress={() => onStampPress(stamp.stampId)} style={styles.stamp}>
          <Text style={styles.stampName}>{stamp.visited ? '✓' : '○'} {stamp.number} · {stamp.name}</Text>
          <Text style={styles.note}>{stamp.stampType === 'special' ? 'Sonderstempel' : 'HWN-Stempel'} · {stamp.required ? 'Pflicht' : 'Wahl'}</Text>
        </Pressable>)}
        {missingOnly && collection.stamps.every(stamp => stamp.visited) ? <Text style={styles.body}>Alle zugeordneten Stempel gesammelt.</Text> : null}
        <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(collection.sourceUrl).catch(() => {}); }}><Text style={styles.link}>Offizielle Quelle und Bedingungen</Text></Pressable>
      </View></Expandable>
    </PageCard>)}
  </View>;
}
const useStyles = themedStyles((colors) => ({
  content: { gap: 16 },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: colors.buddy.titleText },
  eyebrow: { color: colors.buddy.eyebrow, fontSize: 11, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase' },
  body: { fontSize: 14, lineHeight: 21, color: colors.buddy.body },
  note: { fontSize: 13, lineHeight: 20, color: colors.buddy.hint },
  card: { gap: 0 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  summaryText: { flex: 1, gap: 6 },
  details: { gap: 14, marginTop: 18 },
  progress: { fontSize: 15, fontWeight: '700', color: colors.buddy.icon },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.fill('#dce1d4'), overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.buddy.accent },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderRadius: 16, paddingHorizontal: 14, backgroundColor: colors.buddy.tile, borderWidth: 2, borderColor: colors.buddy.border },
  filterActive: { backgroundColor: colors.buddy.selected, borderColor: colors.buddy.accent },
  filterLabel: { color: colors.buddy.icon, fontSize: 14, fontWeight: '600' },
  stamp: { borderTopWidth: 1, borderTopColor: colors.buddy.border, paddingVertical: 10, gap: 4 },
  stampName: { fontSize: 14, color: colors.buddy.titleText, fontWeight: '600' },
  link: { color: colors.buddy.link, textDecorationLine: 'underline', fontSize: 14, lineHeight: 20, paddingVertical: 14 },
  error: { color: colors.buddy.error, fontSize: 14, lineHeight: 21 },
}));

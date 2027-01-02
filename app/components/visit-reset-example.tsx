import Feather from '@expo/vector-icons/Feather';
import { Text, useWindowDimensions, View } from 'react-native';

import { Radii } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

/** Shows new hikers where a visit is deleted, with the controls as they look in the stamp detail. */
export function VisitResetExample() {
  const colors = useTheme();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.card}>
      <Text style={styles.step}>1. Öffne die Stempelstelle und tippe oben im Bild auf „Besucht“.</Text>
      <View accessibilityElementsHidden aria-hidden importantForAccessibility="no-hide-descendants" style={styles.picture}>
        <View style={styles.badge}>
          <Feather color={colors.app.primary} name="check" size={12} />
          <Text style={styles.badgeLabel}>Besucht</Text>
          <Feather color={colors.app.primary} name="chevron-right" size={14} />
        </View>
      </View>
      <Text style={styles.step}>2. Tippe neben dem falschen Besuch auf „Löschen“.</Text>
      <View accessibilityElementsHidden aria-hidden importantForAccessibility="no-hide-descendants"
        style={[styles.picture, styles.visit, fontScale >= 1.5 && styles.visitLargeText]}>
        <Text style={styles.date}>12. Mai 2026</Text>
        <View style={styles.remove}>
          <Feather color={colors.buddy.error} name="trash-2" size={15} />
          <Text style={styles.removeLabel}>Löschen</Text>
        </View>
      </View>
      <Text style={styles.hint}>Ist kein Besuch mehr eingetragen, ist die Stelle wieder unbesucht.</Text>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  card: { gap: 12, padding: 20, borderRadius: 24, backgroundColor: colors.buddy.card },
  step: { color: colors.buddy.titleText, fontSize: 14, lineHeight: 21 },
  picture: { padding: 12, borderRadius: Radii.card, backgroundColor: colors.buddy.selected },
  badge: {
    alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 12, backgroundColor: colors.app.surface,
  },
  badgeLabel: { flexShrink: 1, color: colors.app.primary, fontSize: 12 },
  visit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  visitLargeText: { flexDirection: 'column', alignItems: 'flex-start' },
  date: { flexShrink: 1, color: colors.buddy.titleText, fontSize: 13 },
  remove: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 12, backgroundColor: colors.app.surface,
  },
  removeLabel: { flexShrink: 1, color: colors.buddy.error, fontSize: 12, fontWeight: '600' },
  hint: { color: colors.buddy.body, fontSize: 13, lineHeight: 20 },
}));

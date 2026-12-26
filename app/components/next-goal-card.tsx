import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Text, View } from 'react-native';

import { BadgeArtwork } from '@/components/badge-artwork';
import { HERO_DOTS_SPACE } from '@/components/hero-carousel';
import { MotionButton } from '@/components/ui/motion';
import { Layout, Radii } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { NextGoal } from '@/lib/next-goal';

const stampCount = (count: number) => `${count} Stempel`;

/** Points to the badge that needs the fewest further stamps. */
export function NextGoalCard({ next, isComplete, onShowMap, onOpenAlbum }: {
  /** Null while the goal is loading. */
  next: NextGoal | null;
  isComplete: boolean;
  onShowMap: (goalId: string) => void;
  onOpenAlbum: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  if (isComplete) {
    return (
      <MotionButton accessibilityRole="button" onPress={onOpenAlbum} style={styles.card} testID="next-goal-card">
        <Text style={styles.eyebrow}>Sammelziele</Text>
        <Text style={styles.title}>Alle Abzeichen erreicht</Text>
        <Text style={styles.hint}>Was für eine Sammlung! Jedes digitale Abzeichen gehört dir.</Text>
        <Text style={styles.action}>Sammlung ansehen →</Text>
      </MotionButton>
    );
  }
  if (!next) return <View accessible accessibilityLabel="Sammelziel wird geladen" style={styles.card} testID="next-goal-loading" />;

  const { goal, remaining, total } = next;
  const collected = total - remaining;
  return (
    <View style={styles.slide} testID="next-goal-card">
      <MotionButton
        accessibilityLabel={`Nächstes Sammelziel: ${goal.name}. ${collected} von ${stampCount(total)}, noch ${remaining}. Alle Abzeichen ansehen`}
        accessibilityRole="button"
        onPress={onOpenAlbum}
        style={styles.card}>
        <View style={styles.row}>
          <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden>
            <BadgeArtwork entry={goal} locked size={56} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.eyebrow}>Nächstes Sammelziel</Text>
            <Text numberOfLines={2} style={styles.title}>{collected ? goal.name : 'Dein erster Stempel wartet'}</Text>
          </View>
        </View>
        <View style={styles.footer}>
          <View style={styles.progressRow}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${(collected / total) * 100}%` }]} />
            </View>
            <Text style={styles.count}>{collected ? `Noch ${stampCount(remaining)}` : `${stampCount(total)} bis ${goal.name}`}</Text>
          </View>
          <Text style={styles.action}>Alle Abzeichen ansehen →</Text>
        </View>
      </MotionButton>
      {/* Beside the card button, not inside it: nested buttons are invalid on the web. */}
      <MotionButton
        accessibilityLabel="Fehlende Stempel auf der Karte zeigen"
        accessibilityRole="button"
        onPress={() => onShowMap(goal.id)}
        style={styles.map}>
        <Feather color={colors.buddy.onSecondary} name="map" size={18} />
      </MotionButton>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  slide: { flexGrow: 1 },
  card: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 16,
    paddingBottom: HERO_DOTS_SPACE,
    gap: 8,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: colors.buddy.border,
    // Opaque, so the card below does not shine through.
    backgroundColor: colors.app.surface,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  copy: { flex: 1, gap: 2 },
  eyebrow: { color: colors.buddy.eyebrow, fontSize: 12, lineHeight: 16, letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: colors.buddy.titleText, fontSize: 18, lineHeight: 22, fontWeight: '700' },
  footer: { minHeight: Layout.touchTarget, justifyContent: 'center', gap: 6, paddingRight: Layout.touchTarget + 12 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, minWidth: 32, height: 8, borderRadius: Radii.pill, backgroundColor: colors.buddy.illustration, overflow: 'hidden' },
  fill: { height: 8, borderRadius: Radii.pill, backgroundColor: colors.buddy.primary },
  count: { flexShrink: 1, color: colors.buddy.titleText, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  hint: { color: colors.buddy.body, fontSize: 14, lineHeight: 20 },
  action: { color: colors.buddy.body, fontSize: 12, lineHeight: 16 },
  map: {
    position: 'absolute',
    bottom: HERO_DOTS_SPACE,
    right: 16,
    width: Layout.touchTarget,
    height: Layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.pill,
    backgroundColor: colors.buddy.secondary,
  },
}));

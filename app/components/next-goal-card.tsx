import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BadgeArtwork } from '@/components/badge-artwork';
import { MotionButton } from '@/components/ui/motion';
import { BuddyColors, Layout, Radii } from '@/constants/theme';
import type { NextGoal } from '@/lib/next-goal';

const stampCount = (count: number) => `${count} Stempel`;

function GoalButton({ label, icon, secondary = false, onPress }: {
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  secondary?: boolean;
  onPress: () => void;
}) {
  const color = secondary ? BuddyColors.onSecondary : BuddyColors.onPrimary;
  return (
    <MotionButton accessibilityRole="button" onPress={onPress} style={[styles.button, secondary && styles.buttonSecondary]}>
      <Feather color={color} name={icon} size={16} />
      <Text style={[styles.buttonLabel, { color }]}>{label}</Text>
    </MotionButton>
  );
}

/** Points to the badge that needs the fewest further stamps and to a place that counts towards it. */
export function NextGoalCard({ next, isLoading, isComplete, onShowList, onShowMap, onOpenStamp, onOpenAlbum }: {
  next: NextGoal | null;
  isLoading: boolean;
  isComplete: boolean;
  onShowList: (goalId: string) => void;
  onShowMap: (goalId: string) => void;
  onOpenStamp: (stampId: string) => void;
  onOpenAlbum: () => void;
}) {
  if (isComplete) {
    return (
      <View style={styles.card} testID="next-goal-card">
        <Text style={styles.eyebrow}>Sammelziele</Text>
        <Text style={styles.title}>Alle Abzeichen erreicht</Text>
        <Text style={styles.body}>Was für eine Sammlung! Jedes digitale Abzeichen gehört dir.</Text>
        <GoalButton label="Sammlung ansehen" icon="award" onPress={onOpenAlbum} />
      </View>
    );
  }
  if (!next) {
    // Keeps the space of the card, so the list does not jump once the goal is known.
    return isLoading ? <View accessible accessibilityLabel="Sammelziel wird geladen" style={[styles.card, styles.loading]} testID="next-goal-loading" /> : null;
  }

  const { goal, nearest, remaining, total } = next;
  const collected = total - remaining;
  return (
    <View style={styles.card} testID="next-goal-card">
      <View style={styles.row}>
        <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden>
          <BadgeArtwork entry={goal} locked size={56} />
        </View>
        <View
          accessible
          accessibilityLabel={`Nächstes Sammelziel: ${goal.name}. ${collected} von ${stampCount(total)}, noch ${remaining}.`}
          style={styles.copy}>
          <Text style={styles.eyebrow}>Nächstes Sammelziel</Text>
          <Text style={styles.title}>{collected ? goal.name : 'Dein erster Stempel wartet'}</Text>
          <View style={styles.progressRow}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${(collected / total) * 100}%` }]} />
            </View>
            <Text style={styles.count}>{collected ? `Noch ${stampCount(remaining)}` : `${stampCount(total)} bis ${goal.name}`}</Text>
          </View>
        </View>
      </View>
      {nearest ? (
        <MotionButton
          accessibilityLabel={`${nearest.stamp.name} öffnen, nächster passender Stempel, ${formatKm(nearest.distanceKm)} Luftlinie`}
          accessibilityRole="button"
          onPress={() => onOpenStamp(nearest.stamp.ID)}
          style={styles.nearest}
          testID="next-goal-nearest">
          <Feather color={BuddyColors.icon} name="map-pin" size={16} />
          <Text numberOfLines={2} style={styles.nearestLabel}>{nearest.stamp.name}</Text>
          <Text style={styles.nearestDistance}>{formatKm(nearest.distanceKm)} Luftlinie</Text>
          <Feather color={BuddyColors.icon} name="chevron-right" size={18} />
        </MotionButton>
      ) : null}
      <View style={styles.actions}>
        <GoalButton label="Fehlende zeigen" icon="list" onPress={() => onShowList(goal.id)} />
        <GoalButton label="Karte" icon="map" secondary onPress={() => onShowMap(goal.id)} />
      </View>
    </View>
  );
}

function formatKm(distanceKm: number) {
  return `${distanceKm.toFixed(1).replace('.', ',')} km`;
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    gap: 12,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: BuddyColors.border,
    backgroundColor: BuddyColors.card,
  },
  loading: { height: 202 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  copy: { flex: 1, gap: 2 },
  eyebrow: { color: BuddyColors.eyebrow, fontSize: 12, lineHeight: 16, letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: BuddyColors.titleText, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  body: { color: BuddyColors.body, fontSize: 14, lineHeight: 20 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  track: { flex: 1, height: 8, borderRadius: Radii.pill, backgroundColor: BuddyColors.illustration, overflow: 'hidden' },
  fill: { height: 8, borderRadius: Radii.pill, backgroundColor: BuddyColors.primary },
  count: { color: BuddyColors.titleText, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  nearest: {
    minHeight: Layout.touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.sm,
    backgroundColor: BuddyColors.selected,
  },
  nearestLabel: { flex: 1, color: BuddyColors.titleText, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  nearestDistance: { color: BuddyColors.body, fontSize: 12, lineHeight: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  button: {
    flexGrow: 1,
    minHeight: Layout.touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: BuddyColors.primary,
  },
  buttonSecondary: { backgroundColor: BuddyColors.secondary },
  buttonLabel: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
});

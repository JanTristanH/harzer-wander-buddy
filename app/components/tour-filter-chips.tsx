import { Pressable, StyleSheet, Text, View } from 'react-native';

import { filterFeedback, StampFilterScroll } from '@/components/stamp-catalog-filters';
import { BuddyColors, Design } from '@/constants/theme';
import { useReduceMotion } from '@/hooks/use-reduce-motion';
import { TOUR_DURATION_FILTERS, type TourFilters } from '@/lib/tour-filters';

/** Toggle chips below the tour tabs; they look and behave like the filters of the stamp list. */
export function TourFilterChips({ bleed, filters, onChange }: {
  bleed: number;
  filters: TourFilters;
  /** Receives an updater, so two quick taps never overwrite each other. */
  onChange: (update: (current: TourFilters) => TourFilters) => void;
}) {
  const reducedMotion = useReduceMotion();

  function chip(key: string, label: string, accessibilityLabel: string, selected: boolean, toggle: (current: TourFilters) => TourFilters) {
    return (
      <Pressable
        key={key}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        aria-pressed={selected}
        onPress={() => onChange(toggle)}
        style={({ pressed }) => [styles.chip, selected && styles.chipActive, filterFeedback(pressed, reducedMotion)]}>
        <Text style={[styles.label, selected && styles.labelActive]}>{label}</Text>
      </Pressable>
    );
  }

  return (
    <View accessibilityLabel="Touren eingrenzen" role="group">
      <StampFilterScroll bleed={bleed} surface={BuddyColors.gradient[0]}>
        {chip('new-stamps', 'Neue Stempel', 'Neue Stempel für mich', filters.newStampsOnly, (current) => ({
          ...current,
          newStampsOnly: !current.newStampsOnly,
        }))}
        {TOUR_DURATION_FILTERS.map(({ key, label, accessibilityLabel }) =>
          chip(key, label, accessibilityLabel, filters.duration === key, (current) => ({
            ...current,
            duration: current.duration === key ? null : key,
          }))
        )}
      </StampFilterScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: Design.touch,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Design.color.surface,
  },
  chipActive: { backgroundColor: Design.color.brand },
  label: { color: Design.color.ink, fontSize: 14, lineHeight: 16, fontWeight: '600' },
  labelActive: { color: Design.color.canvas },
});

import Feather from '@expo/vector-icons/Feather';
import { Pressable, Text, View } from 'react-native';

import { filterFeedback, StampFilterScroll } from '@/components/stamp-catalog-filters';
import { Design } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useReduceMotion } from '@/hooks/use-reduce-motion';
import { TOUR_DURATION_FILTERS, type TourFilters } from '@/lib/tour-filters';

/** Toggle chips that refine the tour tabs above them, so they are smaller, outlined and never solid green. */
export function TourFilterChips({ bleed, filters, onChange }: {
  bleed: number;
  filters: TourFilters;
  /** Receives an updater, so two quick taps never overwrite each other. */
  onChange: (update: (current: TourFilters) => TourFilters) => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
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
        style={({ pressed }) => [styles.touchArea, filterFeedback(pressed, reducedMotion)]}>
        <View style={[styles.chip, selected && styles.chipActive]}>
          {selected ? <Feather color={colors.buddy.accent} name="check" size={14} /> : null}
          <Text style={[styles.label, selected && styles.labelActive]}>{label}</Text>
        </View>
      </Pressable>
    );
  }

  return (
    <View accessibilityLabel="Touren eingrenzen" role="group" style={styles.group}>
      <StampFilterScroll bleed={bleed} surface={colors.buddy.gradient[0]}>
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

const useStyles = themedStyles((colors) => ({
  // The chips are lower than their touch area; pull the row closer so the gaps look even.
  group: { marginVertical: -8 },
  touchArea: { minHeight: Design.touch, justifyContent: 'center' },
  chip: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
  },
  chipActive: { backgroundColor: colors.buddy.selected, borderColor: colors.buddy.accent },
  label: { color: colors.buddy.body, fontSize: 12, lineHeight: 16 },
  labelActive: { color: colors.buddy.titleText, fontWeight: '700' },
}));

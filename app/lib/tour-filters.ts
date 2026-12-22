export type TourDurationFilter = 'short' | 'medium' | 'long';

export type TourFilters = {
  duration: TourDurationFilter | null;
  newStampsOnly: boolean;
};

export const NO_TOUR_FILTERS: TourFilters = { duration: null, newStampsOnly: false };

export const TOUR_DURATION_FILTERS: { key: TourDurationFilter; label: string; accessibilityLabel: string }[] = [
  { key: 'short', label: 'Bis 2 Std.', accessibilityLabel: 'Dauer bis 2 Stunden' },
  { key: 'medium', label: '2–4 Std.', accessibilityLabel: 'Dauer 2 bis 4 Stunden' },
  { key: 'long', label: 'Über 4 Std.', accessibilityLabel: 'Dauer über 4 Stunden' },
];

function durationFilterOf(durationSeconds: number | null | undefined): TourDurationFilter | null {
  if (durationSeconds == null || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  // Whole minutes, as on the cards: a tour shown as "2:00 h" belongs to "Bis 2 Std.".
  const minutes = Math.round(durationSeconds / 60);
  if (minutes <= 120) return 'short';
  return minutes <= 240 ? 'medium' : 'long';
}

export function hasTourFilters(filters: TourFilters) {
  return filters.newStampsOnly || filters.duration !== null;
}

/** Works for saved tours and Buddy's suggestions; unknown values never match an active filter. */
export function matchesTourFilters(
  tour: { duration: number | null; newStampCountForUser: number | null },
  filters: TourFilters
) {
  if (filters.newStampsOnly && !((tour.newStampCountForUser ?? 0) > 0)) return false;
  return filters.duration === null || durationFilterOf(tour.duration) === filters.duration;
}

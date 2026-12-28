/** Elevation totals of whole tours, which may miss legs without elevation data. */
import type { TourPathEntry } from '@/lib/api';
import { formatElevation } from '@/lib/tour-leg-format';

export function isDriveTravelMode(travelMode?: string) {
  return /drive|car|motor|vehicle|auto/i.test(travelMode ?? '');
}

/** Same rule as the backend's tour-elevation.js, for responses that carry the whole path. */
export function isTourElevationIncomplete(
  totals: { totalElevationGain: number | null; totalElevationLoss: number | null },
  path: TourPathEntry[]
) {
  const walks = path.flatMap(({ travelTime }) =>
    travelTime && !isDriveTravelMode(travelTime.travelMode) ? [travelTime] : []);
  return ([['totalElevationGain', 'elevationGain'], ['totalElevationLoss', 'elevationLoss']] as const)
    .some(([total, field]) => {
      if (walks.some((leg) => typeof leg[field] !== 'number')) return true;
      // Elevation added to a leg later does not change the saved totals. Recalculated tours
      // drop the decimals of each leg, hence the tolerance of 1 m per leg.
      const stored = totals[total];
      return stored !== null
        && walks.reduce((sum, leg) => sum + (leg[field] ?? 0), 0) - stored > walks.length;
    });
}

export type TourElevation = {
  totalElevationGain?: number | null;
  totalElevationLoss?: number | null;
  /** Some walking legs have no elevation data, so the totals are lower bounds. */
  elevationIncomplete?: boolean;
};

/**
 * Elevation of a whole tour, "mind. ↑320 m • ↓300 m" when parts of it are unknown.
 * Null when nothing is known; an incomplete 0 m (as older backends report it) says nothing either.
 */
export function formatTourElevation(tour: TourElevation, separator = ' • ') {
  const { totalElevationGain: gain = null, totalElevationLoss: loss = null, elevationIncomplete } = tour;
  if (elevationIncomplete && !gain && !loss) return null;

  const parts = [
    gain === null ? null : `↑${formatElevation(gain)}`,
    loss === null ? null : `↓${formatElevation(loss)}`,
  ].filter(Boolean);
  if (!parts.length) return null;
  return `${elevationIncomplete ? 'mind. ' : ''}${parts.join(separator)}`;
}

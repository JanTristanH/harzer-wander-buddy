/**
 * Formatting for tour legs, shared by the tour editor and the tour view so
 * both show identical values for the same leg.
 */
export type RouteLegMetrics = {
  durationSeconds?: number | null;
  distanceMeters?: number | null;
  elevationGain?: number | null;
  elevationLoss?: number | null;
};

export function formatDistance(distanceMeters: number | null) {
  if (distanceMeters === null || !Number.isFinite(distanceMeters)) {
    return '-- km';
  }

  return `${(distanceMeters / 1000).toFixed(1).replace('.', ',')} km`;
}

export function formatDuration(durationSeconds: number | null) {
  if (durationSeconds === null || !Number.isFinite(durationSeconds)) {
    return '--:-- h';
  }

  const totalMinutes = Math.max(1, Math.round(durationSeconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) {
    return `${minutes} min`;
  }

  return `${hours}:${String(minutes).padStart(2, '0')} h`;
}

export function formatElevation(value: number | null) {
  if (value === null || !Number.isFinite(value)) {
    return '-- m';
  }

  return `${Math.round(value)} m`;
}

/** Duration, distance and elevation of one leg; unknown values show as dashes. */
export function formatRouteLeg(leg: RouteLegMetrics | null | undefined) {
  return [
    formatDuration(leg?.durationSeconds ?? null),
    formatDistance(leg?.distanceMeters ?? null),
    `↑${formatElevation(leg?.elevationGain ?? null)}`,
    `↓${formatElevation(leg?.elevationLoss ?? null)}`,
  ].join(' • ');
}

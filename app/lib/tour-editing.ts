import type { RouteCoordinate } from '@/lib/tour-route';

/** Straight-line distance in kilometres. */
export function straightLineKm(from: RouteCoordinate, to: RouteCoordinate) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((to.latitude - from.latitude) * rad) / 2) ** 2 +
    Math.cos(from.latitude * rad) * Math.cos(to.latitude * rad) *
      Math.sin(((to.longitude - from.longitude) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** A round trip returns to its start after at least one other stop. */
export function isRoundTrip(stopIds: string[]) {
  return stopIds.length > 2 && stopIds[0].toLowerCase() === stopIds[stopIds.length - 1].toLowerCase();
}

export type TourInsertion = {
  /** Position a new stop takes by default. */
  index: number;
  /** Shorter position between two existing stops, when it differs from the default. */
  betweenIndex: number | null;
};

/**
 * Where a new stop belongs. An open tour continues at its end and offers the gap that
 * costs less distance; a round trip keeps its return, so the best gap is the default.
 * Stops without coordinates are never used to estimate a gap.
 */
export function planTourInsertion(
  stopIds: string[],
  coordinates: (RouteCoordinate | null)[],
  point: RouteCoordinate
): TourInsertion {
  let bestIndex: number | null = null;
  let bestDetour = Infinity;
  for (let index = 1; index < stopIds.length; index += 1) {
    const from = coordinates[index - 1];
    const to = coordinates[index];
    if (!from || !to) continue;
    const detour = straightLineKm(from, point) + straightLineKm(point, to) - straightLineKm(from, to);
    if (detour < bestDetour) {
      bestDetour = detour;
      bestIndex = index;
    }
  }

  if (isRoundTrip(stopIds)) return { index: bestIndex ?? stopIds.length - 1, betweenIndex: null };

  const last = coordinates[coordinates.length - 1];
  const appendCost = last ? straightLineKm(last, point) : Infinity;
  return {
    index: stopIds.length,
    betweenIndex: bestIndex !== null && bestDetour < appendCost ? bestIndex : null,
  };
}

export function insertStop(stopIds: string[], index: number, id: string) {
  return [...stopIds.slice(0, index), id, ...stopIds.slice(index)];
}

/** Closest candidates around a point, nearest first. */
export function nearestStops<T extends RouteCoordinate & { ID: string }>(
  candidates: T[],
  anchor: RouteCoordinate,
  excludedIds: string[],
  { limit = 5, maxKm = 10 }: { limit?: number; maxKm?: number } = {}
): (T & { distanceKm: number })[] {
  const excluded = new Set(excludedIds.map((id) => id.toLowerCase()));
  return candidates
    .filter((candidate) => !excluded.has(candidate.ID.toLowerCase()))
    .map((candidate) => ({ ...candidate, distanceKm: straightLineKm(anchor, candidate) }))
    .filter((candidate) => candidate.distanceKm <= maxKm)
    .sort((left, right) => left.distanceKm - right.distanceKm)
    .slice(0, limit);
}

/** Name for a tour the user did not name; null while there is no route yet. */
export function suggestTourName(stopIds: string[], names: string[]) {
  if (stopIds.length < 2 || !names.length) return null;
  const name = isRoundTrip(stopIds) || names.length < 2
    ? `Runde bei ${names[0]}`
    : `${names[0]} – ${names[names.length - 1]}`;
  return name.slice(0, 120);
}

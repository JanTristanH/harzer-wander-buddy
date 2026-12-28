import { placeName } from '@/lib/tour-automation';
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

export type TourStop = { ID: string; name: string; kind: string };

const TOUR_NAME_LENGTH = 60;

/** Many parking spots are only called "Parkplatz für 91, 114"; a few start with their town. */
function parkingTown(name: string) {
  const town = name.split(' -')[0].replace(/\s*\([^)]*\)?$/, '').trim();
  return /\d|park|^start/i.test(town) ? '' : town;
}

/** Drops additions first, then whole words. */
function shortenPlace(place: string, limit: number) {
  if (place.length <= limit) return place;
  const withoutAddition = place.split(',')[0].trim();
  if (withoutAddition.length <= limit) return withoutAddition;
  const cut = withoutAddition.slice(0, limit - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > limit / 2 ? lastSpace : undefined).trimEnd()}…`;
}

/**
 * Name for a tour the user did not name, built from the first and last stamp like the names of
 * the tour automation. Null while no stop has a usable name.
 */
export function suggestTourName(stopIds: string[], stops: (TourStop | null)[]) {
  const namesOf = (parking: boolean) => [...new Set(stops.flatMap((stop) => {
    // Places without a name of their own carry their ID.
    if (!stop || stop.name === stop.ID || (stop.kind === 'parking') !== parking) return [];
    const name = parking ? parkingTown(stop.name) : placeName(stop.name).replace(/\s*\([^)]*\)$/, '').trim();
    return name ? [name] : [];
  }))];

  const stamps = namesOf(false);
  const places = stamps.length ? stamps : namesOf(true);
  if (!places.length) return null;

  const loop = isRoundTrip(stopIds);
  if (places.length === 1) {
    const prefix = loop ? 'Rundtour · ' : 'Tour · ';
    return prefix + shortenPlace(places[0], TOUR_NAME_LENGTH - prefix.length);
  }
  const prefix = loop ? 'Rundtour · ' : '';
  const first = places[0];
  const last = places[places.length - 1];
  const available = TOUR_NAME_LENGTH - prefix.length - 3;
  const half = Math.floor(available / 2);
  return `${prefix}${shortenPlace(first, Math.max(half, available - last.length))} – ${shortenPlace(last, Math.max(half, available - first.length))}`;
}

/**
 * A parking spot added as the last stop is usually where the car stands, so it can be the
 * start as well. Unknown first stops are not asked about.
 */
export function canOfferParkingAsStart(stops: ({ kind: string } | null)[], point: { kind: string }, index: number) {
  return point.kind === 'parking' &&
    stops.length > 0 &&
    index === stops.length &&
    stops[0] !== null &&
    stops[0].kind !== 'parking';
}

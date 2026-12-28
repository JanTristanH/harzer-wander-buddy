import type { PointOfInterest } from '@/lib/api';
import { isSpecialStamp } from '@/lib/stamp-catalog';

type Coordinate = { latitude: number; longitude: number };
export type LocatedPoint = PointOfInterest & Coordinate;

export type ParkingSuggestion = {
  point: LocatedPoint;
  nearestStamp: LocatedPoint | null;
  stampKm: number;
  distanceKm: number | null;
};

function straightLineKm(from: Coordinate, to: Coordinate) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const a =
    Math.sin(toRad(to.latitude - from.latitude) / 2) ** 2 +
    Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) *
      Math.sin(toRad(to.longitude - from.longitude) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const isLocated = (point: PointOfInterest): point is LocatedPoint =>
  Number.isFinite(point.latitude) && Number.isFinite(point.longitude);

/** Stamps 1 to 222 with a position; the parking spots are named after them. */
export function regularStampPoints(points: PointOfInterest[]) {
  return points.filter(isLocated).filter((point) =>
    point.poiType === 'stamp' && !isSpecialStamp({ number: point.stampNumber ?? '' }));
}

// Chord length on the unit sphere increases with great-circle distance.
// Project each point once so the inner loop only needs arithmetic.
function unitVector(point: Coordinate) {
  const lat = point.latitude * Math.PI / 180;
  const lon = point.longitude * Math.PI / 180;
  const radius = Math.cos(lat);
  return { x: radius * Math.cos(lon), y: radius * Math.sin(lon), z: Math.sin(lat) };
}

/**
 * Parking spots by straight-line distance, or by the number of their nearest stamp
 * while the position is unknown. Many spots share a name like "Parkplatz", so the
 * nearest regular stamp tells them apart.
 */
export function buildParkingSuggestions(points: PointOfInterest[], origin: Coordinate | null): ParkingSuggestion[] {
  const tieTolerance = 1e-14;
  const stamps = regularStampPoints(points).map(stamp => ({ stamp, vector: unitVector(stamp) }));
  return points
    .filter(isLocated)
    .filter((point) => point.poiType === 'parking')
    .map((point) => {
      const position = unitVector(point);
      let nearestStamp: LocatedPoint | null = null;
      let best = Infinity;
      for (const { stamp, vector: { x, y, z } } of stamps) {
        const squared = (position.x - x) ** 2 + (position.y - y) ** 2 + (position.z - z) ** 2;
        if (squared > best + tieTolerance) continue;
        // Resolve near ties with the original metric, keeping the first exact match.
        const closer = nearestStamp && squared >= best - tieTolerance
          ? straightLineKm(point, stamp) < straightLineKm(point, nearestStamp)
          : squared < best;
        if (closer) {
          nearestStamp = stamp;
          best = squared;
        }
      }
      const stampKm = nearestStamp ? straightLineKm(point, nearestStamp) : Infinity;
      return { point, nearestStamp, stampKm, distanceKm: origin ? straightLineKm(origin, point) : null };
    })
    .sort((left, right) =>
      left.distanceKm !== null && right.distanceKm !== null
        ? left.distanceKm - right.distanceKm
        : Number(left.nearestStamp?.stampNumber ?? Infinity) - Number(right.nearestStamp?.stampNumber ?? Infinity) ||
          left.stampKm - right.stampKm);
}

/** Matches the name of the parking spot, or the name or exact number of its nearest stamp. */
export function filterParkingSuggestions(suggestions: ParkingSuggestion[], search: string) {
  const query = search.trim().toLocaleLowerCase('de');
  if (!query) return suggestions;
  return suggestions.filter(({ point, nearestStamp }) =>
    point.name.toLocaleLowerCase('de').includes(query) ||
    nearestStamp?.stampNumber === query ||
    nearestStamp?.name.toLocaleLowerCase('de').includes(query));
}

function formatStraightLine(km: number) {
  return km < 1 ? `${Math.round(km * 1000)} m Luftlinie` : `${km.toFixed(1).replace('.', ',')} km Luftlinie`;
}

/** Says how far away the spot is; without a position, how far it is from its nearest stamp. */
export function describeParkingLocation({ nearestStamp, stampKm, distanceKm }: ParkingSuggestion) {
  const stamp = nearestStamp && `Nächster Stempel: ${nearestStamp.stampNumber} ${nearestStamp.name}`;
  if (distanceKm !== null) return [formatStraightLine(distanceKm), stamp].filter(Boolean).join(' · ');
  return stamp ? `${stamp}, ${formatStraightLine(stampKm)}` : '';
}

/** Screen reader label of a parking spot in the list and on the map. */
export function parkingLabel(suggestion: ParkingSuggestion) {
  return [suggestion.point.name, describeParkingLocation(suggestion)].filter(Boolean).join(', ');
}

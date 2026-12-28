import type { Stampbox } from './api';
import { haversineDistanceKm } from './distance';
import { isSpecialStamp } from './stamp-catalog';

export type LocatedStamp = Stampbox & { latitude: number; longitude: number };

export function destinations(stamps: Stampbox[]) {
  return stamps.filter((stamp): stamp is LocatedStamp =>
    !isSpecialStamp(stamp) && Number.isFinite(stamp.latitude) && Number.isFinite(stamp.longitude));
}

export function nearestStop(start: LocatedStamp, stamps: LocatedStamp[]) {
  let nearest: LocatedStamp | undefined;
  let distance = Infinity;
  for (const stamp of stamps) {
    if (stamp.ID === start.ID || stamp.hasVisited) continue;
    const km = haversineDistanceKm(start, stamp);
    if (km !== null && km < distance) {
      nearest = stamp;
      distance = km;
    }
  }
  return nearest && { stamp: nearest, distance };
}

export function tomorrow(now: Date) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
}

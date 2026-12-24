import type { MapData, ProfileOverviewData, StampDetailData, VisitStamping } from '@/lib/api';

const NEARBY_LIMIT = 3;

type Position = { ID: string; latitude?: number; longitude?: number };

function straightLineKm(from: Position, to: Position) {
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const lat1 = toRadians(from.latitude!);
  const lat2 = toRadians(to.latitude!);
  const a = Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(toRadians(to.longitude! - from.longitude!) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function hasPosition(value: Position) {
  return Number.isFinite(value.latitude) && Number.isFinite(value.longitude);
}

function nearest<T extends Position>(origin: Position, candidates: readonly T[]) {
  if (!hasPosition(origin)) return [];
  return candidates
    .filter((candidate) => candidate.ID !== origin.ID && hasPosition(candidate))
    .map((item) => ({ item, metrics: {
      distanceKm: straightLineKm(origin, item),
      durationMinutes: null, elevationGainMeters: null, elevationLossMeters: null, isStraightLine: true,
    } }))
    .sort((a, b) => a.metrics.distanceKm - b.metrics.distanceKm)
    .slice(0, NEARBY_LIMIT);
}

/** Neighbours by straight line, for places whose details were never loaded on this device. */
export function nearbyFromCatalog(origin: Position, catalog?: MapData): Pick<StampDetailData, 'nearbyStamps' | 'nearbyParking'> {
  return {
    nearbyStamps: nearest(origin, catalog?.stamps ?? []).map(({ item, metrics }) => ({
      ID: item.ID, number: item.number, name: item.name,
      heroImageUrl: item.heroImageUrl || item.image, imageCaption: item.imageCaption,
      activeNotices: item.activeNotices, ...metrics,
    })),
    nearbyParking: nearest(origin, catalog?.parkingSpots ?? []).map(({ item, metrics }) => ({
      ID: item.ID, name: item.name || 'Parkplatz', ...metrics,
    })),
  };
}

export function visitsFromProfile(stampId: string, userId?: string, profile?: ProfileOverviewData): VisitStamping[] {
  return (profile?.stampings ?? [])
    .filter((visit) => visit.stampId === stampId)
    .map((visit) => ({ ID: visit.id, stamp_ID: stampId, visitedAt: visit.visitedAt, createdBy: userId }));
}

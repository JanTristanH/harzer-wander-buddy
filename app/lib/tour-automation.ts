import { parseRoutePositionString } from '@/lib/tour-route';
import type { HikingRouteResult, PointOfInterest, Stampbox } from '@/lib/api';

export type RouteCoordinate = { latitude: number; longitude: number };

export function parseRouteCoordinates(value?: string): RouteCoordinate[] {
  return parseRoutePositionString(value);
}

export function routeStops(
  route: HikingRouteResult,
  points: PointOfInterest[]
) {
  return routeStopEntries(route, points).map((entry) => entry.point);
}

export type RouteLeg = NonNullable<HikingRouteResult['path'][number]['travelTime']>;

export type RouteStopEntry = {
  point: PointOfInterest;
  /** Position in the route, starting at 1 for the start point. */
  position: number;
  /** Leg that arrives at this stop; null for the start point. */
  leg: RouteLeg | null;
};

/** Stops in route order together with the leg that leads to each stop. */
export function routeStopEntries(
  route: HikingRouteResult,
  points: PointOfInterest[]
): RouteStopEntry[] {
  const path = [...route.path].sort((left, right) => left.rank - right.rank);
  const byId = new Map(points.map((point) => [point.ID, point]));
  const stops: { id?: string; leg: RouteLeg | null }[] = [
    { id: path[0]?.travelTime?.fromPoi, leg: null },
    ...path.map((link) => ({ id: link.travelTime?.toPoi, leg: link.travelTime ?? null })),
  ];
  return stops.flatMap(({ id, leg }, index) => {
    const point = id ? byId.get(id) : undefined;
    return point ? [{ point, position: index + 1, leg }] : [];
  });
}

/** Letters used for the route order: A, B, …, Z, AA, AB, … */
export function formatRouteOrder(position: number) {
  if (!Number.isFinite(position) || position <= 0) return '?';
  let value = Math.floor(position);
  let label = '';
  while (value > 0) {
    value -= 1;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  }
  return label;
}

function formatElevationMeters(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${Math.round(value)} m`
    : '– m';
}

/** Status label of a stop, matching the stations list in the tour editor. */
export function routeStopStatus(point: PointOfInterest, stamp?: Pick<Stampbox, 'hasVisited'>) {
  if (point.poiType === 'parking') return 'Parkplatz';
  if (!stamp) return null;
  return stamp.hasVisited ? 'Besucht' : 'Unbesucht';
}

/** Duration, distance and elevation of a single leg, as in the tour editor. */
export function formatRouteLeg(leg: RouteLeg | null) {
  if (!leg) return 'Startpunkt';
  return [
    formatTourDuration(leg.durationSeconds ?? null),
    formatTourDistance(leg.distanceMeters ?? null),
    `↑ ${formatElevationMeters(leg.elevationGain)}`,
    `↓ ${formatElevationMeters(leg.elevationLoss)}`,
  ].join(' · ');
}

export function routeName(
  route: HikingRouteResult,
  points: PointOfInterest[],
  index = 0
) {
  const firstStamp = routeStops(route, points).find(
    (point) => point.poiType === 'stamp'
  );
  return firstStamp
    ? `Runde bei ${firstStamp.name}`
    : `Stempelrunde ${index + 1}`;
}

export function formatTourDuration(seconds: number | null) {
  if (seconds === null) return '– Min.';
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes >= 60
    ? `${Math.floor(minutes / 60)} Std.${minutes % 60 ? ` ${minutes % 60} Min.` : ''}`
    : `${minutes} Min.`;
}

export function formatTourDistance(meters: number | null) {
  return meters === null
    ? '– km'
    : `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

export function validateTimeBudget(minutes: string) {
  const value = Number(minutes);
  return (
    /^\d+$/.test(minutes.trim()) &&
    Number.isInteger(value) &&
    value >= 15 &&
    value <= 720
  );
}

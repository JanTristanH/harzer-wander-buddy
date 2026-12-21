import { parseRoutePositionString } from '@/lib/tour-route';
import type {
  HikingRouteParameters,
  HikingRouteRelaxation,
  HikingRouteResult,
  PointOfInterest,
  Stampbox,
} from '@/lib/api';
import { formatRouteLeg } from '@/lib/tour-leg-format';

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
  /** Leg that arrives at this stop; null for the start point or an unknown leg. */
  leg: RouteLeg | null;
  isStart: boolean;
};

/**
 * Stops in route order together with the leg that leads to each stop.
 * Missing legs never drop a known endpoint: a leg whose start is not the
 * previous stop adds that start as its own stop with an unknown leg.
 */
export function routeStopEntries(
  route: HikingRouteResult,
  points: PointOfInterest[]
): RouteStopEntry[] {
  const path = [...route.path].sort((left, right) => left.rank - right.rank);
  const byId = new Map(points.map((point) => [point.ID, point]));
  const stops: { id: string; leg: RouteLeg | null }[] = [];
  for (const { travelTime } of path) {
    if (!travelTime) continue;
    const { fromPoi, toPoi } = travelTime;
    if (fromPoi && stops[stops.length - 1]?.id !== fromPoi) stops.push({ id: fromPoi, leg: null });
    if (toPoi) stops.push({ id: toPoi, leg: fromPoi ? travelTime : null });
  }
  return stops.flatMap(({ id, leg }, index) => {
    const point = byId.get(id);
    return point ? [{ point, position: index + 1, leg, isStart: index === 0 }] : [];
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

/** Status label of a stop, matching the stations list in the tour editor. */
export function routeStopStatus(point: PointOfInterest, stamp?: Pick<Stampbox, 'hasVisited'>) {
  if (point.poiType === 'parking') return 'Parkplatz';
  if (!stamp) return null;
  return stamp.hasVisited ? 'Besucht' : 'Unbesucht';
}

/** Leg line below a stop: "Startpunkt" or the editor's leg metrics. */
export function routeStopLegLabel(entry: Pick<RouteStopEntry, 'isStart' | 'leg'>) {
  return entry.isStart ? 'Startpunkt' : formatRouteLeg(entry.leg);
}

/** Title of a stop: stamp number and name, as in the tour editor. */
export function routeStopTitle(point: PointOfInterest) {
  return `${point.poiType !== 'parking' && point.stampNumber ? `#${point.stampNumber} · ` : ''}${point.name}`;
}

/** Screen reader label with everything the row shows visually. */
export function routeStopAccessibilityLabel(
  entry: RouteStopEntry,
  index: number,
  count: number,
  status: string | null
) {
  const role = index === 0 ? 'Start' : index === count - 1 ? 'Ziel' : `Station ${index}`;
  const leg = entry.isStart
    ? 'Startpunkt'
    : entry.leg
      ? `Etappe ${formatRouteLeg(entry.leg).replace(/ • /g, ', ').replace(/↑/g, 'Aufstieg ').replace(/↓/g, 'Abstieg ')}`
      : 'Etappe unbekannt';
  return [`${role} ${formatRouteOrder(entry.position)}: ${routeStopTitle(entry.point)}`, status, leg]
    .filter(Boolean)
    .join(', ') + '. Öffnen';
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

// Starts farther away than this (e.g. Berlin) begin at the nearest parking
// spot in the Harz. The app says so, because the trip there is not planned.
export const FAR_START_DISTANCE_METERS = 20000;

export function suggestionNote(
  {
    searchLimited,
    startParkingDistance,
    relaxation,
    parameters,
    results = [],
  }: {
    searchLimited: boolean;
    startParkingDistance?: number | null;
    relaxation?: HikingRouteRelaxation | null;
    parameters?: HikingRouteParameters;
    results?: HikingRouteResult[];
  },
  points: PointOfInterest[] = []
) {
  const firstRoute = results[0];
  // A relaxed search names its real start spot; an unrelaxed far start (e.g.
  // Berlin) only says that the rounds begin at the nearest Harz parking spot.
  const farStart = relaxation?.reasons.includes('fartherStart')
    ? (() => {
        const startId = firstRoute?.path?.[0]?.travelTime?.fromPoi;
        const name = points.find((point) => point.ID === startId)?.name;
        const distance = relaxation.startDistanceMeters;
        const where = distance != null
          ? `rund ${Math.round(distance / 1000)} km Luftlinie von deinem Start entfernt`
          : 'weiter außerhalb des Harzes';
        return name
          ? `Die Runde startet am Parkplatz „${name}“, ${where}. Die Anfahrt dorthin ist nicht eingeplant. `
          : `Die Runde startet ${where}. Die Anfahrt dorthin ist nicht eingeplant. `;
      })()
    : startParkingDistance != null && startParkingDistance >= FAR_START_DISTANCE_METERS
      ? `Der nächste Parkplatz im Harz ist rund ${Math.round(startParkingDistance / 1000)} km Luftlinie von deinem Start entfernt. Die Runden starten an Parkplätzen im Harz. `
      : '';
  // Only mention what the proposal really gives up against the request.
  const fewerStamps = relaxation?.reasons.includes('fewerStamps') && parameters && firstRoute
    && firstRoute.matchingStampCount < parameters.minStampCount
    ? `Gesucht waren ${parameters.minStampCount} Stempel – gefunden wurden ${firstRoute.matchingStampCount}. `
    : '';
  const longerDuration = relaxation?.reasons.includes('longerDuration')
    && parameters && firstRoute && firstRoute.duration != null
    && firstRoute.duration > parameters.maxDuration
    ? `Die Runde dauert mit rund ${formatTourDuration(firstRoute.duration)} länger als die gewünschte Zeit. `
    : '';
  // The distance ladder lifts the walking distance without a separate reason;
  // the note only mentions it when the round really walks farther.
  const longerDistance = relaxation && parameters && firstRoute
    && firstRoute.distance != null && firstRoute.distance > parameters.maxDistance
    ? `Die Runde ist mit rund ${formatTourDistance(firstRoute.distance)} länger als die gewünschte Strecke. `
    : '';
  const alreadyStamped = relaxation?.reasons.includes('alreadyStamped')
    ? parameters?.groupFilterStampings
      ? `Diese Runde liegt komplett in eurem schon gesammelten Gebiet. `
      : `Diese Runde liegt komplett in deinem schon gesammelten Gebiet. `
    : '';
  const limited = searchLimited
    ? 'Die Suche wurde begrenzt. Weitere passende Touren sind möglich. '
    : '';
  return `${farStart}${fewerStamps}${longerDuration}${longerDistance}${alreadyStamped}${limited}Zeit und Strecke sind Schätzwerte. Anreise und Pausen bitte zusätzlich einplanen.`;
}

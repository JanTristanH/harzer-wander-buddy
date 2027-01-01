import { parseRoutePositionString } from '@/lib/tour-route';
import type {
  HikingRouteParameters,
  HikingRouteRelaxation,
  HikingRouteResult,
  PointOfInterest,
  Stampbox,
} from '@/lib/api';
import { isStartPin, START_PIN_NAME, startPinCoordinate } from '@/lib/start-pin';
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
    const pin = startPinCoordinate(id);
    const point = pin ? { ID: id, name: START_PIN_NAME, poiType: 'pin', ...pin } : byId.get(id);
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
    .join(', ') + (isStartPin(entry.point.ID) ? '' : '. Öffnen');
}

/** Place name without the national park marker of its stamp. */
export function placeName(name: string) {
  return name.trim().replace(/\s*\(NPH\)$/i, '').trim();
}

// Openings of proposal names. They must fit any round, whatever its length or landscape.
const TOUR_NAME_OPENINGS = [
  'Stempelrunde', 'Streifzug', 'Bärentour', 'Hexenrunde', 'Entdeckertour',
  'Buddy-Runde', 'Stempelsause', 'Frischluftrunde', 'Harzabenteuer', 'Wanderglück',
];

// The same proposal keeps its opening everywhere and whenever it is shown again.
function nameOpening(routeId: string) {
  let hash = 0;
  for (let i = 0; i < routeId.length; i++) hash = (Math.imul(hash, 31) + routeId.charCodeAt(i)) >>> 0;
  return TOUR_NAME_OPENINGS[hash % TOUR_NAME_OPENINGS.length];
}

/** Name a proposal is saved under. The distance is shown next to it and not part of the name. */
export function routeName(route: HikingRouteResult, points: PointOfInterest[]) {
  if (route.suggestedName) return route.suggestedName;

  const stops = routeStopEntries(route, points);
  const stamps = [...new Set(stops
    .filter(({ point }) => point.poiType === 'stamp')
    .map(({ point }) => placeName(point.name))
    .filter(Boolean))];
  const start = stops.find(({ isStart, point }) => isStart && point.poiType === 'parking');
  const places = stamps.length > 1
    ? [stamps[0], stamps[stamps.length - 1]]
    : [stamps[0] || placeName(start?.point.name ?? '')].filter(Boolean);
  if (!places.length) return 'Harzrunde';

  // Keep both landmarks within the tour editor's 120 characters.
  const prefix = `${nameOpening(route.id)} · `;
  const separator = ' – ';
  const available = 120 - prefix.length - (places.length - 1) * separator.length;
  const labels = places.map((place, index) => {
    const otherLength = places[1 - index]?.length ?? 0;
    const limit = available - Math.min(otherLength, Math.ceil(available / 2));
    return place.length <= limit ? place
      : place.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…';
  });
  return prefix + labels.join(separator);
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

/** The trip by car to the round and back, or null while it is unknown. */
export function formatTourTrip({ driveThere, driveBack }: Pick<HikingRouteResult, 'driveThere' | 'driveBack'>) {
  if (!driveThere || !driveBack) return null;
  const [there, back] = [driveThere, driveBack].map(({ durationSeconds, distanceMeters }) =>
    `${formatTourDuration(durationSeconds)} (${formatTourDistance(distanceMeters)})`);
  return `Mit dem Auto: Hinfahrt ${there}, Rückfahrt ${back}. Beides kommt zur Wanderzeit dazu.`;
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

// Relaxed starts closer than this to the nearest parking spot need no hint.
const NOTABLE_START_DETOUR_METERS = 1000;

function straightLineMeters(from: RouteCoordinate, to: RouteCoordinate) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((to.latitude - from.latitude) * rad) / 2) ** 2 +
    Math.cos(from.latitude * rad) * Math.cos(to.latitude * rad) *
      Math.sin(((to.longitude - from.longitude) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// Describes the proposal at `index`: each one gives up something different.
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
  points: PointOfInterest[] = [],
  index = 0
) {
  const route = results[index];
  const spot = points.find((point) => point.ID === route?.path?.[0]?.travelTime?.fromPoi);
  const origin = {
    latitude: Number(parameters?.latitudeStart),
    longitude: Number(parameters?.longitudeStart),
  };
  // The server only measures the first proposal's start.
  const startDistance =
    spot?.latitude != null && spot.longitude != null
      && Number.isFinite(origin.latitude) && Number.isFinite(origin.longitude)
      ? straightLineMeters(origin, { latitude: spot.latitude, longitude: spot.longitude })
      : index === 0 ? relaxation?.startDistanceMeters ?? null : null;
  const relaxedStart = !!relaxation && (startDistance !== null
    ? startDistance - (startParkingDistance ?? 0) >= NOTABLE_START_DETOUR_METERS
    : relaxation.reasons.includes('fartherStart'));
  // A relaxed search names its real start spot; an unrelaxed far start (e.g.
  // Berlin) only says that the rounds begin at the nearest Harz parking spot.
  const where = spot ? `am Parkplatz „${spot.name}“` : 'an einem weiter entfernten Parkplatz';
  const distance = startDistance !== null
    ? `, rund ${Math.round(startDistance / 1000)} km Luftlinie von deinem Start entfernt`
    : '';
  // With both drives known, `formatTourTrip` already says how long they take.
  const hasTrip = !!route?.driveThere && !!route.driveBack;
  const farStart = relaxedStart
    ? `Die Runde startet ${where}${distance}. ${hasTrip ? '' : 'Die Anfahrt dorthin ist nicht eingeplant. '}`
    : startParkingDistance != null && startParkingDistance >= FAR_START_DISTANCE_METERS
      ? `Der nächste Parkplatz im Harz ist rund ${Math.round(startParkingDistance / 1000)} km Luftlinie von deinem Start entfernt. Die Runden starten an Parkplätzen im Harz. `
      : '';
  // Only mention what the proposal really gives up against the request.
  const known = !!relaxation?.reasons.includes('alreadyStamped');
  const fewerStamps = !known && relaxation?.reasons.includes('fewerStamps') && parameters && route
    && route.matchingStampCount < parameters.minStampCount
    ? `Gesucht waren ${parameters.minStampCount} Stempel – gefunden ${route.matchingStampCount === 1 ? 'wurde' : 'wurden'} ${route.matchingStampCount}. `
    : '';
  const longerDuration = relaxation?.reasons.includes('longerDuration')
    && parameters && route?.duration != null
    && route.duration > parameters.maxDuration
    ? `Die Runde dauert mit rund ${formatTourDuration(route.duration)} länger als die gewünschte Zeit. `
    : '';
  // The distance ladder lifts the walking distance without a separate reason;
  // the note only mentions it when the round really walks farther.
  const longerDistance = relaxation && parameters
    && route?.distance != null && route.distance > parameters.maxDistance
    ? `Die Runde ist mit rund ${formatTourDistance(route.distance)} länger als die gewünschte Strecke. `
    : '';
  const alreadyStamped = !known
    ? ''
    : !parameters?.groupFilterStampings
      ? 'Diese Runde liegt komplett in deinem schon gesammelten Gebiet. '
      : parameters.groupMode === 'missing_all'
        // Some may still miss a stamp here, just not everyone.
        ? 'Auf dieser Runde gibt es keinen Stempel, der euch allen fehlt. '
        : 'Diese Runde liegt komplett in eurem schon gesammelten Gebiet. ';
  const limited = searchLimited
    ? 'Die Suche wurde begrenzt. Weitere passende Touren sind möglich. '
    : '';
  return `${farStart}${fewerStamps}${longerDuration}${longerDistance}${alreadyStamped}${limited}Zeit und Strecke sind Schätzwerte. ${hasTrip ? 'Pausen' : 'Anreise und Pausen'} bitte zusätzlich einplanen.`;
}

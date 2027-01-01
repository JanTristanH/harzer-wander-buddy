import type { TourPathEntry } from '@/lib/api';
import type { RouteCoordinate } from '@/lib/tour-route';

/**
 * A freely chosen start stands in the stop list of a tour as `pin:<latitude>,<longitude>`. The server
 * keeps it apart from the stops, because it can be a home address and tours are readable by others.
 */
export const START_PIN_NAME = 'Stecknadel';
export const START_PIN_PRIVACY = 'Nur du siehst deine Stecknadel. Für andere beginnt die Tour an der ersten Station.';
const PREFIX = 'pin:';

/** Five decimals are about one metre. */
export function startPinId({ latitude, longitude }: RouteCoordinate) {
  return `${PREFIX}${latitude.toFixed(5)},${longitude.toFixed(5)}`;
}

export function isStartPin(id?: string | null): id is string {
  return Boolean(id?.startsWith(PREFIX));
}

export function startPinCoordinate(id: string): RouteCoordinate | null {
  if (!isStartPin(id)) return null;
  const [latitude, longitude] = id.slice(PREFIX.length).split(',').map(Number);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

/** The start as the server takes it, and the stops without it. */
export function splitStartPin(stopIds: string[]) {
  const start = startPinCoordinate(stopIds[0] ?? '');
  return {
    stopIds: stopIds.filter((id) => !isStartPin(id)),
    start: start && { ...start, returns: stopIds.length > 2 && isStartPin(stopIds[stopIds.length - 1]) },
  };
}

/**
 * Makes a place the start. It replaces an earlier pin or parking spot; a stamp stays a stop, as its visit
 * counts. A round trip then also ends at the new start.
 */
export function replaceStart(stopIds: string[], startId: string, isParking: (id: string) => boolean) {
  const [first] = stopIds;
  let rest = first && (isStartPin(first) || isParking(first)) ? stopIds.slice(1) : stopIds;
  const isLoop = stopIds.length > 2 && first.toLowerCase() === stopIds[stopIds.length - 1].toLowerCase();
  if (isLoop) rest = [...rest.slice(0, -1), startId];
  return [startId, ...rest].filter((id, index, all) => id.toLowerCase() !== all[index - 1]?.toLowerCase());
}

/** Without its start, the way back to the pin ends at the last stop. */
export function removeStopAt(stopIds: string[], index: number) {
  const removesPin = index === 0 && isStartPin(stopIds[0]);
  const next = stopIds.filter((id, current) => current !== index && !(removesPin && isStartPin(id)));
  return next.length === 2 && isStartPin(next[0]) && next[0] === next[1] ? [next[0]] : next;
}

/** The pin always stays at the start and the end of its round trip. */
export function canSwapStops(stopIds: string[], index: number, target: number) {
  return [index, target].every((position) => position >= 0 && position < stopIds.length && !isStartPin(stopIds[position]));
}

/** To others, a tour from a private start to one stop has no walk that could be exported. */
export function isSingleStopPath(path: TourPathEntry[]) {
  return path.length === 1 && !path[0].travelTime?.fromPoi && !path[0].travelTime?.positionString;
}

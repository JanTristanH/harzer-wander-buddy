import type { TourPathEntry } from './api';

export type RouteCoordinate = { latitude: number; longitude: number };

/** OData uses the UI5 position format: longitude;latitude;altitude triples. */
export function parseRoutePositionString(positionString?: string): RouteCoordinate[] {
  if (!positionString?.trim()) return [];

  const values = positionString.trim().replace(/;$/, '').split(';');
  if (values.length % 3 !== 0) return [];

  const coordinates: RouteCoordinate[] = [];
  for (let index = 0; index < values.length; index += 3) {
    const triple = values.slice(index, index + 3);
    if (triple.some((value) => !value.trim() || !Number.isFinite(Number(value)))) return [];
    const [longitude, latitude] = triple.map(Number);
    if (Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return [];
    coordinates.push({ latitude, longitude });
  }
  return coordinates.length > 1 ? coordinates : [];
}

/** Stops in order. A leg without route data is bridged by the start of the next one. */
export function derivePoiSequence(path: Pick<TourPathEntry, 'rank' | 'travelTime'>[]) {
  const stops: string[] = [];
  for (const { travelTime } of [...path].sort((left, right) => left.rank - right.rank)) {
    const fromPoi = travelTime?.fromPoi?.trim();
    const toPoi = travelTime?.toPoi?.trim();
    if (fromPoi && stops[stops.length - 1]?.toLowerCase() !== fromPoi.toLowerCase()) stops.push(fromPoi);
    if (toPoi) stops.push(toPoi);
  }
  return stops;
}

export function buildTourRouteSegments(path: TourPathEntry[], poiIds: string[]) {
  const sortedPath = [...path].sort((left, right) => left.rank - right.rank);
  const segments: TourRouteSegment[] = [];
  for (let index = 1; index < poiIds.length; index += 1) {
    // While autosave calculates a changed tour, only show legs still in the draft.
    const leg = sortedPath.find(
      ({ travelTime }) =>
        travelTime?.fromPoi?.toLowerCase() === poiIds[index - 1].toLowerCase() &&
        travelTime?.toPoi?.toLowerCase() === poiIds[index].toLowerCase()
    );
    const coordinates = parseRoutePositionString(leg?.travelTime?.positionString);
    if (coordinates.length > 1) {
      const mode = leg?.travelTime?.travelMode?.trim().toLowerCase() ?? '';
      segments.push({
        coordinates,
        mode: /drive|car|motor|vehicle|auto/.test(mode) ? 'drive' : 'walk',
      });
    }
  }
  return segments;
}

export type TourRouteSegment = {
  coordinates: RouteCoordinate[];
  mode: 'walk' | 'drive';
};

export const TOUR_ROUTE_STYLES = {
  walk: { color: '#2e6b4b', label: 'Wandern' },
  drive: { color: '#2563eb', label: 'Autofahren' },
} as const;

/** Colors of the route and of the edge around its direction arrows, readable on the light or dark map. */
export const TOUR_ROUTE_COLORS = {
  light: { walk: TOUR_ROUTE_STYLES.walk.color, drive: TOUR_ROUTE_STYLES.drive.color, arrowEdge: '#ffffff' },
  dark: { walk: '#8fd6a3', drive: '#8ab4ff', arrowEdge: '#12241a' },
} as const;

export type SharedRouteSection = {
  segmentIndex: number;
  edgeIndex: number;
  startFraction: number;
  endFraction: number;
};

/** Tells whether a tour runs out and back on one path; the arrows are laid out by screen distance instead.
 * Compare opposite edges in metres, independently of zoom and vertex sampling.
 * A minimum overlap and nearly parallel headings avoid treating crossings as returns.
 */
export function findSharedRouteSections(segments: TourRouteSegment[]): SharedRouteSection[] {
  const origin = segments.find((segment) => segment.coordinates.length)?.coordinates[0];
  if (!origin) return [];
  const latitudeScale = 111_320;
  const longitudeScale = latitudeScale * Math.cos(origin.latitude * Math.PI / 180);
  if (longitudeScale < 1) return [];
  const tolerance = 3;
  const edges = segments.flatMap((segment, segmentIndex) =>
    segment.coordinates.slice(1).map((end, edgeIndex) => {
      const start = segment.coordinates[edgeIndex];
      const x = (start.longitude - origin.longitude) * longitudeScale;
      const y = (start.latitude - origin.latitude) * latitudeScale;
      const dx = (end.longitude - start.longitude) * longitudeScale;
      const dy = (end.latitude - start.latitude) * latitudeScale;
      return { segmentIndex, edgeIndex, x, y, dx, dy, length: Math.hypot(dx, dy),
        minX: Math.min(x, x + dx), maxX: Math.max(x, x + dx),
        minY: Math.min(y, y + dy), maxY: Math.max(y, y + dy) };
    })
  ).filter((edge) => edge.length > 0).sort((a, b) => a.minX - b.minX);
  const sections: SharedRouteSection[] = [];
  for (let index = 0; index < edges.length; index += 1) {
    const a = edges[index];
    for (let next = index + 1; next < edges.length; next += 1) {
      const b = edges[next];
      // Sweep bounding boxes to skip geometrically unrelated edges.
      if (b.minX > a.maxX + tolerance) break;
      if (b.minY > a.maxY + tolerance || b.maxY < a.minY - tolerance) continue;
      if ((a.dx * b.dx + a.dy * b.dy) / (a.length * b.length) > -0.995) continue;
      const ux = a.dx / a.length;
      const uy = a.dy / a.length;
      const start = (b.x - a.x) * ux + (b.y - a.y) * uy;
      const end = start + b.dx * ux + b.dy * uy;
      const low = Math.max(0, end);
      const high = Math.min(a.length, start);
      // Allow short sampled edges, but require a meaningful fraction of each edge.
      if (high - low < Math.min(10, a.length * 0.5, b.length * 0.5)) continue;
      const offset = (b.x - a.x) * -uy + (b.y - a.y) * ux;
      const drift = b.dx * -uy + b.dy * ux;
      const bLow = (low - start) / (end - start);
      const bHigh = (high - start) / (end - start);
      if (Math.max(Math.abs(offset + drift * bLow), Math.abs(offset + drift * bHigh)) > tolerance) continue;
      sections.push({ segmentIndex: a.segmentIndex, edgeIndex: a.edgeIndex,
        startFraction: low / a.length, endFraction: high / a.length });
      sections.push({ segmentIndex: b.segmentIndex, edgeIndex: b.edgeIndex,
        startFraction: Math.max(0, bHigh), endFraction: Math.min(1, bLow) });
    }
  }
  return sections;
}

export const DIRECTION_ARROW_STROKES = { outline: 8, color: 4 } as const;

// All sizes below are screen pixels.
const ARROW_LENGTH = 8;
const ARROW_HALF_WIDTH = 6.5;
/** The arrow follows the route over this distance to both sides, so tiny bends do not turn it off course. */
const ARROW_REACH = 10;
const ARROW_SPACING = 100;
const MAX_ARROWS_PER_LEG = 80;
/** Shorter legs stay free, their stop markers need the room. */
const MIN_LEG_LENGTH = 40;
/** Shorter shared sections have no room for a pair of arrows. */
const MIN_SHARED_LENGTH = 16;
/** Half the outlined chevron (10.5 px) plus half the route line (2.5 px). */
const SIDE_OFFSET = 13;
/** Two route lines of 5 px look like a single one up to this distance. */
const MERGED_DISTANCE = 5;
/** Outlined chevrons fit into a circle of 11.7 px radius, so they never touch at this distance. */
const MIN_ARROW_DISTANCE = 25;
const COMFORTABLE_ARROW_DISTANCE = 40;
const COMFORTABLE_LEG_ARROW_DISTANCE = 60;
const SEARCH_STEP = 4;
const MAX_SAMPLES = 4000;

type ScreenPoint = { x: number; y: number };
type RoutePosition = ScreenPoint & { ux: number; uy: number };
type PlacedArrow = RoutePosition & { leg: number; distance: number; beside: boolean };

/** A leg in screen pixels with x to the east and y to the north. */
function createScreenLeg(route: ScreenPoint[]) {
  const points = route.filter(({ x, y }, index) => !index || x !== route[index - 1].x || y !== route[index - 1].y);
  const ends = [0];
  for (let index = 1; index < points.length; index += 1) {
    ends.push(ends[index - 1] + Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y));
  }
  const total = ends[ends.length - 1];
  const locate = (value: number) => {
    const distance = Math.max(0, Math.min(total, value));
    let low = 1;
    let high = points.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (ends[middle] < distance) low = middle + 1;
      else high = middle;
    }
    const start = points[low - 1];
    const length = ends[low] - ends[low - 1] || 1;
    const ux = (points[low].x - start.x) / length;
    const uy = (points[low].y - start.y) / length;
    const rest = distance - ends[low - 1];
    return { x: start.x + ux * rest, y: start.y + uy * rest, ux, uy };
  };
  const positionAt = (distance: number): RoutePosition => {
    const position = locate(distance);
    const from = locate(distance - ARROW_REACH);
    const to = locate(distance + ARROW_REACH);
    const reach = Math.hypot(to.x - from.x, to.y - from.y);
    // Around a turning point both ends nearly meet and say nothing about the direction.
    return reach > ARROW_REACH
      ? { x: position.x, y: position.y, ux: (to.x - from.x) / reach, uy: (to.y - from.y) / reach }
      : position;
  };
  return { total, positionAt };
}

/** Finds how far to the right the nearest route in the opposite direction runs, if one is close by. */
function createOppositeRouteLookup(legs: ReturnType<typeof createScreenLeg>[], step: number) {
  const cellSize = Math.max(2 * SIDE_OFFSET, step);
  const cells = new Map<string, { leg: number; distance: number; position: RoutePosition }[]>();
  legs.forEach(({ total, positionAt }, leg) => {
    if (!total) return;
    const count = Math.ceil(total / step);
    for (let index = 0; index <= count; index += 1) {
      const distance = Math.min(total, index * step);
      const position = positionAt(distance);
      const key = `${Math.floor(position.x / cellSize)}:${Math.floor(position.y / cellSize)}`;
      const cell = cells.get(key);
      if (cell) cell.push({ leg, distance, position });
      else cells.set(key, [{ leg, distance, position }]);
    }
  });
  return ({ x, y, ux, uy }: RoutePosition): number | null => {
    const column = Math.floor(x / cellSize);
    const row = Math.floor(y / cellSize);
    let nearest: number | null = null;
    for (let cellX = column - 1; cellX <= column + 1; cellX += 1) {
      for (let cellY = row - 1; cellY <= row + 1; cellY += 1) {
        for (const { leg, distance, position } of cells.get(`${cellX}:${cellY}`) ?? []) {
          if (position.ux * ux + position.uy * uy > 0) continue;
          const ahead = (position.x - x) * ux + (position.y - y) * uy;
          if (Math.abs(ahead) > step) continue;
          // Move the sample level with the requested point before measuring.
          const level = legs[leg].positionAt(distance + ahead);
          if (level.ux * ux + level.uy * uy > -0.9) continue;
          if (Math.abs((level.x - x) * ux + (level.y - y) * uy) > step) continue;
          const right = (level.x - x) * uy - (level.y - y) * ux;
          if (Math.abs(right) < 2 * SIDE_OFFSET && (nearest === null || Math.abs(right) < Math.abs(nearest))) nearest = right;
        }
      }
    }
    return nearest;
  };
}

/** Shift to the right of the own line that keeps an arrow clear of the opposite direction. */
function sideShift(opposite: number | null) {
  if (opposite === null) return 0;
  // Lines that look like one: each direction takes its own right-hand side.
  if (Math.abs(opposite) <= MERGED_DISTANCE) return SIDE_OFFSET + Math.max(0, opposite);
  // Lines next to each other: both arrows move outwards, as far as they need to.
  return -Math.sign(opposite) * Math.min(SIDE_OFFSET, 2 * SIDE_OFFSET - Math.abs(opposite));
}

/** Chevron polylines for every leg. They work on both native maps and Leaflet, without marker rotation.
 * Size and spacing follow the viewport so arrows stay legible when zooming. All legs are laid out
 * together, because an arrow has to stay clear of the arrows of every other leg: where two directions
 * run on one line each moves to its own side, elsewhere arrows slide along the route or are left out.
 */
export function buildRouteDirectionArrows(
  segments: TourRouteSegment[],
  latitudeDelta: number,
  mapHeight: number
): RouteCoordinate[][][] {
  const none = segments.map(() => []);
  const origin = segments.find((segment) => segment.coordinates.length)?.coordinates[0];
  if (!origin || !(latitudeDelta > 0) || !(mapHeight > 0)) return none;
  const longitudeScale = Math.cos(origin.latitude * Math.PI / 180);
  if (longitudeScale < 0.01) return none;
  const pixelsPerDegree = mapHeight / latitudeDelta;
  const legs = segments.map(({ coordinates }) => createScreenLeg(coordinates.map(({ latitude, longitude }) => ({
    x: (longitude - origin.longitude) * longitudeScale * pixelsPerDegree,
    y: (latitude - origin.latitude) * pixelsPerDegree,
  }))));
  const step = Math.max(SEARCH_STEP, legs.reduce((sum, { total }) => sum + total, 0) / MAX_SAMPLES);
  const oppositeRoute = createOppositeRouteLookup(legs, step);
  let placed: PlacedArrow[] = [];

  /** Places one arrow as close as possible to `preferred` and reports whether there was room. */
  const place = (leg: number, preferred: number, from: number, to: number, comfortable: boolean) => {
    const reach = Math.max(preferred - from, to - preferred);
    for (let shift = 0; shift <= reach; shift += SEARCH_STEP) {
      for (const distance of shift ? [preferred - shift, preferred + shift] : [preferred]) {
        if (distance < from || distance > to) continue;
        const { x, y, ux, uy } = legs[leg].positionAt(distance);
        const side = sideShift(oppositeRoute({ x, y, ux, uy }));
        const arrow = { leg, distance, beside: side !== 0, x: x + uy * side, y: y - ux * side, ux, uy };
        const isFree = placed.every((other) => {
          const isPair = arrow.beside && other.beside && arrow.ux * other.ux + arrow.uy * other.uy < 0;
          const needed = !comfortable || isPair ? MIN_ARROW_DISTANCE
            : other.leg === leg ? COMFORTABLE_LEG_ARROW_DISTANCE : COMFORTABLE_ARROW_DISTANCE;
          return Math.hypot(other.x - arrow.x, other.y - arrow.y) >= needed;
        });
        if (isFree) {
          placed.push(arrow);
          return true;
        }
      }
    }
    return false;
  };

  const slots = legs.map(({ total }) => {
    if (total < MIN_LEG_LENGTH) return [];
    const count = Math.min(MAX_ARROWS_PER_LEG, Math.max(1, Math.floor(total / ARROW_SPACING)));
    return Array.from({ length: count }, (_, index) => total * (index + 0.5) / count);
  });

  // Every leg and every shared section needs an arrow. The shortest have the least choice and go first.
  const required = legs.flatMap(({ total, positionAt }, leg) => {
    if (!slots[leg].length) return [];
    const sections: { from: number; to: number }[] = [];
    for (let distance = 0; distance <= total; distance += step) {
      const opposite = oppositeRoute(positionAt(distance));
      if (opposite === null || Math.abs(opposite) > MERGED_DISTANCE) continue;
      const last = sections[sections.length - 1];
      if (last && distance - last.to <= Math.max(MIN_SHARED_LENGTH, 1.5 * step)) last.to = distance;
      else sections.push({ from: distance, to: distance });
    }
    return [...sections.filter(({ from, to }) => to - from >= MIN_SHARED_LENGTH), { from: 0, to: total }]
      .map(({ from, to }) => ({ leg, from: Math.max(ARROW_REACH, from), to: Math.min(total - ARROW_REACH, to) }));
  }).sort((left, right) => (left.to - left.from) - (right.to - right.from));
  let usedSlots = new Set<string>();
  const placeRequired = ({ leg, from, to }: typeof required[number]) => {
    if (placed.some((arrow) => arrow.leg === leg && arrow.distance >= from && arrow.distance <= to)) return;
    const middle = (from + to) / 2;
    const slot = slots[leg].reduce((best, value) => Math.abs(value - middle) < Math.abs(best - middle) ? value : best);
    // Stay away from the ends: next to a junction it would be unclear which way an arrow belongs to.
    const usesSlot = Math.min(slot - from, to - slot) >= Math.min(2 * ARROW_REACH, (to - from) / 4);
    const preferred = usesSlot ? slot : middle;
    const isWholeLeg = to - from === legs[leg].total - 2 * ARROW_REACH;
    const done = place(leg, preferred, from, to, true) || place(leg, preferred, from, to, false) ||
      // Better close to a stop than not at all.
      (isWholeLeg && place(leg, preferred, ARROW_LENGTH / 2, legs[leg].total - ARROW_LENGTH / 2, false));
    if (done && usesSlot) usedSlots.add(`${leg}:${slot}`);
  };
  // Legs that found no room go first in the next attempt.
  const urgent = new Set<number>();
  let best = { missing: Infinity, placed, usedSlots };
  for (let attempt = 0; attempt < 4 && best.missing; attempt += 1) {
    placed = [];
    usedSlots = new Set();
    required.filter(({ leg }) => urgent.has(leg)).forEach(placeRequired);
    required.filter(({ leg }) => !urgent.has(leg)).forEach(placeRequired);
    const missing = legs.flatMap((_, leg) => slots[leg].length && !placed.some((arrow) => arrow.leg === leg) ? [leg] : []);
    if (missing.length < best.missing) best = { missing: missing.length, placed, usedSlots };
    missing.forEach((leg) => urgent.add(leg));
  }
  ({ placed, usedSlots } = best);
  legs.forEach(({ total }, leg) => {
    const slack = 0.4 * Math.min(ARROW_SPACING, total);
    for (const slot of slots[leg]) {
      if (usedSlots.has(`${leg}:${slot}`)) continue;
      place(leg, slot, Math.max(ARROW_REACH, slot - slack), Math.min(total - ARROW_REACH, slot + slack), true);
    }
  });

  const arrows: RouteCoordinate[][][] = segments.map(() => []);
  for (const { leg, x, y, ux, uy } of placed.sort((left, right) => left.distance - right.distance)) {
    const point = (forward: number, left: number) => ({
      latitude: origin.latitude + (y + uy * forward + ux * left) / pixelsPerDegree,
      longitude: origin.longitude + (x + ux * forward - uy * left) / (longitudeScale * pixelsPerDegree),
    });
    arrows[leg].push([
      point(-ARROW_LENGTH / 2, ARROW_HALF_WIDTH), point(ARROW_LENGTH / 2, 0), point(-ARROW_LENGTH / 2, -ARROW_HALF_WIDTH),
    ]);
  }
  return arrows;
}

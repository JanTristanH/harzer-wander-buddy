export type MapCoordinate = {
  latitude: number;
  longitude: number;
};

export type MapViewportRegion = MapCoordinate & {
  latitudeDelta: number;
  longitudeDelta: number;
};

export const MAP_VIEWPORT_PADDING_RATIO = 0.25;

function longitudeDistance(left: number, right: number) {
  const directDistance = Math.abs(left - right) % 360;
  return Math.min(directDistance, 360 - directDistance);
}

export function areMapCoordinatesEqual(
  left: MapCoordinate | null,
  right: MapCoordinate,
  epsilon = 0.000001
) {
  if (!left) {
    return false;
  }

  return (
    Math.abs(left.latitude - right.latitude) <= epsilon &&
    longitudeDistance(left.longitude, right.longitude) <= epsilon
  );
}

export function isCoordinateInPaddedRegion(
  coordinate: MapCoordinate,
  region: MapViewportRegion,
  paddingRatio = MAP_VIEWPORT_PADDING_RATIO
) {
  const normalizedPadding = Number.isFinite(paddingRatio)
    ? Math.max(0, paddingRatio)
    : MAP_VIEWPORT_PADDING_RATIO;
  const latitudeRadius = Math.max(0, region.latitudeDelta) * (0.5 + normalizedPadding);
  const longitudeRadius = Math.max(0, region.longitudeDelta) * (0.5 + normalizedPadding);

  return (
    Math.abs(coordinate.latitude - region.latitude) <= latitudeRadius &&
    longitudeDistance(coordinate.longitude, region.longitude) <= longitudeRadius
  );
}

export function withMarkerMargin(
  region: MapViewportRegion,
  { width, height }: { width: number; height: number },
  markerWidth: number,
  markerHeight = markerWidth
): MapViewportRegion {
  if (!(width > 0 && height > 0)) return region;
  return {
    ...region,
    latitudeDelta: region.latitudeDelta * (1 + 2 * markerHeight / height),
    longitudeDelta: region.longitudeDelta * (1 + 2 * markerWidth / width),
  };
}

export function isMapViewportEmpty(
  markers: readonly { coordinate: MapCoordinate }[],
  region: MapViewportRegion
) {
  // Ignore incomplete camera bounds and exclude the parking preload margin.
  return region.latitudeDelta > 0 && region.longitudeDelta > 0 &&
    !markers.some(({ coordinate }) => isCoordinateInPaddedRegion(coordinate, region, 0));
}

// Mount two viewport widths/heights. Keep that window until less than a
// quarter-screen of preload remains, or zooming in leaves it oversized.
export function markerWindowRegion(current: MapViewportRegion, next: MapViewportRegion) {
  if (!(next.latitudeDelta > 0 && next.longitudeDelta > 0)) return current;
  return next.latitudeDelta >= current.latitudeDelta / 2 &&
    next.longitudeDelta >= current.longitudeDelta / 2 &&
    Math.abs(next.latitude - current.latitude) + next.latitudeDelta * 0.75 <= current.latitudeDelta &&
    longitudeDistance(next.longitude, current.longitude) + next.longitudeDelta * 0.75 <= current.longitudeDelta
    ? current : next;
}

export function markersInWindow<T extends { id: string; coordinate: MapCoordinate; special?: boolean }>(
  items: T[], window: MapViewportRegion | null, selectedId: string | null
) {
  // Regular stamps stay mounted across both zoom transitions. Parking has no special flag.
  return window ? items.filter(item =>
    item.special === false || item.id === selectedId || isCoordinateInPaddedRegion(item.coordinate, window, 0.5)
  ) : items;
}

// Squared distance on a locally flattened map; only used for ordering.
function flatDistance(center: MapCoordinate, { latitude, longitude }: MapCoordinate) {
  const longitudeScale = Math.cos(center.latitude * Math.PI / 180);
  return (latitude - center.latitude) ** 2 +
    (longitudeDistance(longitude, center.longitude) * longitudeScale) ** 2;
}

export type NearestMarkerTarget = { coordinate: MapCoordinate; detailOnly: boolean };

// Candidates for "show nearest": every marker that matches the filters at some zoom.
// Parking only exists at detail zoom; automatic special stamps too unless an
// explicit filter reveals them.
export function nearestMarkerTargets(
  stamps: readonly { coordinate: MapCoordinate; special: boolean }[],
  parking: readonly { coordinate: MapCoordinate }[],
  specialsDetailOnly: boolean
): NearestMarkerTarget[] {
  return [
    ...stamps.map(({ coordinate, special }) => ({ coordinate, detailOnly: special && specialsDetailOnly })),
    ...parking.map(({ coordinate }) => ({ coordinate, detailOnly: true })),
  ];
}

// Plan a camera move that shows the nearest markers without zooming out too far.
// Detail-only markers (parking, automatic special stamps) vanish at overview zoom,
// so they are never fitted together with distant points: if one is nearest, the
// map focuses on it alone at detail zoom. Otherwise only always-visible markers
// are fitted, so they stay visible at whatever zoom the fit picks.
export function planNearestMarkerView(
  targets: readonly NearestMarkerTarget[],
  center: MapCoordinate,
  count: number
): MapCoordinate[] {
  const sorted = targets
    .map(target => ({ ...target, distance: flatDistance(center, target.coordinate) }))
    .sort((left, right) => left.distance - right.distance);
  const nearest = sorted[0];
  if (!nearest || count <= 0) return [];
  if (nearest.detailOnly) return [nearest.coordinate];
  return [center, ...sorted.filter(target => !target.detailOnly).slice(0, count).map(target => target.coordinate)];
}

// Detail zoom for a single nearest marker; below MAP_DETAIL_LONGITUDE_DELTA (0.18)
// so parking and automatic special stamps stay visible.
export const NEAREST_FOCUS_LONGITUDE_DELTA = 0.08;

// Center exactly on the marker. Unlike the selection focus, no southward offset
// for a bottom sheet: on wide, short web maps that offset can push the marker
// off-screen.
export function centeredPointRegion(coordinate: MapCoordinate, longitudeDelta = NEAREST_FOCUS_LONGITUDE_DELTA): MapViewportRegion {
  return { ...coordinate, latitudeDelta: longitudeDelta, longitudeDelta };
}

import type { LatLng, Region } from 'react-native-maps';

export type MapInsets = { top: number; right: number; bottom: number; left: number };
export type MapSize = { width: number; height: number };
type LngLatBox = [west: number, south: number, east: number, north: number];

/** MapLibre counts zoom levels in 512 px tiles, Google and the app in 256 px tiles. */
export const toAppZoom = (zoom: number) => zoom + 1;
export const fromAppZoom = (zoom: number) => zoom - 1;

const MIN_SPAN_DEGREES = 0.002;

export function regionBox({ latitude, longitude, latitudeDelta, longitudeDelta }: Region): LngLatBox {
  return [longitude - longitudeDelta / 2, latitude - latitudeDelta / 2, longitude + longitudeDelta / 2, latitude + latitudeDelta / 2];
}

/** Bounding box that never collapses to a point, which would zoom in completely. */
export function coordinatesBox(coordinates: LatLng[]): LngLatBox {
  const latitudes = coordinates.map(point => point.latitude), longitudes = coordinates.map(point => point.longitude);
  const box: LngLatBox = [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)];
  for (const [low, high] of [[0, 2], [1, 3]] as const) {
    const missing = MIN_SPAN_DEGREES - (box[high] - box[low]);
    if (missing > 0) { box[low] -= missing / 2; box[high] += missing / 2; }
  }
  return box;
}

const TILE_SIZE = 512;
const mercatorX = (longitude: number) => (longitude + 180) / 360;
const mercatorY = (latitude: number) => (1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2;
const longitudeAt = (x: number) => x * 360 - 180;
const latitudeAt = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
const visibleSize = (size: MapSize, insets: MapInsets) => ({
  width: Math.max(1, size.width - insets.left - insets.right),
  height: Math.max(1, size.height - insets.top - insets.bottom),
});

/**
 * Camera that shows a box between the insets. Computed here instead of passing the insets to
 * MapLibre, because a changed inset reaches the native map later than a camera command.
 */
export function cameraForBox([west, south, east, north]: LngLatBox, size: MapSize, insets: MapInsets, minZoom: number, maxZoom: number) {
  const visible = visibleSize(size, insets);
  const left = mercatorX(west), right = mercatorX(east), top = mercatorY(north), bottom = mercatorY(south);
  const zoom = Math.max(minZoom, Math.min(maxZoom,
    Math.log2(Math.min(visible.width / (right - left), visible.height / (bottom - top)) / TILE_SIZE)));
  const world = TILE_SIZE * 2 ** zoom;
  const center: [longitude: number, latitude: number] = [
    longitudeAt((left + right) / 2 + (insets.right - insets.left) / 2 / world),
    latitudeAt((top + bottom) / 2 + (insets.bottom - insets.top) / 2 / world),
  ];
  return { center, zoom };
}

/** The visible region between the insets, as Google and Apple Maps report it. */
export function visibleRegion([longitude, latitude]: [number, number], zoom: number, size: MapSize, insets: MapInsets): Region {
  const world = TILE_SIZE * 2 ** zoom;
  const { width, height } = visibleSize(size, insets);
  const x = mercatorX(longitude) - (insets.right - insets.left) / 2 / world;
  const y = mercatorY(latitude) - (insets.bottom - insets.top) / 2 / world;
  return {
    latitude: latitudeAt(y),
    longitude: longitudeAt(x),
    latitudeDelta: latitudeAt(y - height / 2 / world) - latitudeAt(y + height / 2 / world),
    longitudeDelta: width / world * 360,
  };
}

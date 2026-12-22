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

/** The visible region between the insets, as Google and Apple Maps report it. */
export function visibleRegion(center: LatLng, zoom: number, size: MapSize, insets: MapInsets): Region {
  const world = 512 * 2 ** zoom;
  const width = Math.max(1, size.width - insets.left - insets.right);
  const height = Math.max(1, size.height - insets.top - insets.bottom);
  const y = (1 - Math.asinh(Math.tan(center.latitude * Math.PI / 180)) / Math.PI) / 2;
  const latitudeAt = (value: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * value))) * 180 / Math.PI;
  return {
    latitude: center.latitude,
    longitude: center.longitude,
    latitudeDelta: latitudeAt(y - height / 2 / world) - latitudeAt(y + height / 2 / world),
    longitudeDelta: width / world * 360,
  };
}

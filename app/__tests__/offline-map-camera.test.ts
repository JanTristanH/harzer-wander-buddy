import { cameraForBox, coordinatesBox, regionBox, visibleRegion } from '@/lib/offline-map-camera';

const size = { width: 400, height: 800 };
const insets = { top: 20, right: 10, bottom: 350, left: 30 };

it('shows a region between the insets and reports the same region back', () => {
  const region = { latitude: 51.8, longitude: 10.6, latitudeDelta: 0.02, longitudeDelta: 0.1 };
  const { center, zoom } = cameraForBox(regionBox(region), size, insets, 7, 18);
  // The sheet covers the lower part, so the map itself is centred further south.
  expect(center[1]).toBeLessThan(region.latitude);
  const visible = visibleRegion(center, zoom, size, insets);
  expect(visible.latitude).toBeCloseTo(region.latitude, 4);
  expect(visible.longitude).toBeCloseTo(region.longitude, 6);
  expect(visible.longitudeDelta).toBeCloseTo(region.longitudeDelta, 6);
  expect(visible.latitudeDelta).toBeGreaterThan(region.latitudeDelta);
});

it('does not zoom in completely on a single point', () => {
  const point = { latitude: 51.8, longitude: 10.6 };
  expect(cameraForBox(coordinatesBox([point]), size, insets, 7, 18).zoom).toBeLessThan(18);
});

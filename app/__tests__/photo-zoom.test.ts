import { clampZoom, containSize, MAX_PHOTO_ZOOM, toggleZoom, UNZOOMED, zoomAround } from '@/lib/photo-zoom';

const frame = { width: 400, height: 800 };
const spread = containSize(frame, 4 / 3);

test('fits a landscape spread into a portrait frame', () => {
  expect(spread).toEqual({ width: 400, height: 300 });
  expect(containSize(frame, 0)).toBe(frame);
});

test('limits the scale and keeps the photo edges inside the frame', () => {
  expect(clampZoom({ scale: 0.5, x: 30, y: 30 }, frame, spread)).toEqual(UNZOOMED);
  expect(clampZoom({ scale: 9, x: 0, y: 0 }, frame, spread).scale).toBe(MAX_PHOTO_ZOOM);
  // At 2× the spread is 800 × 600: it may move 200 sideways but not vertically.
  expect(clampZoom({ scale: 2, x: 500, y: 500 }, frame, spread)).toEqual({ scale: 2, x: 200, y: 0 });
  // At 4× it is 1600 × 1200 and may move 200 up or down.
  expect(clampZoom({ scale: 4, x: -900, y: -900 }, frame, spread)).toEqual({ scale: 4, x: -600, y: -200 });
});

test('keeps the point under the fingers in place while zooming', () => {
  const next = zoomAround({ scale: 1, x: 0, y: 0 }, 2, 100, -50);
  expect(next).toEqual({ scale: 2, x: -100, y: 50 });
  // The photo point at (100, -50) maps back to the same screen position.
  expect(next.x + next.scale * 100).toBe(100);
  expect(next.y + next.scale * -50).toBe(-50);
});

test('double tap zooms into the tapped point and resets when zoomed', () => {
  const zoomed = toggleZoom(UNZOOMED, 120, 0, frame, spread);
  expect(zoomed).toEqual({ scale: 2.5, x: -180, y: 0 });
  expect(toggleZoom(zoomed, 0, 0, frame, spread)).toEqual(UNZOOMED);
});

test('zoomAround keeps the photo still once the maximum zoom is reached', () => {
  const atLimit = { scale: MAX_PHOTO_ZOOM, x: 120, y: -40 };
  expect(zoomAround(atLimit, MAX_PHOTO_ZOOM * 1.2, 150, 90)).toEqual(atLimit);
  expect(zoomAround({ scale: 1, x: 0, y: 0 }, 0.5, 150, 90)).toEqual({ scale: 1, x: 0, y: 0 });
});

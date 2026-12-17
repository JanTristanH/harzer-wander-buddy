/** Zoom state of a photo, with the offset measured from the centre of its frame. */
export type PhotoZoom = { scale: number; x: number; y: number };
export type Size = { width: number; height: number };

export const MAX_PHOTO_ZOOM = 4;
export const DOUBLE_TAP_ZOOM = 2.5;
export const UNZOOMED: PhotoZoom = { scale: 1, x: 0, y: 0 };

/** Size of a photo with the given aspect ratio shown with `contain` inside `frame`. */
export function containSize(frame: Size, aspect: number): Size {
  'worklet';
  if (!aspect || !frame.width || !frame.height) return frame;
  return frame.width / frame.height > aspect
    ? { width: frame.height * aspect, height: frame.height }
    : { width: frame.width, height: frame.width / aspect };
}

/** Keeps the scale between 1 and the maximum and the photo edges inside the frame. */
export function clampZoom(zoom: PhotoZoom, frame: Size, photo: Size): PhotoZoom {
  'worklet';
  const scale = Math.min(MAX_PHOTO_ZOOM, Math.max(1, zoom.scale));
  const maxX = Math.max(0, (photo.width * scale - frame.width) / 2);
  const maxY = Math.max(0, (photo.height * scale - frame.height) / 2);
  return {
    scale,
    x: Math.min(maxX, Math.max(-maxX, zoom.x)),
    y: Math.min(maxY, Math.max(-maxY, zoom.y)),
  };
}

/**
 * Scales to `scale` (kept between 1 and the maximum) while the photo point under the focal point
 * (relative to the centre) stays put. Clamping first keeps the photo still at the zoom limit.
 */
export function zoomAround(zoom: PhotoZoom, requested: number, focalX: number, focalY: number): PhotoZoom {
  'worklet';
  const scale = Math.min(MAX_PHOTO_ZOOM, Math.max(1, requested));
  const factor = scale / zoom.scale;
  return { scale, x: focalX - factor * (focalX - zoom.x), y: focalY - factor * (focalY - zoom.y) };
}

/** Double tap: zoom in on the tapped point, or reset when already zoomed. */
export function toggleZoom(zoom: PhotoZoom, focalX: number, focalY: number, frame: Size, photo: Size): PhotoZoom {
  'worklet';
  if (zoom.scale > 1.01) return UNZOOMED;
  return clampZoom(zoomAround(zoom, DOUBLE_TAP_ZOOM, focalX, focalY), frame, photo);
}

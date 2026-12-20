import type { Stampbox } from './api';
import { isSpecialStamp } from './stamp-catalog';

export const columns = 3;
export const rows = 4;

export type Point = { x: number; y: number };
export type PhotoPixels = { data: Uint8Array; width: number; height: number };

export function defaultCorners(side: number, pages: number): Point[] {
  const left = pages === 1 ? 0 : side === 0 ? 0.045 : 0.5;
  const right = pages === 1 ? 1 : side === 0 ? 0.5 : 0.955;
  const top = pages === 1 ? 0 : 0.09;
  const bottom = pages === 1 ? 1 : 0.96;
  return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
}

// Map the rectangular grid onto a photographed page using a projective transform.
export function pageProjection([a, b, c, d]: Point[]) {
  const dx = a.x - b.x + c.x - d.x;
  const dy = a.y - b.y + c.y - d.y;
  const det = (b.x - c.x) * (d.y - c.y) - (d.x - c.x) * (b.y - c.y);
  const g = (dx * (d.y - c.y) - dy * (d.x - c.x)) / det;
  const h = (dy * (b.x - c.x) - dx * (b.y - c.y)) / det;
  return (u: number, v: number) => {
    const w = 1 + g * u + h * v;
    return {
      x: (a.x * (1 - u - v) + b.x * (1 + g) * u + d.x * (1 + h) * v) / w,
      y: (a.y * (1 - u - v) + b.y * (1 + g) * u + d.y * (1 + h) * v) / w,
    };
  };
}

export function detectInk({ data, width, height }: PhotoPixels, corners = defaultCorners(0, 1)) {
  const project = pageProjection(corners);
  return Array.from({ length: columns * rows }, (_, index) => {
    // Look for fine strokes in several parts of the field. Smooth shading,
    // a printed frame or a single line of handwriting should not fill a cell.
    const samples = new Uint8Array(48 * 48);
    const regions = new Uint16Array(16);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const p = project((index % columns + 0.1 + x / 60) / columns,
          (Math.floor(index / columns) + 0.19 + y / 68) / rows);
        const offset = (Math.floor(p.y * height) * width + Math.floor(p.x * width)) * 4;
        const light = (data[offset] * 3 + data[offset + 1] * 6 + data[offset + 2]) / 10;
        const at = y * 48 + x;
        samples[at] = light;
        const dx = x >= 2 ? Math.abs(light - samples[at - 2]) : 0;
        const dy = y >= 2 ? Math.abs(light - samples[at - 96]) : 0;
        if (Math.max(dx, dy) > Math.max(12, light * 0.112)) {
          regions[Math.floor(y / 12) * 4 + Math.floor(x / 12)]++;
        }
      }
    }
    const marked = Array.from(regions, n => n >= 14);
    const count = marked.filter(Boolean).length;
    return count >= 7 && (count >= 9 || [5, 6, 9, 10].some(i => marked[i]));
  });
}

export function indexBookletStamps(stamps: Stampbox[]): ReadonlyMap<number, Stampbox> {
  const index = new Map<number, Stampbox>();
  for (const stamp of stamps) {
    if (isSpecialStamp(stamp)) continue;
    const number = Number(stamp.number);
    const current = index.get(number);
    if (!current || (stamp.hasVisited && !current.hasVisited)) index.set(number, stamp);
  }
  return index;
}

export function bookletPage(index: ReadonlyMap<number, Stampbox>, first: number) {
  return Array.from({ length: rows * columns }, (_, i) => index.get(first + i));
}

export function validCorners(points: Point[]) {
  return points.length === 4 && points[1].x > points[0].x && points[2].x > points[3].x &&
    points[3].y > points[0].y && points[2].y > points[1].y && points.every((a, i) => {
    const b = points[(i + 1) % 4];
    const c = points[(i + 2) % 4];
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0.015;
  });
}

// Estimate the spread from the green heading above the boxes, when fully visible.
export function spreadCorners({ data, width, height }: PhotoPixels, side: number) {
  const edges: number[] = [];
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height * 0.24; y++) {
      const i = (y * width + x) * 4;
      if (data[i + 1] > data[i] + 12 && data[i + 1] > data[i + 2] + 8) edges[x] = y;
    }
  }
  const found = Object.keys(edges).map(Number);
  if (found.length < width * 0.6) return defaultCorners(side, 2);
  const left = found[Math.floor(found.length * 0.014)] / width;
  const right = found[Math.floor(found.length * 0.986)] / width;
  const middle = (left + right) / 2;
  const x1 = side ? middle : left;
  const x2 = side ? right : middle;
  function top(x: number) {
    const local = found.filter(i => Math.abs(i / width - x) < 0.04).map(i => edges[i]).sort((a, b) => a - b);
    return local.length ? local[Math.floor(local.length / 2)] / height + 0.012 : 0.09;
  }
  const y1 = top(x1);
  const y2 = top(x2);
  const h = (x2 - x1) * width / height * rows / columns;
  return [{ x: x1, y: y1 }, { x: x2, y: y2 },
    { x: x2, y: Math.min(1, y2 + h) }, { x: x1, y: Math.min(1, y1 + h) }];
}

export type Capture = { uri: string; first: string; spread: boolean };
export type ScanPage = { source: Capture; uri: string; aspect: number; first: number; corners: Point[]; ink: boolean[] };

export function nextFirst(batch: Capture[]) {
  const last = batch[batch.length - 1];
  if (!last) return '1';
  const next = Number(last.first) + (last.spread ? 24 : 12);
  return /^\d{1,3}$/.test(last.first) && Number(last.first) > 0 && next <= 222 ? String(next) : '';
}

export function scanPages(photo: Capture, pixels: PhotoPixels, uri: string): ScanPage[] {
  const first = Number(photo.first);
  const sides = photo.spread && first + 12 <= 222 ? [0, 1] : [0];
  return sides.map(side => {
    const corners = photo.spread ? spreadCorners(pixels, side) : defaultCorners(0, 1);
    return { source: photo, uri, aspect: pixels.width / pixels.height, first: first + side * 12, corners, ink: detectInk(pixels, corners) };
  });
}

export function selectedStamps(pages: ScanPage[], index: ReadonlyMap<number, Stampbox>, saved: string[]) {
  const selection = new Map<number, Stampbox>();
  for (const page of pages) {
    for (let i = 0; i < rows * columns; i++) {
      if (!page.ink[i]) continue;
      const number = page.first + i;
      const stamp = index.get(number);
      if (stamp && !stamp.hasVisited && !saved.includes(stamp.ID)) selection.set(number, stamp);
    }
  }
  return [...selection.values()];
}

// Keep manually entered starts when the preceding page count changes.
export function editCapture(batch: Capture[], index: number, patch: Partial<Capture>) {
  const next = [...batch];
  next[index] = { ...batch[index], ...patch };
  for (let i = index + 1; i < next.length; i++) {
    if (batch[i].first !== nextFirst([batch[i - 1]])) break;
    const first = nextFirst([next[i - 1]]);
    if (first === next[i].first) break;
    next[i] = { ...next[i], first };
  }
  return next;
}

import type { Stampbox } from './api';
import type { TextLine } from './booklet-dates';
import { isSpecialStamp } from './stamp-catalog';

export const columns = 3;
export const rows = 4;
// The regular stamps are numbered 1 to 222.
const lastNumber = 222;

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
        const px = Math.min(width - 1, Math.max(0, Math.floor(p.x * width)));
        const py = Math.min(height - 1, Math.max(0, Math.floor(p.y * height)));
        const offset = (py * width + px) * 4;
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

const isGreen = (r: number, g: number, b: number) => g > r + 12 && g > b + 8;
const isPaper = (r: number, g: number, b: number) =>
  (r * 3 + g * 6 + b) / 10 > 145 && Math.max(r, g, b) - Math.min(r, g, b) < 70 && r >= b - 10 && !isGreen(r, g, b);

function sampler({ data, width, height }: PhotoPixels) {
  const step = Math.max(1, Math.round(Math.max(width, height) / 400));
  const w = Math.floor(width / step);
  const h = Math.floor(height / step);
  const at = (x: number, y: number) => (Math.floor(y * step) * width + Math.floor(x * step)) * 4;
  return {
    w, h,
    green: (x: number, y: number) => { const i = at(x, y); return isGreen(data[i], data[i + 1], data[i + 2]); },
    paper: (x: number, y: number) => { const i = at(x, y); return isPaper(data[i], data[i + 1], data[i + 2]); },
  };
}

function hull(points: Point[]) {
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => list.reduce<Point[]>((out, p) => {
    while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
    out.push(p);
    return out;
  }, []);
  return [...half(points).slice(0, -1), ...half([...points].reverse()).slice(0, -1)];
}

// Smallest rectangle around a convex outline.
function enclosingRect(points: Point[]) {
  let best: Point[] = [];
  let area = Infinity;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) return;
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of points) {
      const u = p.x * ux + p.y * uy;
      const v = p.y * ux - p.x * uy;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    if ((maxU - minU) * (maxV - minV) >= area) return;
    area = (maxU - minU) * (maxV - minV);
    best = [[minU, minV], [maxU, minV], [maxU, maxV], [minU, maxV]]
      .map(([u, v]) => ({ x: u * ux - v * uy, y: u * uy + v * ux }));
  });
  return best;
}

// Clockwise quarter turns that bring the green heading of the booklet to the top.
// The booklet is the largest light area; the side with green along it is the top.
export function bookletTurns(pixels: PhotoPixels) {
  const { w, h, green, paper } = sampler(pixels);
  const label = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  let best = 0;
  let bestSize = 0;
  for (let start = 0, id = 1; start < w * h; start++) {
    if (label[start] || !paper(start % w, Math.floor(start / w))) continue;
    let size = 0;
    let end = 0;
    queue[end++] = start;
    label[start] = id;
    const visit = (qx: number, qy: number) => {
      const q = qy * w + qx;
      if (qx < 0 || qy < 0 || qx >= w || qy >= h || label[q]) return;
      if (!paper(qx, qy)) return;
      label[q] = id;
      queue[end++] = q;
    };
    while (size < end) {
      const p = queue[size++];
      const x = p % w;
      const y = (p - x) / w;
      visit(x - 1, y); visit(x + 1, y); visit(x, y - 1); visit(x, y + 1);
    }
    if (size > bestSize) {
      best = id;
      bestSize = size;
    }
    id++;
  }
  if (bestSize < w * h * 0.04) return 0;
  // The topmost and lowest paper point per column span the same outline as the whole area.
  const outline: Point[] = [];
  for (let x = 0; x < w; x++) {
    let first = -1;
    let last = -1;
    for (let y = 0; y < h; y++) {
      if (label[y * w + x] !== best) continue;
      if (first < 0) first = y;
      last = y;
    }
    if (first >= 0) outline.push({ x: x + 0.5, y: first + 0.5 }, { x: x + 0.5, y: last + 0.5 });
  }
  const rect = enclosingRect(hull(outline));
  if (rect.length < 4) return 0;
  const center = { x: rect.reduce((sum, p) => sum + p.x / 4, 0), y: rect.reduce((sum, p) => sum + p.y / 4, 0) };
  const sides = rect.map((a, i) => {
    const b = rect[(i + 1) % 4];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const depth = 2 * Math.hypot(mid.x - center.x, mid.y - center.y);
    if (!depth) return { hits: 0, nx: 0, ny: 0 };
    const nx = (mid.x - center.x) / (depth / 2);
    const ny = (mid.y - center.y) / (depth / 2);
    let hits = 0;
    for (let s = 0; s < 40; s++) {
      const t = (s + 0.5) / 40;
      for (let d = -0.03; d <= 0.08; d += 0.01) {
        const x = a.x + (b.x - a.x) * t + nx * d * depth;
        const y = a.y + (b.y - a.y) * t + ny * d * depth;
        if (x >= 0 && y >= 0 && x < w && y < h && green(x, y)) {
          hits++;
          break;
        }
      }
    }
    return { hits, nx, ny };
  });
  const [top, second] = [...sides].sort((a, b) => b.hits - a.hits);
  // Green all around, such as grass, says nothing about the direction.
  if (top.hits < 16 || top.hits - second.hits < 8) return 0;
  return Math.abs(top.ny) >= Math.abs(top.nx) ? (top.ny < 0 ? 0 : 2) : (top.nx < 0 ? 1 : 3);
}

function fitLine(points: Point[]) {
  let current = points;
  let line = { a: 0, b: 0 };
  for (let round = 0; round < 3 && current.length > 1; round++) {
    const mx = current.reduce((sum, p) => sum + p.x, 0) / current.length;
    const my = current.reduce((sum, p) => sum + p.y, 0) / current.length;
    const sxx = current.reduce((sum, p) => sum + (p.x - mx) ** 2, 0);
    const b = sxx ? current.reduce((sum, p) => sum + (p.x - mx) * (p.y - my), 0) / sxx : 0;
    line = { a: my - b * mx, b };
    const errors = current.map(p => Math.abs(p.y - line.a - line.b * p.x));
    const limit = Math.max(1.5, 2 * [...errors].sort((x, y) => x - y)[Math.floor(errors.length / 2)]);
    current = current.filter((_, i) => errors[i] <= limit);
  }
  return line;
}

// Locate the boxes of an upright booklet below the lower edge of its green heading,
// also when the booklet covers only part of the photo.
export function bookletCorners(pixels: PhotoPixels, pages: number) {
  const { w, h, green, paper } = sampler(pixels);
  const run = Math.max(3, Math.round(h * 0.04));
  // The heading is a solid band; the thin ring of a green stamp is not.
  const band = Math.max(2, Math.round(h * 0.008));
  const edge: Point[] = [];
  for (let x = 0; x < w; x++) {
    for (let y = band; y < h - run; y++) {
      if (!green(x, y) || green(x, y + 1)) continue;
      let solid = true;
      for (let k = 1; k < band && solid; k++) solid = green(x, y - k);
      if (!solid) continue;
      let light = 0;
      for (let k = 1; k <= run; k++) if (paper(x, y + k)) light++;
      if (light >= run * 0.8) {
        edge.push({ x, y: y + 1 });
        break;
      }
    }
  }
  if (edge.length < w * 0.15) return null;
  // Lower layers or a green cover beside the booklet do not line up with the heading.
  const line = fitLine(edge);
  const inside = edge.filter(p => Math.abs(p.y - line.a - line.b * p.x) < h * 0.03);
  const left = inside[Math.floor(inside.length * 0.02)]?.x;
  const right = inside[Math.ceil(inside.length * 0.98) - 1]?.x + 1;
  if (!(right - left >= w * 0.25)) return null;
  const span = (right - left) / pages;
  const result = Array.from({ length: pages }, (_, side) => {
    const x1 = left + side * span;
    const x2 = x1 + span;
    const part = inside.filter(p => p.x >= x1 + span * 0.05 && p.x <= x2 - span * 0.05);
    if (part.length < span * 0.3) return null;
    const { a, b } = fitLine(part);
    // Twelve fields of about equal width and height fill a 3:4 area below the heading.
    const depth = span * rows / columns;
    const down = { x: -b * depth, y: depth };
    const top = [{ x: x1, y: a + b * x1 }, { x: x2, y: a + b * x2 }];
    const corners = [top[0], top[1], { x: top[1].x + down.x, y: top[1].y + down.y }, { x: top[0].x + down.x, y: top[0].y + down.y }]
      .map(p => ({ x: p.x / w, y: p.y / h }));
    // A green spot that is no heading can put the fields far outside the photo.
    return corners.every(p => p.x > -0.05 && p.x < 1.05 && p.y > -0.05 && p.y < 1.08) ? corners : null;
  });
  return result.every(Boolean) ? result as Point[][] : null;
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

// Share of light paper inside a quad, sampled on a coarse grid.
function paperShare(pixels: PhotoPixels, corners: Point[]) {
  const { w, h, paper } = sampler(pixels);
  const project = pageProjection(corners);
  let hits = 0;
  let total = 0;
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 24; x++) {
      const p = project((x + 0.5) / 24, (y + 0.5) / 32);
      total++;
      if (p.x >= 0 && p.y >= 0 && p.x < 1 && p.y < 1 && paper(p.x * w, p.y * h)) hits++;
    }
  }
  return hits / total;
}

// Whether the upright booklet is a spread, judged by the paper below its heading
// instead of the photo format: a spread turned into a portrait photo is still a spread.
// Returns null when the photo does not tell.
export function bookletSpread(pixels: PhotoPixels) {
  const single = bookletCorners(pixels, 1)?.[0];
  const double = bookletCorners(pixels, 2);
  if (!single || !double) return null;
  // One page as tall as the whole heading is wide reaches past the paper of a spread.
  if (paperShare(pixels, single) >= 0.6) return false;
  return Math.min(...double.map(corners => paperShare(pixels, corners))) >= 0.75 ? true : null;
}

// Clockwise quarter turns that bring the top edge (first to second corner) of marked
// pass corners to the top. `aspect` is the photo's width divided by its height.
export function cornerTurns([a, b]: Point[], aspect: number) {
  const angle = Math.atan2(b.y - a.y, (b.x - a.x) * aspect) * 180 / Math.PI;
  return ((-Math.round(angle / 90)) % 4 + 4) % 4;
}

// Normalized points after turning the photo clockwise by quarter turns.
export function turnPoints(points: Point[], turns: number) {
  return points.map(point => {
    let p = point;
    for (let i = 0; i < turns % 4; i++) p = { x: 1 - p.y, y: p.x };
    return p;
  });
}

// Four pass corners, tapped clockwise from the top left of the green heading.
export function validPass(points: Point[], aspect: number) {
  return points.length === 4 && validCorners(turnPoints(points, cornerTurns(points, aspect)));
}

function passSize([a, b, c, d]: Point[], aspect: number) {
  const length = (p: Point, q: Point) => Math.hypot((q.x - p.x) * aspect, q.y - p.y);
  return { width: (length(a, b) + length(d, c)) / 2, height: (length(a, d) + length(b, c)) / 2 };
}

// A wider than tall pass is opened to a spread.
export function passSpread(corners: Point[], aspect: number) {
  const { width, height } = passSize(corners, aspect);
  return width > height * 1.05;
}

// Fields of an upright pass from its outer corners. The fields fill each page down to
// its lower edge and are 4:3 tall, so the heading and pages stacked below it, both above
// the fields, do not matter.
export function passPages(corners: Point[], aspect: number, pages: number) {
  const { width, height } = passSize(corners, aspect);
  const project = pageProjection(corners);
  const inset = 0.012;
  const bottom = 0.99;
  return Array.from({ length: pages }, (_, side) => {
    const left = (side + inset) / pages;
    const right = (side + 1 - inset) / pages;
    const top = Math.max(0, bottom - (right - left) * width * rows / columns / height);
    return [project(left, top), project(right, top), project(right, bottom), project(left, bottom)];
  });
}

// Index of the corner within `radius` (in photo heights) of a touch, the closest one first; -1 if none.
export function nearestCorner(points: Point[], touch: Point, aspect: number, radius = 0.09) {
  let best = -1;
  let distance = radius;
  points.forEach((p, i) => {
    const d = Math.hypot((p.x - touch.x) * aspect, p.y - touch.y);
    if (d <= distance) {
      best = i;
      distance = d;
    }
  });
  return best;
}

// Field grids of marked pass corners, drawn on the photo as marked: turned upright,
// laid out and turned back.
export function passGrids(corners: Point[], aspect: number) {
  const turns = cornerTurns(corners, aspect);
  const upright = turnPoints(corners, turns);
  const uprightAspect = turns % 2 ? 1 / aspect : aspect;
  const pages = passSpread(upright, uprightAspect) ? 2 : 1;
  return passPages(upright, uprightAspect, pages).map(quad => turnPoints(quad, (4 - turns) % 4));
}

// Lines of a 3 × 4 grid inside a quad; a projective map keeps them straight.
export function gridLines(corners: Point[]) {
  const project = pageProjection(corners);
  return [
    ...Array.from({ length: columns + 1 }, (_, i) => [project(i / columns, 0), project(i / columns, 1)]),
    ...Array.from({ length: rows + 1 }, (_, i) => [project(0, i / rows), project(1, i / rows)]),
  ];
}

// Crop of marked pass corners on the upright photo, as fractions, with a small margin.
export function cornerBounds(points: Point[], margin = 0.015) {
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const x = Math.max(0, Math.min(...xs) - margin);
  const y = Math.max(0, Math.min(...ys) - margin);
  return { x, y, width: Math.min(1, Math.max(...xs) + margin) - x, height: Math.min(1, Math.max(...ys) + margin) - y };
}

// `auto` marks a page count still derived from the photo, not chosen by hand.
// `upright` marks a photo turned by hand, `corners` the pass corners marked by hand.
// `numbered` marks a first number entered by hand or read from the photo, not just counted on.
// `special` marks pages for special stamps, chosen by hand: their fields have no number, and `first`
// only keeps the place in the count.
export type Capture = {
  uri: string; first: string; spread: boolean; auto?: boolean; upright?: boolean; aspect?: number; corners?: Point[];
  numbered?: boolean; special?: boolean;
};
// `ink` are the chosen fields: what was `found` in the photo, except for the fields `edited` by hand.
// `lines` is the text read in the whole photo.
export type ScanPage = {
  source: Capture; uri: string; aspect: number; first: number; corners: Point[]; ink: boolean[]; found?: boolean[]; edited?: boolean[];
  lines?: TextLine[];
};

export function nextFirst(batch: Capture[]) {
  const last = batch[batch.length - 1];
  if (!last) return '1';
  if (last.special) return last.first;
  const next = Number(last.first) + (last.spread ? 24 : 12);
  return /^\d{1,3}$/.test(last.first) && Number(last.first) > 0 && next <= 222 ? String(next) : '';
}

// A spread at the end of the booklet has no numbered fields on its right side.
const photoSides = (photo: Capture) => photo.spread && (photo.special || Number(photo.first) + 12 <= lastNumber) ? 2 : 1;

// Ink in the fields of a page. What is printed behind the last number is unknown, and printed text
// looks like a stamp there, so those fields are left to the user.
export function pageInk(pixels: PhotoPixels, corners: Point[], first: number, special?: boolean) {
  const found = detectInk(pixels, corners);
  return { found, ink: found.map((ink, i) => ink && (!!special || first + i <= lastNumber)), edited: undefined };
}

// The same page with another number or kind. Fields changed by hand stay as chosen, all others
// follow what was found in the photo.
export function movePage(page: ScanPage, source: Capture, first: number): ScanPage {
  const found = page.found ?? page.ink;
  return { ...page, source, first, ink: page.ink.map((ink, i) => page.edited?.[i] ? ink : found[i] && (!!source.special || first + i <= lastNumber)) };
}

// `marked` are the pass corners on the upright photo, when marked by hand.
export function scanPages(photo: Capture, pixels: PhotoPixels, uri: string, marked?: Point[]): ScanPage[] {
  const first = Number(photo.first);
  const found = marked ? passPages(marked, pixels.width / pixels.height, photo.spread ? 2 : 1)
    : bookletCorners(pixels, photo.spread ? 2 : 1);
  return Array.from({ length: photoSides(photo) }, (_, side) => {
    const corners = found?.[side] ?? (photo.spread ? spreadCorners(pixels, side) : defaultCorners(0, 1));
    return { source: photo, uri, aspect: pixels.width / pixels.height, first: first + side * 12, corners,
      ...pageInk(pixels, corners, first + side * 12, photo.special) };
  });
}

export function selectedStamps(pages: ScanPage[], index: ReadonlyMap<number, Stampbox>, saved: string[]) {
  const selection = new Map<number, Stampbox>();
  for (const page of pages) {
    if (page.source.special) continue;
    for (let i = 0; i < rows * columns; i++) {
      if (!page.ink[i]) continue;
      const number = page.first + i;
      const stamp = index.get(number);
      if (stamp && !stamp.hasVisited && !saved.includes(stamp.ID)) selection.set(number, stamp);
    }
  }
  return [...selection.values()];
}

// Stamps found in fields that belong to no location: on pages for special stamps, or at a number
// the app does not know. A number photographed twice counts once.
export function unassignedStamps(pages: ScanPage[], index: ReadonlyMap<number, Stampbox>) {
  const numbers = new Set<number>();
  let special = 0;
  for (const page of pages) {
    page.ink.forEach((ink, i) => {
      if (!ink) return;
      if (page.source.special) special++;
      else if (!index.has(page.first + i)) numbers.add(page.first + i);
    });
  }
  return special + numbers.size;
}

// Fields behind the last number that look stamped but were left to the user, who has not touched them yet.
export function untouchedFinds(page: ScanPage) {
  return page.source.special || !page.found ? 0
    : page.found.filter((found, i) => found && page.first + i > lastNumber && !page.ink[i] && !page.edited?.[i]).length;
}

// Keep manually entered starts when the preceding page count changes.
export function editCapture(batch: Capture[], index: number, patch: Partial<Capture>) {
  const next = [...batch];
  next[index] = { ...batch[index], ...patch };
  for (let i = index + 1; i < next.length; i++) {
    if (batch[i].numbered || batch[i].first !== nextFirst([batch[i - 1]])) break;
    const first = nextFirst([next[i - 1]]);
    if (first === next[i].first) break;
    next[i] = { ...next[i], first };
  }
  return next;
}

// First numbers of all pages of the booklet.
export const pageStarts = Array.from({ length: Math.ceil(222 / (rows * columns)) }, (_, i) => i * rows * columns + 1);

// Changes a photo while its pages are read. Counting on past the last stamp gives no number;
// such following photos keep theirs instead of losing it.
export function updateCapture(batch: Capture[], index: number, patch: Partial<Capture>) {
  return editCapture(batch, index, patch).map((photo, i) => photo.first ? photo : batch[i]);
}

// Gives a scanned page another first number. The other side of its photo and following photos
// that were counted on from it move along, with the fields chosen so far. Pages of a photo that
// gains or loses a side are left out, so the photo is read again.
export function renumberPage(batch: Capture[], pages: ScanPage[], page: ScanPage, first: number, special = false) {
  const index = batch.indexOf(page.source);
  const next = updateCapture(batch, index, { first: String(Number(page.source.first) + first - page.first), numbered: true, special });
  return {
    batch: next,
    pages: pages.flatMap(item => {
      const source = next[batch.indexOf(item.source)];
      if (source === item.source) return [item];
      if (photoSides(source) !== photoSides(item.source)) return [];
      return [movePage(item, source, item.first + Number(source.first) - Number(item.source.first))];
    }),
  };
}

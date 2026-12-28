// Reads which page of the booklet a photo shows from the small labels ("Stempel 193") printed
// above the fields. No general text recognition: the word is known and there are only 19 pages,
// so comparing with rendered glyphs is enough, runs on the device and needs no native library.
import glyphs from './booklet-label-glyphs.json';
import { columns, pageProjection, pageStarts, rows, type Point } from './booklet-scan';

// Brightness of a grey patch of a photo, row by row.
type Patch = { width: number; height: number; data: Float32Array };

/** Brightness (0 to 255) at a point given as fractions of the upright photo. */
export type PhotoLight = (x: number, y: number) => number;

// Part of a field in which its label is searched, as fractions of the field. The upper edge of
// the grid is the green heading, so the labels lie a little lower in the first row.
export const labelArea = { left: -0.08, top: -0.12, width: 0.72, height: 0.46 };
// Width of a field in pixels when its label has the size of the glyph bitmaps.
const fieldWidth = 336;
const searchScales = [0.9, 1, 1.1];
const fineScales = [0.95, 0.975, 1, 1.025, 1.05];
// Distance from the start of the word to its number, and between digits.
const numberStart = 79;
const digitStep = 11.1;
const minWordMatch = 0.6;
const minLabels = 3;
const maxLabels = 12;
const minNumberMatch = 0.65;
// Lead over the second best page, relaxed as more labels agree on it.
const minLead = 0.2;

function decode(pixels: string, width: number): Patch {
  return { width, height: pixels.length / width, data: Float32Array.from(pixels, c => -parseInt(c, 16)) };
}

function half({ width, height, data }: Patch): Patch {
  const w = width >> 1;
  const h = height >> 1;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * 2 * width + x * 2;
      out[y * w + x] = (data[at] + data[at + 1] + data[at + width] + data[at + width + 1]) / 4;
    }
  }
  return { width: w, height: h, data: out };
}

const word = decode(glyphs.word.pixels, glyphs.word.width);
const halfWord = half(word);
const digits = glyphs.digits.pixels.map(pixels => decode(pixels, glyphs.digits.width));

// The number as printed behind the word. Shorter numbers keep the blank paper behind them,
// so that 19 does not match the beginning of 193.
function numberPatch(number: number): Patch {
  const width = Math.ceil(digitStep * 3) + 1;
  const data = new Float32Array(width * word.height);
  [...String(number)].forEach((digit, i) => {
    const glyph = digits[Number(digit)];
    const left = Math.round(i * digitStep);
    for (let y = 0; y < glyph.height; y++) {
      for (let x = 0; x < glyph.width; x++) data[y * width + left + x] += glyph.data[y * glyph.width + x];
    }
  });
  return { width, height: word.height, data };
}

// Best normalized correlation of a template within a range of positions. Runs for thousands of
// positions per label: summed areas give the brightness below the template at once, and only the
// inked pixels of the template, about a third, count for the product.
function match(patch: Patch, template: Patch, x0: number, x1: number, y0: number, y1: number) {
  const { width: w, height: h, data: t } = template;
  const n = w * h;
  let meanT = 0;
  for (let i = 0; i < n; i++) meanT += t[i] / n;
  let normT = 0;
  for (let i = 0; i < n; i++) normT += (t[i] - meanT) ** 2;
  const offsets: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!t[i]) continue;
    offsets.push(Math.floor(i / w) * patch.width + i % w);
    weights.push(t[i]);
  }
  const left = Math.max(0, x0);
  const top = Math.max(0, y0);
  const right = Math.min(patch.width - w, x1);
  const bottom = Math.min(patch.height - h, y1);
  let best = { score: -1, x: 0, y: 0 };
  if (right < left || bottom < top) return best;
  // Sums of all pixels above and to the left, within the searched part of the patch.
  const stride = right - left + w + 1;
  const sums = new Float64Array(stride * (bottom - top + h + 1));
  const squares = new Float64Array(sums.length);
  for (let i = stride, y = top; i < sums.length; i += stride, y++) {
    let sum = 0;
    let square = 0;
    for (let u = 1; u < stride; u++) {
      const p = patch.data[y * patch.width + left + u - 1];
      sum += p;
      square += p * p;
      sums[i + u] = sums[i + u - stride] + sum;
      squares[i + u] = squares[i + u - stride] + square;
    }
  }
  const below = h * stride;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const i = (y - top) * stride + x - left;
      const sum = sums[i + below + w] - sums[i + below] - sums[i + w] + sums[i];
      const norm = squares[i + below + w] - squares[i + below] - squares[i + w] + squares[i] - sum * sum / n;
      let score = 0;
      if (norm > n) {
        const start = y * patch.width + x;
        let product = 0;
        for (let k = 0; k < offsets.length; k++) product += patch.data[start + offsets[k]] * weights[k];
        score = (product - sum * meanT) / Math.sqrt(norm * normT);
      }
      if (score > best.score) best = { score, x, y };
    }
  }
  return best;
}

// With `word`, the expected position of the word, only the pixels compared around it are filled in.
function samplePatch(light: PhotoLight, corners: Point[], field: number, scale: number, word?: { x: number; y: number }): Patch {
  const project = pageProjection(corners);
  const size = fieldWidth * scale;
  const width = Math.round(labelArea.width * size);
  const height = Math.round(labelArea.height * size);
  const data = new Float32Array(width * height);
  const [x0, x1] = word ? [Math.max(0, word.x - 4), Math.min(width, word.x + numberStart + 42)] : [0, width];
  const [y0, y1] = word ? [Math.max(0, word.y - 5), Math.min(height, word.y + glyphs.height + 5)] : [0, height];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = project((field % columns + labelArea.left + x / size) / columns,
        (Math.floor(field / columns) + labelArea.top + y / size) / rows);
      data[y * width + x] = light(p.x, p.y);
    }
  }
  return { width, height, data };
}

// How well the label of a field matches the number it has on each page, or null without a label.
function readLabel(light: PhotoLight, corners: Point[], field: number) {
  let found = { score: -1, x: 0, y: 0, scale: 1 };
  for (const scale of searchScales) {
    const patch = half(samplePatch(light, corners, field, scale));
    const at = match(patch, halfWord, 0, Infinity, 0, Infinity);
    if (at.score > found.score) found = { ...at, scale };
  }
  let label = { score: -1, x: 0, y: 0, patch: null as Patch | null };
  for (const fine of fineScales) {
    const scale = found.scale * fine;
    const x = Math.round(found.x * 2 * fine);
    const y = Math.round(found.y * 2 * fine);
    const patch = samplePatch(light, corners, field, scale, { x, y });
    const at = match(patch, word, x - 3, x + 3, y - 3, y + 3);
    if (at.score > label.score) label = { ...at, patch };
  }
  if (!label.patch || label.score < minWordMatch) return null;
  const { patch, x, y } = label;
  return pageStarts.map(first => first + field > 222 ? 0
    : match(patch, numberPatch(first + field), x + numberStart - 2, x + numberStart + 2, y - 1, y + 1).score);
}

/**
 * First number of the photographed page or spread, or null if the labels do not clearly say so.
 * `sides` are the pages from left to right; `loadLight` gives the photo around the label of a field.
 * `onField` hears the count of each field before it is read and can stop the reading by throwing.
 */
export async function readFirstNumber(
  sides: { corners: Point[]; ink: boolean[] }[],
  loadLight: (side: number, field: number) => Promise<PhotoLight>,
  onField?: (count: number) => void
) {
  // Free fields first, because stamps and dates often cover the label, and all sides in turn.
  const fields = sides.flatMap(({ ink }, side) => ink.map((marked, field) => ({ side, field, marked })))
    .sort((a, b) => Number(a.marked) - Number(b.marked) || a.field - b.field || a.side - b.side)
    .slice(0, maxLabels);
  const totals = pageStarts.map(() => 0);
  let labels = 0;
  for (const [i, { side, field }] of fields.entries()) {
    onField?.(i + 1);
    const scores = readLabel(await loadLight(side, field), sides[side].corners, field);
    if (!scores) continue;
    labels++;
    // The right page continues the left one.
    for (let i = 0; i < totals.length; i++) totals[i] += scores[i + side] ?? 0;
    const order = totals.map((_, i) => i).sort((a, b) => totals[b] - totals[a]);
    const best = totals[order[0]] / labels;
    const lead = best - totals[order[1]] / labels;
    // Every label repeats the same answer, so a few clear ones are enough.
    if (labels >= minLabels && best >= minNumberMatch && lead * Math.sqrt(labels) >= minLead) return pageStarts[order[0]];
  }
  return null;
}

import type { Stampbox } from './api';
import { isSpecialStamp } from './stamp-catalog';

export const columns = 3;
export const rows = 4;

// Measure contrast within each field so shadows across the page don't count as ink.
// Ignore the printed label and the borders between fields.
export function detectInk({ data, width, height }: { data: Uint8Array; width: number; height: number }) {
  return Array.from({ length: columns * rows }, (_, index) => {
    const histogram = new Uint32Array(256);
    let count = 0;
    for (let y = 0; y < 48; y++) {
      const py = Math.floor((Math.floor(index / columns) + 0.23 + y / 72) * height / rows);
      for (let x = 0; x < 48; x++) {
        const px = Math.floor((index % columns + 0.13 + x / 65) * width / columns);
        const offset = (py * width + px) * 4;
        histogram[(data[offset] * 3 + data[offset + 1] * 6 + data[offset + 2]) / 10 | 0]++;
        count++;
      }
    }
    let paper = 255;
    let bright = 0;
    while (paper > 0 && (bright += histogram[paper]) < count * 0.2) paper--;
    let ink = 0;
    for (let i = 0; i < paper - 44; i++) ink += histogram[i];
    return ink > count * 0.045;
  });
}

export function bookletPage(stamps: Stampbox[], first: number) {
  const regular = stamps.filter(s => !isSpecialStamp(s));
  return Array.from({ length: rows * columns }, (_, i) => {
    const matches = regular.filter(s => Number(s.number) === first + i);
    return matches.find(s => s.hasVisited) ?? matches[0];
  });
}

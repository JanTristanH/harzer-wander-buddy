import { requireOptionalNativeModule } from 'expo';

import { columns, pageProjection, rows, type Point } from './booklet-scan';

/** A line of text in the upright photo. The box is given as fractions of the photo. */
export type TextLine = { text: string; x: number; y: number; width: number; height: number };

type TextRecognition = { recognize(uri: string, turns: number): Promise<TextLine[]> };

/**
 * Text in the photo, read on this device. Empty where that is not possible: on the web, on Android,
 * whose recognizer takes a handwritten 1 for a 4, and in builds without the native module.
 */
export async function readTextLines(uri: string, turns: number): Promise<TextLine[]> {
  try {
    return await requireOptionalNativeModule<TextRecognition>('HwbTextRecognition')?.recognize(uri, turns) ?? [];
  } catch {
    return [];
  }
}

// The Harzer Wandernadel exists since 2006.
const firstYear = 2006;

/** Complete, possible dates in a line, each with the position of its center along the line. */
function datesIn(text: string, now: Date) {
  return [...text.matchAll(/(?<!\d)(\d{1,2})\s?[.,:·-]\s?(\d{1,2})\s?[.,:·-]\s?(20\d{2}|\d{2})(?!\d)/g)].flatMap(match => {
    const [day, month, year] = match.slice(1).map(Number);
    const date = new Date(year < 100 ? 2000 + year : year, month - 1, day);
    // A day that does not exist, such as 31.2., rolls over into the next month.
    if (date.getDate() !== day || date.getMonth() !== month - 1 || date.getFullYear() < firstYear || date > now) return [];
    return [{ date, at: (match.index + match[0].length / 2) / text.length }];
  });
}

// Dates are mostly written right below the stamp, often in the gap to the next field. The grid is not exact
// either, so a field's area starts and ends this share of its height lower: between number and stamp.
const overhang = 0.2;

/** The date written at each field of a page, if there is exactly one. */
export function fieldDates(lines: TextLine[], corners: Point[], now = new Date()): (Date | undefined)[] {
  const found = Array.from({ length: columns * rows }, (): Date[] => []);
  const project = pageProjection(corners);
  const areas = found.map((_, i) => {
    const left = (i % columns) / columns;
    const top = (Math.floor(i / columns) + overhang) / rows;
    return [[left, top], [left + 1 / columns, top], [left + 1 / columns, top + 1 / rows], [left, top + 1 / rows]].map(([u, v]) => project(u, v));
  });
  for (const line of lines) {
    for (const { date, at } of datesIn(line.text, now)) {
      const x = line.x + line.width * at;
      const y = line.y + line.height / 2;
      const field = areas.findIndex(area => area.every((a, i) => {
        const b = area[(i + 1) % 4];
        return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
      }));
      if (field >= 0) found[field].push(date);
    }
  }
  return found.map(dates => dates.every(date => date.getTime() === dates[0].getTime()) ? dates[0] : undefined);
}

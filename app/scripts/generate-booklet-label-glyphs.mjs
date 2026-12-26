// Renders the printed labels of the booklet ("Stempel 193") as small bitmaps for lib/booklet-number.ts.
// Usage: node scripts/generate-booklet-label-glyphs.mjs <Arimo.ttf>
// Arimo (SIL Open Font License) has the proportions of the font printed in the booklet.
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';

const [, , fontfile] = process.argv;
const size = 20; // Font size in pixels; the reader samples photos to the same size.
const scale = 8;
const top = 16; // Pixels above the baseline that a bitmap covers.
const height = 21;

// Coverage of the text, 0 to 15 per pixel, with the first glyph starting at x = 0.
async function render(text, width) {
  const { data, info } = await sharp({ text: { text, font: `Arimo ${size * scale}`, fontfile, dpi: 72, rgba: true } })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // The trimmed ink starts at the left bearing and its top is the ascent of the tallest glyph.
  const bearing = { S: 0.045, 0: 0.042, 1: 0.109, 2: 0.03, 3: 0.042, 4: 0.013, 5: 0.042, 6: 0.038, 7: 0.047, 8: 0.041, 9: 0.042 }[text[0]] * size * scale;
  const ascent = { S: 0.729, 5: 0.707, 7: 0.707, 4: 0.716 }[text[0]] ?? 0.716;
  const out = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let v = 0; v < scale; v++) {
        for (let u = 0; u < scale; u++) {
          const px = Math.round(x * scale + u - bearing);
          const py = Math.round((y - top + ascent * size) * scale + v);
          if (px >= 0 && py >= 0 && px < info.width && py < info.height) sum += data[(py * info.width + px) * info.channels + 3];
        }
      }
      out.push(Math.round(sum / scale / scale / 17).toString(16));
    }
  }
  return out.join('');
}

const word = await render('Stempel', 74);
const digits = [];
for (let digit = 0; digit < 10; digit++) digits.push(await render(String(digit), 11));
writeFileSync(new URL('../lib/booklet-label-glyphs.json', import.meta.url),
  JSON.stringify({ size, top, height, word: { width: 74, pixels: word }, digits: { width: 11, pixels: digits } }) + '\n');

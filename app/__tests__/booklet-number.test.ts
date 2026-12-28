import glyphs from '@/lib/booklet-label-glyphs.json';
import { readFirstNumber } from '@/lib/booklet-number';
import { columns, rows, type Point } from '@/lib/booklet-scan';

// A page of blank fields with printed labels, `size` pixels wide.
const size = 1008;
const field = size / columns;
const corners: Point[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

function page(first: number, mode: 'clear' | 'blank' | 'blurred' = 'clear') {
  const height = field * rows;
  const pixels = new Float32Array(size * height).fill(230);
  // Blur the printed ink once instead of sampling 49 neighbours on every OCR lookup.
  const offsets = mode === 'blurred' ? [-6, -4, -2, 0, 2, 4, 6] : [0];
  const print = (bitmap: string, width: number, left: number, top: number) => [...bitmap].forEach((value, i) => {
    const ink = parseInt(value, 16) * 10 / offsets.length ** 2;
    if (!ink) return;
    const index = (top + Math.floor(i / width)) * size + left + i % width;
    for (const dy of offsets) {
      for (const dx of offsets) pixels[index + dy * size + dx] -= ink;
    }
  });
  for (let i = 0; mode !== 'blank' && i < columns * rows && first + i <= 222; i++) {
    const left = i % columns * field + 6;
    const top = Math.floor(i / columns) * field + 20;
    print(glyphs.word.pixels, glyphs.word.width, left, top);
    [...String(first + i)].forEach((digit, n) => print(glyphs.digits.pixels[Number(digit)], glyphs.digits.width, left + 79 + Math.round(n * 11.1), top));
  }
  return (x: number, y: number) => {
    const px = Math.floor(x * size);
    const py = Math.floor(y * height);
    return px < 0 || py < 0 || px >= size || py >= height ? 230 : pixels[py * size + px];
  };
}

const ink = Array<boolean>(12).fill(false);

test.each([1, 13, 181])('reads page %i from its printed labels', async first => {
  const light = page(first);
  expect(await readFirstNumber([{ corners, ink }], async () => light)).toBe(first);
});

test('reads a spread from both sides and gives no number without labels', async () => {
  const sides = [page(193), page(205)];
  expect(await readFirstNumber([{ corners, ink }, { corners, ink }], async side => sides[side])).toBe(193);
  const blank = page(193, 'blank');
  expect(await readFirstNumber([{ corners, ink }], async () => blank)).toBeNull();
});

test('reads a dark, slanted page but gives no number for a blurred one', async () => {
  const light = page(109);
  const slanted = corners.map(({ x, y }) => ({ x, y: y + x * 0.05 }));
  expect(await readFirstNumber([{ corners: slanted, ink }], async () => (x, y) => light(x, y - x * 0.05) / 10)).toBe(109);
  const blurred = page(109, 'blurred');
  expect(await readFirstNumber([{ corners, ink }], async () => blurred)).toBeNull();
});

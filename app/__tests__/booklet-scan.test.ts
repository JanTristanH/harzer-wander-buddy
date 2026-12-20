import {
  bookletTurns, bookletPage, detectInk, editCapture, indexBookletStamps, nextFirst, pageProjection, scanPages, selectedStamps,
  validCorners, type PhotoPixels,
} from '@/lib/booklet-scan';

// An opened booklet on a dark cloth, covering only the middle of the photo:
// green headings above two pages of 3 × 4 fields, stamps in fields 5 and 24.
function bookletPhoto(cloth = [60, 50, 80]): PhotoPixels {
  const width = 640;
  const height = 480;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x - 120;
      const v = y - 100;
      const field = u >= 0 && u < 400 && v >= 0 && v < 267
        ? Math.floor(u / 200) * 12 + Math.floor(v / 66.7) * 3 + Math.floor(u % 200 / 66.7) : -1;
      const ring = Math.hypot(u % 200 % 66.7 - 33, v % 66.7 - 38);
      const color = v >= -22 && v < 0 && u >= 0 && u < 400 ? [70, 150, 80]
        : field < 0 ? ((x * 7 + y * 3) % 23 < 2 ? [220, 170, 180] : cloth)
          : [4, 23].includes(field) && ring > 18 && ring < 22 ? [40, 60, 170] : [240, 232, 210];
      data.set([...color, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function turn({ width, height, data }: PhotoPixels, turns: number): PhotoPixels {
  if (!turns) return { width, height, data };
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out.set(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4), (x * height + height - 1 - y) * 4);
    }
  }
  return turn({ width: height, height: width, data: out }, turns - 1);
}

const found = (pages: ReturnType<typeof scanPages>) => pages.flatMap(page => page.ink.flatMap((v, i) => v ? [page.first + i] : []));

test('finds the booklet in part of the photo and turns sideways photos upright', () => {
  const upright = bookletPhoto();
  expect([0, 1, 2, 3].map(turns => bookletTurns(turn(upright, turns)))).toEqual([0, 3, 2, 1]);
  const [left, right] = scanPages({ uri: 'photo', first: '1', spread: true }, upright, 'photo');
  expect(found([left, right])).toEqual([5, 24]);
  expect(left.corners[0].x).toBeCloseTo(120 / 640, 1);
  expect(left.corners[0].y).toBeCloseTo(100 / 480, 1);
  expect(right.corners[2].x).toBeCloseTo(520 / 640, 1);
  expect(right.corners[2].y).toBeCloseTo(367 / 480, 1);
  // The last spread keeps its left half when the back cover is skipped.
  const [last] = scanPages({ uri: 'photo', first: '217', spread: true }, upright, 'photo');
  expect(last.corners).toEqual(left.corners);
  expect(found([last])).toEqual([221]);
});

test('keeps the photo as taken on green ground', () => {
  const photo = bookletPhoto([60, 140, 70]);
  expect([0, 1, 2, 3].map(turns => bookletTurns(turn(photo, turns)))).toEqual([0, 0, 0, 0]);
});

test('ignores a green stamp on a close-up of a single page', () => {
  const width = 300;
  const height = 400;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ring = Math.hypot(x - 150, y - 150);
      data.set(ring > 28 && ring < 33 ? [40, 140, 60, 255] : [240, 232, 210, 255], (y * width + x) * 4);
    }
  }
  const [page] = scanPages({ uri: 'photo', first: '1', spread: false }, { width, height, data }, 'photo');
  expect(page.corners).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  expect(page.ink.flatMap((v, i) => v ? [i] : [])).toEqual([4]);
});

test('falls back when green ink is no heading above the fields', () => {
  const photo = bookletPhoto();
  const { width, data } = photo;
  for (let y = 78; y < 340; y++) {
    for (let x = 120; x < 520; x++) {
      if (y < 100) data.set([60, 50, 80, 255], (y * width + x) * 4);
      if (y >= 330) data.set([70, 150, 80, 255], (y * width + x) * 4);
    }
  }
  const [page] = scanPages({ uri: 'photo', first: '1', spread: false }, photo, 'photo');
  expect(page.corners).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
});

test('reads ink in row order, ignoring labels and different paper brightness', () => {
  const data = new Uint8Array(300 * 400 * 4);
  for (let y = 0; y < 400; y++) {
    for (let x = 0; x < 300; x++) {
      const field = Math.floor(y / 100) * 3 + Math.floor(x / 100);
      const ring = Math.hypot(x % 100 - 50, y % 100 - 50);
      const ink = [3, 4, 6].includes(field) && ring > 28 && ring < 33;
      const offset = (y * 300 + x) * 4;
      data.fill(ink || y % 100 < 15 ? 60 : 245 - field * 5, offset, offset + 4);
    }
  }
  expect(detectInk({ data, width: 300, height: 400 }).flatMap((v, i) => v ? [133 + i] : [])).toEqual([136, 137, 139]);
});

test('excludes special stamps and prioritizes existing visits on the last page', () => {
  const stamp = { ID: 'a', name: 'Test', number: '222' };
  const page = bookletPage(indexBookletStamps([stamp, { ...stamp, ID: 'b', hasVisited: true },
    { ...stamp, number: '221', stampType: 'special' }, { ...stamp, number: '223' }]), 217);
  expect(page.filter(Boolean)).toEqual([expect.objectContaining({ ID: 'b' })]);
  expect(page[5]?.number).toBe('222');
});

test('keeps the first regular match unless a first visited match exists', () => {
  const first = { ID: 'a', name: 'Test', number: '001' };
  const duplicate = { ...first, ID: 'b', number: '1' };
  const special = { ...duplicate, catalogKey: 'special-1', hasVisited: true };
  const visited = { ...duplicate, ID: 'c', hasVisited: true };
  expect(indexBookletStamps([first, duplicate, special]).get(1)).toBe(first);
  expect(indexBookletStamps([first, special, visited, { ...visited, ID: 'd' }]).get(1)).toBe(visited);
});

const capture = { first: '1', spread: true, uri: 'photo' };
const blank = { width: 60, height: 40, data: new Uint8Array(60 * 40 * 4).fill(230) };

test('numbers each half independently and skips the back cover', () => {
  const pages = scanPages(capture, blank, 'preview');
  expect(pages.map(page => page.first)).toEqual([1, 13]);
  expect(pages.every(page => page.ink.every(value => !value))).toBe(true);
  expect(scanPages({ ...capture, first: '217' }, blank, 'last')).toHaveLength(1);
  expect(nextFirst([{ ...capture, first: '217' }])).toBe('');
});

test('updates following page numbers up to a manually specified start', () => {
  const batch = [capture, { ...capture, first: '25' }, { ...capture, first: '133' }];
  const next = editCapture(batch, 0, { first: '49', spread: false });
  expect(next.map(item => item.first)).toEqual(['49', '61', '133']);
  expect(nextFirst(next)).toBe('157');
  expect(next[2]).toBe(batch[2]);
});

test('keeps duplicates, visited stamps and successful partial writes out of a retry', () => {
  const [page] = scanPages(capture, blank, 'photo');
  page.ink.fill(true);
  const stamps = [1, 2, 3].map(n => ({ number: String(n), ID: String(n), name: 'Test', hasVisited: n === 2 }));
  const index = indexBookletStamps(stamps);
  expect(selectedStamps([page, page], index, ['3'])).toEqual([stamps[0]]);
  expect(selectedStamps([page], index, ['1', '3'])).toEqual([]);
});

test('selects by number but excludes saved IDs across numbers', () => {
  const [page] = scanPages(capture, blank, 'photo');
  page.ink.fill(true);
  const stamps = ['1', '2'].map(number => ({ ID: 'shared', name: 'Test', number }));
  const index = indexBookletStamps(stamps);
  expect(selectedStamps([page], index, [])).toEqual(stamps);
  expect(selectedStamps([page], index, ['shared'])).toEqual([]);
});

test('maps all four corners of a tilted page and rejects crossed or collapsed grids', () => {
  const points = [{ x: 0.13, y: 0 }, { x: 0.59, y: 0.23 }, { x: 0.68, y: 0.96 }, { x: 0.04, y: 0.99 }];
  expect(validCorners(points)).toBe(true);
  const project = pageProjection(points);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
    expect(project(u, v).x).toBeCloseTo(points[i].x);
    expect(project(u, v).y).toBeCloseTo(points[i].y);
  });
  expect(validCorners([...points].reverse())).toBe(false);
  expect(validCorners(Array(4).fill(points[0]))).toBe(false);
});

test('counts twelve fields per single page and updates the batch after rotation', () => {
  const single = { ...capture, spread: false };
  const batch = [single, { ...single, first: '13' }, { ...capture, first: '25' }];
  expect(nextFirst(batch)).toBe('49');
  const rotated = editCapture(batch, 0, { uri: 'rotated', spread: true });
  expect(rotated.map(photo => photo.first)).toEqual(['1', '25', '37']);
  expect(scanPages(rotated[2], blank, 'preview').map(page => page.first)).toEqual([37, 49]);
});

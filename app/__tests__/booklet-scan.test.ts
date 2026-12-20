import { bookletPage, detectInk, editCapture, indexBookletStamps, nextFirst, pageProjection, scanPages, selectedStamps, validCorners } from '@/lib/booklet-scan';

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

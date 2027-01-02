import {
  bookletSpread, bookletTurns, bookletPage, cornerBounds, cornerTurns, nearestCorner, passGrids, detectInk, editCapture, indexBookletStamps, nextFirst, pageProjection, renumberPage,
  movePage, passSpread, pageInk, scanPages, selectedStamps, turnPoints, unassignedStamps, untouchedFinds, validCorners, validPass, type Capture, type PhotoPixels,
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

test('moves a scanned page with the other side of its photo and the photos counted on from it', () => {
  const photo = (first: string, spread = false): Capture => ({ uri: first, first, spread });
  const scan = (batch: Capture[]) => batch.flatMap(source => [0, 12].slice(0, source.spread ? 2 : 1).map(offset => (
    { source, uri: source.uri, aspect: 1, first: Number(source.first) + offset, corners: [], ink: [offset > 0] })));
  const batch = [photo('1', true), photo('25'), photo('109')];
  const pages = scan(batch);
  const moved = renumberPage(batch, pages, pages[1], 205);
  expect(moved.batch.map(item => item.first)).toEqual(['193', '217', '109']);
  expect(moved.pages.map(item => item.first)).toEqual([193, 205, 217, 109]);
  expect(moved.pages.map(item => item.ink)).toEqual(pages.map(item => item.ink));
  expect(moved.pages.every((item, i) => item.source === moved.batch[[0, 0, 1, 2][i]])).toBe(true);

  // Following photos keep their number when there is none left to count on to.
  expect(renumberPage(batch, pages, pages[0], 205).batch.map(item => item.first)).toEqual(['205', '25', '109']);
  // The right side is empty behind the last page, so the photo has to be read again.
  expect(renumberPage(batch, pages, pages[0], 217).pages.map(item => item.first)).toEqual([25, 109]);
});

test('counts stamps without a place only where the photo tells', () => {
  const upright = bookletPhoto();
  const index = indexBookletStamps([5, 24, 221].map(n => ({ ID: String(n), number: String(n), name: 'Test' })));
  const special: Capture = { uri: 'photo', first: '217', spread: true, special: true, numbered: true };
  const pages = scanPages(special, upright, 'photo');
  // Both sides of a spread for special stamps count, and never as a regular number.
  expect(pages.map(page => page.ink.flatMap((ink, i) => ink ? [i] : []))).toEqual([[4], [11]]);
  expect(unassignedStamps(pages, index)).toBe(2);
  expect(selectedStamps(pages, index, [])).toEqual([]);
  expect(nextFirst([special])).toBe('217');
  // A number the app does not know counts once, even if its page was photographed twice.
  const regular = scanPages({ uri: 'photo', first: '25', spread: true }, upright, 'photo');
  expect(unassignedStamps([...regular, ...regular], index)).toBe(2);
  expect(unassignedStamps(scanPages({ uri: 'photo', first: '1', spread: true }, upright, 'photo'), index)).toBe(0);
  // Behind the last number printed text could pass for a stamp, so field 12 stays open.
  const last = pageInk(upright, pages[1].corners, 217);
  expect(last.ink).toEqual(Array(12).fill(false));
  expect(last.found[11]).toBe(true);
});

test('keeps fields changed by hand and everything found when a page changes its kind or number', () => {
  const batch: Capture[] = [{ uri: 'a', first: '217', spread: false }, { uri: 'b', first: '25', spread: false }];
  const found = Array.from({ length: 12 }, (_, i) => i !== 1);
  const pages = batch.map(source => movePage({ source, uri: source.uri, aspect: 1, first: Number(source.first), corners: [], ink: found, found }, source, Number(source.first)));
  // Nothing behind 222 counts; then the first field is switched off and field 8 on by hand.
  expect(pages[0].ink.flatMap((ink, i) => ink ? [i] : [])).toEqual([0, 2, 3, 4, 5]);
  const edited = { ...pages[0], ink: pages[0].ink.map((ink, i) => i === 7 || (i > 0 && ink)), edited: found.map((_, i) => i === 0 || i === 7) };
  const marked = renumberPage(batch, [edited, pages[1]], edited, 217, true);
  expect(marked.batch).toMatchObject([{ first: '217', special: true, numbered: true }, { first: '25' }]);
  expect(marked.pages[0].ink.flatMap((ink, i) => ink ? [i] : [])).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  // Back on a numbered page the hidden fields follow the limit again, the changed ones stay.
  const back = renumberPage(marked.batch, marked.pages, marked.pages[0], 217);
  expect(back.batch[0]).toMatchObject({ first: '217', special: false });
  expect(back.pages[0].ink.flatMap((ink, i) => ink ? [i] : [])).toEqual([2, 3, 4, 5, 7]);
  // A page wrongly guessed as the last one gets back all it lost.
  expect(renumberPage(batch, pages, pages[0], 205).pages[0].ink).toEqual(found);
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

// The spread of bookletPhoto in a portrait photo, as after turning a landscape shot by hand.
function portrait(photo: PhotoPixels, cloth = [60, 50, 80]): PhotoPixels {
  const width = 440;
  const height = 700;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * photo.width + x + 100) * 4;
      data.set(y < photo.height ? photo.data.subarray(from, from + 4) : [...cloth, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

test('reads a spread in a portrait photo as two pages, a single page as one', () => {
  const photo = portrait(bookletPhoto());
  expect(bookletSpread(photo)).toBe(true);
  expect(found(scanPages({ uri: 'photo', first: '1', spread: true }, photo, 'photo'))).toEqual([5, 24]);
  // The left page alone, on cloth.
  const spread = bookletPhoto();
  const single = { width: 300, height: 480, data: new Uint8Array(300 * 480 * 4) };
  for (let y = 0; y < 480; y++) {
    for (let x = 0; x < 300; x++) {
      const from = (y * 640 + x + 70) * 4;
      single.data.set(x + 70 < 320 ? spread.data.subarray(from, from + 4) : [60, 50, 80, 255], (y * 300 + x) * 4);
    }
  }
  expect(bookletSpread(single)).toBe(false);
  // Without a hint the photo format decides, as for a landscape spread that a single page would overflow.
  expect(bookletSpread(spread)).toBeNull();
  expect(bookletSpread(blank)).toBeNull();
});

test('finds the fields from four pass corners marked on a sideways photo', () => {
  // Outer corners of the pass, heading included, on the upright photo.
  const upright = [[120, 78], [520, 78], [520, 367], [120, 367]].map(([x, y]) => ({ x: x / 640, y: y / 480 }));
  const sideways = turnPoints(upright, 1);
  expect(validPass(sideways, 480 / 640)).toBe(true);
  expect(validPass([...sideways].reverse(), 480 / 640)).toBe(false);
  const turns = cornerTurns(sideways, 480 / 640);
  expect(turns).toBe(3);
  const marked = turnPoints(sideways, turns);
  marked.forEach((p, i) => {
    expect(p.x).toBeCloseTo(upright[i].x);
    expect(p.y).toBeCloseTo(upright[i].y);
  });
  expect(passSpread(marked, 640 / 480)).toBe(true);
  expect(found(scanPages({ uri: 'photo', first: '1', spread: true }, bookletPhoto(), 'photo', marked))).toEqual([5, 24]);
});

test('turns marked corners upright from every orientation', () => {
  const upright = [{ x: 0.2, y: 0.1 }, { x: 0.8, y: 0.15 }, { x: 0.78, y: 0.9 }, { x: 0.22, y: 0.88 }];
  for (const turns of [0, 1, 2, 3]) {
    const aspect = turns % 2 ? 4 / 3 : 3 / 4;
    const photo = turnPoints(upright, turns);
    expect(validPass(photo, aspect)).toBe(true);
    const back = turnPoints(photo, cornerTurns(photo, aspect));
    back.forEach((p, i) => {
      expect(p.x).toBeCloseTo(upright[i].x);
      expect(p.y).toBeCloseTo(upright[i].y);
    });
  }
  expect(passSpread(upright, 3 / 4)).toBe(false);
});

test('grabs the nearest corner, lays out the fields of marked corners and crops to them', () => {
  const corners = [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.7 }, { x: 0.1, y: 0.7 }];
  expect(nearestCorner(corners, { x: 0.88, y: 0.69 }, 4 / 3)).toBe(2);
  expect(nearestCorner(corners, { x: 0.5, y: 0.45 }, 4 / 3)).toBe(-1);
  // A wide pass holds two pages; marked on a sideways photo the grids turn with it.
  expect(passGrids(corners, 4 / 3)).toHaveLength(2);
  const sideways = passGrids(turnPoints(corners, 1), 3 / 4);
  passGrids(corners, 4 / 3).forEach((quad, i) => turnPoints(quad, 1).forEach((p, j) => {
    expect(sideways[i][j].x).toBeCloseTo(p.x);
    expect(sideways[i][j].y).toBeCloseTo(p.y);
  }));
  const bounds = cornerBounds(corners, 0);
  expect(bounds.x).toBeCloseTo(0.1);
  expect(bounds.y).toBeCloseTo(0.2);
  expect(bounds.width).toBeCloseTo(0.8);
  expect(bounds.height).toBeCloseTo(0.5);
  expect(cornerBounds([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])).toEqual({ x: 0, y: 0, width: 1, height: 1 });
});

test('points to fields behind the last number that look stamped until the user decides', () => {
  const found = Array.from({ length: 12 }, (_, i) => i === 0 || i === 7);
  const page = { source: { uri: '', first: '217', spread: false }, uri: '', aspect: 1, first: 217, corners: [], found, ink: found.map((_, i) => i === 0) };
  expect(untouchedFinds(page)).toBe(1);
  expect(untouchedFinds({ ...page, edited: found.map((_, i) => i === 7) })).toBe(0);
  expect(untouchedFinds({ ...page, source: { ...page.source, special: true } })).toBe(0);
});

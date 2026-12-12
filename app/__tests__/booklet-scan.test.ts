import { bookletPage, detectInk } from '@/lib/booklet-scan';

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
  const page = bookletPage([stamp, { ...stamp, ID: 'b', hasVisited: true },
    { ...stamp, number: '221', stampType: 'special' }, { ...stamp, number: '223' }], 217);
  expect(page.filter(Boolean)).toEqual([expect.objectContaining({ ID: 'b' })]);
  expect(page[5].number).toBe('222');
});

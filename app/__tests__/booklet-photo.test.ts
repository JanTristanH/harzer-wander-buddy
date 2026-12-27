import { readMarkedPhoto } from '@/lib/booklet-photo';
import { turnPoints, type Point } from '@/lib/booklet-scan';

// A portrait photo as it is decoded, with its EXIF orientation applied.
const size = { width: 90, height: 120 };
const read = jest.fn(async (_uri: string, turns = 0) => ({
  uri: `turned-${turns}`,
  pixels: { ...turns % 2 ? { width: size.height, height: size.width } : size, data: new Uint8Array() },
}));
const reads = () => read.mock.calls.map(([, turns]) => turns);
beforeEach(() => read.mockClear());

test.each([0, 1, 2, 3])('decodes a marked photo needing %i turns only once', async turns => {
  const upright: Point[] = [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }];
  const corners = turnPoints(upright, 4 - turns);
  const photo = await readMarkedPhoto('photo', corners, size.width / size.height, read);
  expect(reads()).toEqual([turns]);
  expect(photo).toMatchObject({ uri: `turned-${turns}`, turns, corners: turnPoints(corners, turns) });
});

// The top edges run so steeply that the turn depends on the aspect ratio.
const steep: Point[] = [{ x: 0.3, y: 0.1 }, { x: 0.8, y: 0.6 }, { x: 0.6, y: 0.9 }, { x: 0.1, y: 0.4 }];
const flat: Point[] = [{ x: 0.1, y: 0.1 }, { x: 0.7, y: 0.5 }, { x: 0.5, y: 0.9 }, { x: 0.05, y: 0.5 }];

test.each([
  ['a missing one', steep, undefined, [0, 3]],
  ['one without the EXIF orientation', steep, 4 / 3, [0, 3]],
  ['one asking for a needless turn', flat, 0.5, [3, 0]],
])('trusts the decoded photo over the given aspect ratio: %s', async (_, corners, aspect, expected) => {
  const photo = await readMarkedPhoto('photo', corners, aspect, read);
  const turns = expected[1];
  expect(reads()).toEqual(expected);
  expect(photo).toMatchObject({ uri: `turned-${turns}`, turns, corners: turnPoints(corners, turns) });
});

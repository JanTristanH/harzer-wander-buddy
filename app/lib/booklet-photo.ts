import { toByteArray } from 'base64-js';
import { labelArea, readFirstNumber } from './booklet-number';
import { bookletTurns, columns, cornerBounds, cornerTurns, pageProjection, rows, turnPoints, type Point } from './booklet-scan';

export const loadImagePicker = () => import('expo-image-picker');

// Turn a photo a quarter turn clockwise, as the user asked for.
export async function rotatePhoto(uri: string) {
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  return manipulateAsync(uri, [{ rotate: 90 }], { format: SaveFormat.JPEG, compress: 0.96 });
}

export async function readPhoto(uri: string, turns = 0) {
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const { decode } = await import('jpeg-js');
  const photo = await manipulateAsync(uri, [...turns ? [{ rotate: turns * 90 }] : [], { resize: { width: 900 } }],
    { format: SaveFormat.JPEG, compress: 0.94, base64: true });
  try {
    if (!photo.base64 || photo.height > 2400) throw new Error();
    const pixels = decode(toByteArray(photo.base64), { useTArray: true });
    return { uri: photo.uri, pixels };
  } catch (error) {
    if (photo.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri);
    throw error;
  }
}

// Turn sideways or upside-down booklet photos so the green headings are at the top.
export async function readUprightPhoto(uri: string) {
  const photo = await readPhoto(uri);
  const turns = bookletTurns(photo.pixels);
  if (!turns) return { ...photo, turns };
  if (photo.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri);
  return { ...await readPhoto(uri, turns), turns };
}

// Turn the photo so the top edge of the marked pass corners is at the top. The known `aspect` of the
// photo tells the turn before decoding it; the decoded photo is the judge if the two differ.
export async function readMarkedPhoto(uri: string, corners: Point[], aspect?: number, read = readPhoto) {
  const expected = aspect ? cornerTurns(corners, aspect) : 0;
  const photo = await read(uri, expected);
  const { width, height } = photo.pixels;
  const turns = cornerTurns(corners, expected % 2 ? height / width : width / height);
  const upright = { turns, corners: turnPoints(corners, turns) };
  if (turns === expected) return { ...photo, ...upright };
  if (photo.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri);
  return { ...await read(uri, turns), ...upright };
}

// Upright photo cropped to the marked pass, for the preview.
export async function cropPass(uri: string, corners: Point[], aspect: number) {
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const turns = cornerTurns(corners, aspect);
  const upright = await manipulateAsync(uri, [...turns ? [{ rotate: turns * 90 }] : [], { resize: { width: 900 } }],
    { format: SaveFormat.JPEG, compress: 0.9 });
  try {
    const bounds = cornerBounds(turnPoints(corners, turns));
    const originX = Math.round(bounds.x * upright.width);
    const originY = Math.round(bounds.y * upright.height);
    const crop = {
      originX, originY,
      width: Math.max(1, Math.min(upright.width - originX, Math.round(bounds.width * upright.width))),
      height: Math.max(1, Math.min(upright.height - originY, Math.round(bounds.height * upright.height))),
    };
    return await manipulateAsync(upright.uri, [{ crop }], { format: SaveFormat.JPEG, compress: 0.9 });
  } finally {
    if (upright.uri.startsWith('blob:')) URL.revokeObjectURL(upright.uri);
  }
}

// Reads the printed number of the first page in the original photo, on this device. The labels are
// too small in the reduced photo, so only their surroundings are cut out in full resolution.
// `turns` brings the photo upright and `sides` are its pages; null if the number is not legible.
// `onField` as in readFirstNumber.
export async function readPageNumber(uri: string, turns: number, sides: { corners: Point[]; ink: boolean[] }[],
  onField?: (count: number) => void) {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const { decode } = await import('jpeg-js');
  const context = ImageManipulator.manipulate(uri);
  if (turns) context.rotate(turns * 90);
  const photo = await context.renderAsync().finally(() => context.release());
  try {
    return await readFirstNumber(sides, async (side, field) => {
      const project = pageProjection(sides[side].corners);
      const left = field % columns + labelArea.left;
      const top = Math.floor(field / columns) + labelArea.top;
      const edges = [[left, top], [left + labelArea.width, top], [left, top + labelArea.height], [left + labelArea.width, top + labelArea.height]]
        .map(([u, v]) => project(u / columns, v / rows));
      const x1 = Math.max(0, Math.floor(Math.min(...edges.map(p => p.x)) * photo.width) - 1);
      const y1 = Math.max(0, Math.floor(Math.min(...edges.map(p => p.y)) * photo.height) - 1);
      const x2 = Math.min(photo.width, Math.ceil(Math.max(...edges.map(p => p.x)) * photo.width) + 1);
      const y2 = Math.min(photo.height, Math.ceil(Math.max(...edges.map(p => p.y)) * photo.height) + 1);
      if (x2 - x1 < 8 || y2 - y1 < 8) return () => 0;
      const cutout = ImageManipulator.manipulate(photo).crop({ originX: x1, originY: y1, width: x2 - x1, height: y2 - y1 });
      const crop = await cutout.renderAsync().finally(() => cutout.release());
      const file = await crop.saveAsync({ format: SaveFormat.JPEG, compress: 0.95, base64: true }).finally(() => crop.release());
      if (file.uri.startsWith('blob:')) URL.revokeObjectURL(file.uri);
      if (!file.base64) return () => 0;
      const { data, width, height } = decode(toByteArray(file.base64), { useTArray: true });
      const light = (x: number, y: number) => {
        const at = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
        return (data[at] * 3 + data[at + 1] * 6 + data[at + 2]) / 10;
      };
      return (x, y) => {
        const px = x * photo.width - x1 - 0.5;
        const py = y * photo.height - y1 - 0.5;
        const ix = Math.floor(px);
        const iy = Math.floor(py);
        const fx = px - ix;
        const fy = py - iy;
        return (light(ix, iy) * (1 - fx) + light(ix + 1, iy) * fx) * (1 - fy)
          + (light(ix, iy + 1) * (1 - fx) + light(ix + 1, iy + 1) * fx) * fy;
      };
    }, onField);
  } finally {
    photo.release();
  }
}

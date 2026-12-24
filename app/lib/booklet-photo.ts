import { toByteArray } from 'base64-js';
import { bookletTurns, cornerBounds, cornerTurns, turnPoints, type Point } from './booklet-scan';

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

// Turn the photo so the top edge of the marked pass corners is at the top.
export async function readMarkedPhoto(uri: string, corners: Point[]) {
  const photo = await readPhoto(uri);
  const turns = cornerTurns(corners, photo.pixels.width / photo.pixels.height);
  if (!turns) return { ...photo, turns, corners };
  if (photo.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri);
  return { ...await readPhoto(uri, turns), turns, corners: turnPoints(corners, turns) };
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

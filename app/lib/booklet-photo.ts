import { toByteArray } from 'base64-js';
import { bookletTurns } from './booklet-scan';

export const loadImagePicker = () => import('expo-image-picker');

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

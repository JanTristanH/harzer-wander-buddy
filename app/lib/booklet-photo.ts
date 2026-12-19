import { toByteArray } from 'base64-js';

export const loadImagePicker = () => import('expo-image-picker');

export async function readPhoto(uri: string) {
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const { decode } = await import('jpeg-js');
  const photo = await manipulateAsync(uri, [{ resize: { width: 900 } }],
    { format: SaveFormat.JPEG, compress: 0.94, base64: true });
  if (!photo.base64 || photo.height > 2400) throw new Error();
  const pixels = decode(toByteArray(photo.base64), { useTArray: true });
  return { uri: photo.uri, pixels };
}

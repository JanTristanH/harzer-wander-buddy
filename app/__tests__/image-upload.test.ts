import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Image as ReactNativeImage } from 'react-native';

import { prepareProfileImageForUpload, PROFILE_IMAGE_PRESET } from '@/lib/image-upload';

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { WEBP: 'webp', JPEG: 'jpeg' },
  manipulateAsync: jest.fn(async (uri: string) => ({ uri: `${uri}-compressed.webp` })),
}));

describe('PROFILE_IMAGE_PRESET & prepareProfileImageForUpload', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('uses leaner 512px / 0.68 quality profile upload preset', () => {
    expect(PROFILE_IMAGE_PRESET.maxDimension).toBe(512);
    expect(PROFILE_IMAGE_PRESET.compress).toBe(0.68);
    expect(PROFILE_IMAGE_PRESET.preferredFormat).toBe(SaveFormat.WEBP);
  });

  test('resizes oversized profile images down to 512px at 0.68 quality', async () => {
    jest
      .spyOn(ReactNativeImage, 'getSize')
      .mockImplementation((_uri, success) => success(2000, 1500));

    const result = await prepareProfileImageForUpload({
      uri: 'file:///avatar.png',
      fileName: 'avatar.png',
      mimeType: 'image/png',
    });

    expect(manipulateAsync).toHaveBeenCalledWith(
      'file:///avatar.png',
      [{ resize: { width: 512 } }],
      { compress: 0.68, format: SaveFormat.WEBP }
    );
    expect(result).toEqual({
      uri: 'file:///avatar.png-compressed.webp',
      fileName: 'avatar.webp',
      mimeType: 'image/webp',
    });
  });
});

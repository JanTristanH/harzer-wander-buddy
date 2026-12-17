import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Image as ReactNativeImage } from 'react-native';

import { Asset } from 'expo-asset';

import { prepareProfileImageForUpload, PROFILE_IMAGE_PRESET, resolveBundledImageUri } from '@/lib/image-upload';

jest.mock('expo-asset', () => ({ Asset: Object.assign(jest.fn(), { fromModule: jest.fn() }) }));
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

describe('resolveBundledImageUri', () => {
  test('copies already resolved Android drawable names into a real cache file', async () => {
    const source = { uri: 'avatars_lynx', localUri: 'avatars_lynx', downloaded: true };
    (Asset.fromModule as jest.Mock).mockReturnValue(source);
    (Asset as unknown as jest.Mock).mockImplementationOnce(() => ({
      localUri: 'file:///cache/lynx.png', downloadAsync: jest.fn(),
    }));
    await expect(resolveBundledImageUri(42)).resolves.toBe('file:///cache/lynx.png');
    expect(Asset).toHaveBeenCalledWith(source);
  });

  test('downloads the bundled image and returns its readable local file URI', async () => {
    // Android release: `uri` is an unreadable file:///android_res/ URI until downloadAsync() fills localUri.
    type FakeAsset = { uri: string; localUri: string | null; downloadAsync: jest.Mock };
    const asset: FakeAsset = {
      uri: 'file:///android_res/drawable/app_rnweb_assets_assets_images_avatars_lynx.png',
      localUri: null,
      downloadAsync: jest.fn(async () => { asset.localUri = 'file:///cache/ExponentAsset-lynx.png'; return asset; }),
    };
    (Asset.fromModule as jest.Mock).mockReturnValue(asset);

    await expect(resolveBundledImageUri(42)).resolves.toBe('file:///cache/ExponentAsset-lynx.png');
    expect(Asset.fromModule).toHaveBeenCalledWith(42);
    expect(asset.downloadAsync).toHaveBeenCalledTimes(1);
  });

  test('fails clearly instead of handing the unreadable resource URI on when no local file exists', async () => {
    const asset: { uri: string; localUri: string | null; downloadAsync: jest.Mock } = {
      uri: 'file:///android_res/drawable/x.png',
      localUri: null,
      downloadAsync: jest.fn(async () => asset),
    };
    (Asset.fromModule as jest.Mock).mockReturnValue(asset);

    await expect(resolveBundledImageUri(42)).rejects.toThrow('Das Standardbild konnte nicht bereitgestellt werden.');
  });

  test('propagates a failed download', async () => {
    (Asset.fromModule as jest.Mock).mockReturnValue({ downloadAsync: jest.fn().mockRejectedValue(new Error('Unable to download asset')) });

    await expect(resolveBundledImageUri(42)).rejects.toThrow('Unable to download asset');
  });
});

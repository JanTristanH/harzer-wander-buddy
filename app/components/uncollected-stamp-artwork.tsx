import { useTheme } from '@/hooks/use-theme';
import { Image } from 'expo-image';
import React, { type ComponentProps, useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, type ImageStyle, type StyleProp, View } from 'react-native';
import { FilterImage } from 'react-native-svg/filter-image';

import {
  type AuthenticatedImageSource,
  getFallbackImageSource,
  hasImageVariantFailed,
  markImageVariantFailed,
} from '@/lib/images';

async function resolveCachedImagePath(source: Exclude<AuthenticatedImageSource, string>) {
  let path = await Image.getCachePathAsync(source.cacheKey);
  if (path) {
    return path;
  }

  const prefetched = await Image.prefetch(source.uri, {
    headers: source.headers,
    cachePolicy: 'disk',
  }).catch(() => false);
  if (prefetched === false) {
    return null;
  }

  path = await Image.getCachePathAsync(source.cacheKey);
  return path ?? null;
}

export function UncollectedStampArtwork({
  source,
  style,
}: {
  source: Exclude<AuthenticatedImageSource, string>;
  style: StyleProp<ImageStyle>;
}) {
  const colors = useTheme();
  const { uri, cacheKey, headers } = source;
  const [cachedImage, setCachedImage] = useState<{ uri: string; originalUri: string } | null>(null);
  const [failedWebUri, setFailedWebUri] = useState<string | null>(null);
  const fallbackSource = React.useMemo(
    () => getFallbackImageSource({ uri, cacheKey, headers }),
    [uri, cacheKey, headers]
  );
  const useWebFallback = Boolean(
    fallbackSource && (failedWebUri === uri || hasImageVariantFailed(uri))
  );

  useEffect(() => {
    if (Platform.OS === 'web' || uri.startsWith('file://')) return;
    let active = true;

    // SVG's Android image loader does not forward authorization headers.
    // Download with Expo's authenticated disk cache, then filter the local file.
    async function loadImage() {
      try {
        const requestedSource = { uri, cacheKey, headers };
        const primarySource =
          fallbackSource && hasImageVariantFailed(uri) ? fallbackSource : requestedSource;
        let path = await resolveCachedImagePath(primarySource);
        if (!path && fallbackSource && primarySource.uri === uri) {
          markImageVariantFailed(uri);
          path = await resolveCachedImagePath(fallbackSource);
        }
        if (active && path) {
          setCachedImage({
            uri: path.startsWith('file://') ? path : `file://${path}`,
            originalUri: uri,
          });
        }
      } catch {
        // Keep the placeholder when an image cannot be loaded (e.g. offline).
      }
    }
    void loadImage();
    return () => {
      active = false;
    };
  }, [cacheKey, uri, headers, fallbackSource]);

  const handleWebError = useCallback(() => {
    if (Platform.OS === 'web' && fallbackSource && !useWebFallback) {
      markImageVariantFailed(uri);
      setFailedWebUri(uri);
    }
  }, [fallbackSource, uri, useWebFallback]);

  const filteredSource = Platform.OS === 'web'
    ? (useWebFallback ? fallbackSource : source)
    : uri.startsWith('file://') ? { uri } : cachedImage?.originalUri === uri ? { uri: cachedImage.uri } : null;

  if (Platform.OS === 'ios' && filteredSource) {
    // The SVG filter draws every picture on the UI thread and held up the start by half a second.
    // Blending with grey removes the colors while compositing instead.
    return (
      <View style={[style, styles.isolated]}>
        <Image contentFit="cover" source={filteredSource} style={StyleSheet.absoluteFill} testID="stamp-artwork-uncollected" />
        <View style={[StyleSheet.absoluteFill, styles.desaturate]} />
      </View>
    );
  }

  return filteredSource ? (
    <FilterImage
      filters={[{ name: 'feColorMatrix', type: 'saturate', values: [0] }]}
      onError={Platform.OS === 'web' ? handleWebError : undefined}
      resizeMode="cover"
      source={filteredSource}
      // react-native-svg declares a mutable `filter`; React Native's style type is readonly.
      style={style as ComponentProps<typeof FilterImage>['style']}
      testID="stamp-artwork-uncollected"
    />
  ) : <View style={[style, { backgroundColor: colors.fill('#e1e1e1') }]} />;
}

const styles = StyleSheet.create({
  isolated: { isolation: 'isolate', overflow: 'hidden' },
  desaturate: { backgroundColor: '#808080', mixBlendMode: 'saturation' },
});

import Feather from '@expo/vector-icons/Feather';
import { Image, type ImageErrorEventData, type ImageLoadEventData, type ImageProps } from 'expo-image';
import React, { useCallback, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useImageRetry } from '@/lib/image-retry';
import {
  type AuthenticatedImageSource,
  getFallbackImageSource,
  hasImageVariantFailed,
  markImageVariantFailed,
} from '@/lib/images';

function getSourceUri(source: ImageProps['source']): string | null {
  if (
    source &&
    typeof source === 'object' &&
    !Array.isArray(source) &&
    'uri' in source &&
    typeof source.uri === 'string'
  ) {
    return source.uri;
  }

  return null;
}

function getAuthorization(source: ImageProps['source']) {
  return source && typeof source === 'object' && 'headers' in source ? source.headers?.Authorization ?? '' : '';
}

export function StampImage({ source, onError, onLoad, ...props }: ImageProps) {
  const colors = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const sourceUri = getSourceUri(source);
  const fallbackSource =
    sourceUri && !Array.isArray(source)
      ? getFallbackImageSource(source as AuthenticatedImageSource)
      : null;
  const useFallback = Boolean(
    sourceUri && fallbackSource && (failedUri === sourceUri || hasImageVariantFailed(sourceUri))
  );
  const activeSource = useFallback ? fallbackSource : source;

  // The request also depends on the account: another token may be allowed to see the image.
  const authorization = getAuthorization(activeSource);
  const activeUri = getSourceUri(activeSource);
  const { failed, onError: markFailed, onLoad: markLoaded } = useImageRetry(
    activeUri ? `${activeUri} ${authorization}` : undefined
  );

  const handleLoad = useCallback(
    (event: ImageLoadEventData) => {
      markLoaded();
      onLoad?.(event);
    },
    [markLoaded, onLoad]
  );

  const handleError = useCallback(
    (event: ImageErrorEventData) => {
      if (sourceUri && fallbackSource && !useFallback) {
        markImageVariantFailed(sourceUri);
        setFailedUri(sourceUri);
        return;
      }

      markFailed();
      onError?.(event);
    },
    [fallbackSource, markFailed, onError, sourceUri, useFallback]
  );

  // Keeping the failed image mounted would request it again with every update on iOS.
  if (failed) {
    return (
      <View
        accessibilityLabel={props.accessibilityLabel}
        style={[{ backgroundColor: colors.fill('#e6eee4') }, props.style as StyleProp<ViewStyle>, styles.placeholder]}
        testID={props.testID}>
        <Feather color={colors.ink('#2e6b4b')} name="image" size={20} />
      </View>
    );
  }

  return <Image {...props} onError={handleError} onLoad={handleLoad} source={activeSource} />;
}

const styles = StyleSheet.create({
  placeholder: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});

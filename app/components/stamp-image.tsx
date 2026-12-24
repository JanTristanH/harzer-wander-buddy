import { Image, type ImageErrorEventData, type ImageProps } from 'expo-image';
import React, { useCallback, useState } from 'react';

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

export function StampImage({ source, onError, ...props }: ImageProps) {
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

  const handleError = useCallback(
    (event: ImageErrorEventData) => {
      if (sourceUri && fallbackSource && !useFallback) {
        markImageVariantFailed(sourceUri);
        setFailedUri(sourceUri);
        return;
      }

      onError?.(event);
    },
    [fallbackSource, onError, sourceUri, useFallback]
  );

  return <Image {...props} onError={handleError} source={activeSource} />;
}

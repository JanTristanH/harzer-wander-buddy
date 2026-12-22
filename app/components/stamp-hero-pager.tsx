import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { BuddyColors } from '@/constants/theme';
import type { StampPhoto } from '@/lib/api';
import { buildAuthenticatedImageSource } from '@/lib/images';

type Props = {
  photos: StampPhoto[];
  accessToken?: string | null;
  index: number;
  onIndexChange: (index: number) => void;
  onOpen: (index: number) => void;
  onTitlePhotoLoad: (size: { width: number; height: number }) => void;
};

/** Swipes through the own photos of a stamp. A single photo stays a plain, tappable image. */
export function StampHeroPager({ photos, accessToken, index, onIndexChange, onOpen, onTitlePhotoLoad }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const indexRef = useRef(index);
  indexRef.current = index;

  // Rotation or a resized window changes the page width; stay on the same photo.
  useEffect(() => {
    if (width > 0) scrollRef.current?.scrollTo({ x: indexRef.current * width, animated: false });
  }, [width, photos.length]);

  const goTo = (next: number) => {
    onIndexChange(next);
    // Web arrows jump directly so intermediate scroll events cannot undo a second click.
    scrollRef.current?.scrollTo({ x: next * width, animated: false });
  };

  return (
    <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={StyleSheet.absoluteFill}>
      <ScrollView
        directionalLockEnabled
        horizontal
        nestedScrollEnabled
        onScroll={({ nativeEvent }) => {
          if (width <= 0) return;
          const next = Math.min(photos.length - 1, Math.max(0, Math.round(nativeEvent.contentOffset.x / width)));
          if (next !== indexRef.current) onIndexChange(next);
        }}
        overScrollMode="never"
        pagingEnabled
        ref={scrollRef}
        scrollEnabled={photos.length > 1}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        style={StyleSheet.absoluteFill}
        testID="stamp-hero-pager">
        {photos.map((photo, position) => (
          <Pressable
            accessibilityLabel={photos.length > 1 ? `Foto ${position + 1} von ${photos.length} ansehen` : 'Fotos ansehen'}
            accessibilityRole="button"
            key={photo.url}
            onPress={() => onOpen(position)}
            style={[styles.page, width > 0 ? { width } : styles.unmeasured]}>
            {({ pressed }) => (
              <>
                {/* Load neighbours early, but not a whole gallery on mobile data. */}
                {Math.abs(position - index) <= 1 ? (
                  <Image
                    cachePolicy="disk"
                    contentFit="cover"
                    onLoad={position === 0 ? ({ source }) => onTitlePhotoLoad(source) : undefined}
                    source={buildAuthenticatedImageSource(photo.url, accessToken, { width: 1024 })}
                    style={StyleSheet.absoluteFill}
                  />
                ) : null}
                <View style={[styles.overlay, pressed && styles.overlayPressed]} />
              </>
            )}
          </Pressable>
        ))}
      </ScrollView>
      {Platform.OS === 'web' && photos.length > 1 ? (
        <>
          <PagerArrow direction="left" disabled={index === 0} onPress={() => goTo(index - 1)} />
          <PagerArrow direction="right" disabled={index === photos.length - 1} onPress={() => goTo(index + 1)} />
        </>
      ) : null}
    </View>
  );
}

/** A mouse cannot swipe, so the web app offers buttons as well. */
function PagerArrow({ direction, disabled, onPress }: { direction: 'left' | 'right'; disabled: boolean; onPress: () => void }) {
  if (disabled) return null;
  return (
    <Pressable
      accessibilityLabel={direction === 'left' ? 'Vorheriges Foto' : 'Nächstes Foto'}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, direction === 'left' ? styles.arrowLeft : styles.arrowRight, pressed && styles.arrowPressed]}>
      <Feather color={BuddyColors.titleText} name={direction === 'left' ? 'chevron-left' : 'chevron-right'} size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { height: '100%', overflow: 'hidden' },
  unmeasured: { width: '100%' },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(22, 28, 22, 0.22)' },
  overlayPressed: { backgroundColor: 'rgba(22, 28, 22, 0.14)' },
  arrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(240,233,221,0.92)',
  },
  arrowLeft: { left: 12 },
  arrowRight: { right: 12 },
  arrowPressed: { opacity: 0.88 },
});

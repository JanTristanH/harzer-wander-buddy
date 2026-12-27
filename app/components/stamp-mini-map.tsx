import Feather from '@expo/vector-icons/Feather';
import { useIsFocused } from 'expo-router/react-navigation';
import React from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { useOfflineMaps } from '@/lib/offline-map-store';
import { isCoveredByPacks, OFFLINE_MAP_MAX_ZOOM } from '@/lib/offline-maps';
import MapView, { Marker, type Region } from '@/components/maps/map-primitives';
import { SectionCard } from '@/components/section-card';
import { SkeletonBlock } from '@/components/skeleton';
import { Radii, Spacing } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { Stampbox } from '@/lib/api';
import { specialMarkerVisualKind } from '@/lib/group-marker';
import {
  getPreGeneratedMapMarkerFallbackImageSource,
  getPreGeneratedMapMarkerImageSource,
} from '@/lib/map-marker-images';
import { geometry } from '@/lib/map-marker-style';
import { isPreviewMapBlocked } from '@/lib/preview-diagnostics';
import { isSpecialStamp } from '@/lib/stamp-catalog';

const MAP_HEIGHT = 168;
const MARKER_ANCHOR = { x: 0.5, y: 1 };
/** Roughly 1.5 km across: shows the surrounding paths without losing the spot. */
const REGION_DELTA = 0.02;

type StampMiniMapProps = {
  stamp: Pick<Stampbox, 'ID' | 'number' | 'name' | 'latitude' | 'longitude' | 'hasVisited' | 'stampType' | 'catalogKey'>;
  isLoading?: boolean;
  isOffline: boolean;
  onPress: () => void;
};

/** Still map section of a stamp's position. Tapping it opens the full map; it never asks for the user's location. */
export function StampMiniMap({ stamp, isLoading = false, isOffline, onPress }: StampMiniMapProps) {
  const colors = useTheme();
  const styles = useStyles();
  const isFocused = useIsFocused();
  const { packs } = useOfflineMaps();
  const { latitude, longitude } = stamp;
  const hasCoordinates =
    typeof latitude === 'number' && Number.isFinite(latitude) &&
    typeof longitude === 'number' && Number.isFinite(longitude);

  if (!hasCoordinates) {
    return (
      <SectionCard title="Lage">
        {isLoading ? (
          <SkeletonBlock height={MAP_HEIGHT} radius={Radii.sm} width="100%" />
        ) : (
          <Text style={styles.hint}>Für diese Stempelstelle liegen keine Koordinaten vor.</Text>
        )}
      </SectionCard>
    );
  }

  const hasSavedMap = isOffline && isCoveredByPacks(packs, latitude, longitude, OFFLINE_MAP_MAX_ZOOM);
  if (!hasSavedMap && (isOffline || isPreviewMapBlocked)) {
    return (
      <SectionCard title="Lage">
        <View style={styles.unavailable}>
          <Feather color={colors.buddy.icon} name={isOffline ? 'wifi-off' : 'map'} size={22} />
          <Text style={[styles.hint, styles.unavailableText]}>
            {isOffline
              ? 'Die Kartenvorschau ist offline nicht verfügbar.'
              : 'Die Kartenvorschau ist in dieser App-Version nicht verfügbar.'}
          </Text>
        </View>
      </SectionCard>
    );
  }

  // Keep the scroll position without retaining a map on every stacked detail screen.
  if (!isFocused) {
    return (
      <SectionCard title="Lage">
        <View style={styles.frame} />
      </SectionCard>
    );
  }

  const region: Region = {
    latitude,
    longitude,
    latitudeDelta: REGION_DELTA,
    longitudeDelta: REGION_DELTA,
  };
  const label = stamp.number?.trim() || '--';
  const special = isSpecialStamp(stamp);
  const baseKind = stamp.hasVisited ? 'visited-stamp' : 'open-stamp';
  const visualKind = special ? specialMarkerVisualKind(baseKind) : baseKind;
  const image =
    getPreGeneratedMapMarkerImageSource({ kind: visualKind, label }) ??
    getPreGeneratedMapMarkerFallbackImageSource(visualKind);
  const accessibilityLabel = `Lage von ${stamp.name} auf der Karte öffnen`;
  const isWeb = Platform.OS === 'web';

  const map = (
    <MapView
      // The region is only read on mount, so corrected coordinates need a new map.
      key={`${latitude}:${longitude}`}
      initialRegion={region}
      interactive={false}
      onPress={isWeb ? onPress : undefined}
      style={styles.map}
      toolbarEnabled={false}
      userInterfaceStyle="light">
      <Marker
        accessibilityLabel={accessibilityLabel}
        anchor={MARKER_ANCHOR}
        coordinate={{ latitude, longitude }}
        image={image}
        key={visualKind}
        onPress={isWeb ? onPress : undefined}
        pinColor={isWeb ? geometry.colors[baseKind] : undefined}
        pinType={special ? 'special' : 'regular'}
        tracksViewChanges={false}
      />
    </MapView>
  );

  return (
    <SectionCard title="Lage">
      {isWeb ? (
        // The map itself handles clicks here so its licence button stays reachable.
        <View style={styles.frame} testID="stamp-mini-map">{map}</View>
      ) : (
        <Pressable
          accessibilityLabel={accessibilityLabel}
          accessibilityRole="button"
          onPress={onPress}
          style={({ pressed }) => [styles.frame, pressed && styles.pressed]}
          testID="stamp-mini-map">
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={styles.map}>
            {map}
          </View>
        </Pressable>
      )}
    </SectionCard>
  );
}

const useStyles = themedStyles((colors) => ({
  frame: {
    height: MAP_HEIGHT,
    borderRadius: Radii.sm,
    overflow: 'hidden',
    backgroundColor: colors.buddy.illustration,
  },
  map: { height: '100%', width: '100%' },
  pressed: { opacity: 0.88 },
  hint: { color: colors.app.textMuted, fontSize: 13, lineHeight: 20 },
  unavailable: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: Radii.sm,
    backgroundColor: colors.buddy.input,
  },
  unavailableText: { flex: 1 },
}));

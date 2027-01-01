import Feather from '@expo/vector-icons/Feather';
import React, { useMemo, useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from '@/components/safe-area';

import MapView, { Marker, type Region } from '@/components/maps/map-primitives';
import { MapStatusBarScrim } from '@/components/maps/map-status-bar-scrim';
import { PlannerButton } from '@/components/tour-planner-ui';
import { Radii, Spacing } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { AppendOnlyMapChildren } from '@/lib/append-only-markers';
import {
  getPreGeneratedMapMarkerFallbackImageSource,
  getPreGeneratedMapMarkerImageSource,
} from '@/lib/map-marker-images';
import { geometry } from '@/lib/map-marker-style';
import { MAP_DETAIL_LONGITUDE_DELTA } from '@/lib/map-stamp-visibility';
import { useOfflineMaps } from '@/lib/offline-map-store';
import { isCoveredByPacks, OFFLINE_MAP_MAX_ZOOM } from '@/lib/offline-maps';
import {
  describeParkingLocation,
  parkingLabel,
  regularStampPoints,
  type LocatedPoint,
  type ParkingSuggestion,
} from '@/lib/parking-suggestions';
import { isPreviewMapBlocked } from '@/lib/preview-diagnostics';
import { useStampsOverviewQuery } from '@/lib/queries';
import type { PointOfInterest } from '@/lib/api';

const MAP_HEIGHT = 200;
const PIN_ANCHOR = { x: 0.5, y: 1 };
const PARKING_DOT_IMAGE = require('@/assets/images/map/parking-dot.png');
/** With a known position, the map opens on this many of the closest spots. */
const NEARBY_COUNT = 6;

function regionAround(points: LocatedPoint[]): Region {
  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const [south, north] = [Math.min(...latitudes), Math.max(...latitudes)];
  const [west, east] = [Math.min(...longitudes), Math.max(...longitudes)];
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta: Math.max(0.02, (north - south) * 1.25),
    longitudeDelta: Math.max(0.02, (east - west) * 1.25),
  };
}

/** Native maps show a finished image, the web map draws the pin around the label. */
function pinProps(kind: 'parking' | 'open-stamp' | 'visited-stamp', label: string) {
  if (Platform.OS === 'web') return { anchor: PIN_ANCHOR, pinColor: geometry.colors[kind], children: <Text>{label}</Text> };
  return {
    anchor: PIN_ANCHOR,
    image: getPreGeneratedMapMarkerImageSource({ kind, label }) ?? getPreGeneratedMapMarkerFallbackImageSource(kind),
  };
}

/** Zoomed out, some 200 full-size pins would hide the map and each other. */
function dotProps() {
  // The web map draws a small pin when the marker has no label.
  if (Platform.OS === 'web') return { anchor: PIN_ANCHOR, pinColor: geometry.colors.parking, children: <View /> };
  return { anchor: { x: 0.5, y: 0.5 }, image: PARKING_DOT_IMAGE };
}

/** Stamps and parking spots as elements for `AppendOnlyMapChildren`, which does not look into components. */
export function renderPlaceMarkers({ stamps, visited, suggestions, showDetails, selectedId, onPressStamp, onPressParking }: {
  stamps: LocatedPoint[];
  visited: ReadonlySet<string>;
  suggestions: ParkingSuggestion[];
  showDetails: boolean;
  selectedId?: string;
  onPressStamp?: (stamp: LocatedPoint) => void;
  onPressParking?: (suggestion: ParkingSuggestion) => void;
}) {
  return [
    ...(showDetails ? stamps : stamps.filter((stamp) => stamp.ID === selectedId)).map((stamp) => {
      const kind = visited.has(stamp.ID) ? 'visited-stamp' : 'open-stamp';
      return (
        <Marker
          key={`${stamp.ID}:${kind}`}
          accessibilityLabel={`Stempel ${stamp.stampNumber} ${stamp.name}`}
          pinType="regular"
          {...pinProps(kind, stamp.stampNumber ?? '')}
          appendOnly
          coordinate={{ latitude: stamp.latitude, longitude: stamp.longitude }}
          onPress={onPressStamp ? () => onPressStamp(stamp) : undefined}
          selected={stamp.ID === selectedId}
          tracksViewChanges={false}
        />
      );
    }),
    ...suggestions.map((suggestion) => {
      const { point } = suggestion;
      const isSelected = point.ID === selectedId;
      const asPin = showDetails || isSelected;
      return (
        <Marker
          key={`${point.ID}:${asPin ? 'pin' : 'dot'}`}
          accessibilityLabel={parkingLabel(suggestion)}
          pinType="parking"
          {...(asPin ? pinProps('parking', 'P') : dotProps())}
          appendOnly
          coordinate={{ latitude: point.latitude, longitude: point.longitude }}
          onPress={onPressParking ? () => onPressParking(suggestion) : undefined}
          selected={isSelected}
          tracksViewChanges={false}
          zIndex={1}
        />
      );
    }),
  ];
}

type ParkingMapProps = {
  /** All parking spots, closest first if the position is known. */
  suggestions: ParkingSuggestion[];
  points: PointOfInterest[];
  isOffline: boolean;
  onChoose: (point: LocatedPoint) => void;
};

/** Small still map of all parking spots. It opens a large one, where a spot can be chosen as the start. */
export function ParkingMap({ suggestions, points, isOffline, onChoose }: ParkingMapProps) {
  const colors = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { packs } = useOfflineMaps();
  const { data: overview } = useStampsOverviewQuery();
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<ParkingSuggestion | null>(null);
  const region = useMemo(() => {
    const nearby = suggestions[0]?.distanceKm != null ? suggestions.slice(0, NEARBY_COUNT) : suggestions;
    return regionAround(nearby.map(({ point }) => point));
  }, [suggestions]);
  const startsDetailed = region.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA;
  const [detailed, setDetailed] = useState(startsDetailed);
  const visited = useMemo(
    () => new Set(overview?.stamps.filter((stamp) => stamp.hasVisited).map((stamp) => stamp.ID)),
    [overview]
  );
  const stamps = useMemo(() => regularStampPoints(points), [points]);

  const hasSavedMap = isOffline && isCoveredByPacks(packs, region.latitude, region.longitude, OFFLINE_MAP_MAX_ZOOM);
  if (!hasSavedMap && (isOffline || isPreviewMapBlocked)) {
    return (
      <View style={styles.unavailable}>
        <Feather color={colors.buddy.icon} name={isOffline ? 'wifi-off' : 'map'} size={22} />
        <Text style={styles.unavailableText}>
          {isOffline
            ? 'Die Karte ist offline nicht verfügbar.'
            : 'Die Karte ist in dieser App-Version nicht verfügbar.'}
        </Text>
      </View>
    );
  }

  const open = () => {
    setSelected(null);
    setDetailed(startsDetailed);
    setExpanded(true);
  };
  const close = () => setExpanded(false);

  const renderMarkers = (interactive: boolean, showDetails: boolean) => (
    <AppendOnlyMapChildren>
      {renderPlaceMarkers({
        stamps, visited, suggestions, showDetails,
        selectedId: interactive ? selected?.point.ID : undefined,
        onPressParking: interactive ? setSelected : undefined,
      })}
    </AppendOnlyMapChildren>
  );

  const still = (
    <MapView
      key={`${region.latitude}:${region.longitude}:${region.longitudeDelta}`}
      initialRegion={region}
      interactive={false}
      onPress={Platform.OS === 'web' ? open : undefined}
      style={styles.map}
      toolbarEnabled={false}>
      {renderMarkers(false, startsDetailed)}
    </MapView>
  );

  return (
    <View>
      <View style={styles.frame} testID="parking-map">
        {/* The large map replaces the small one, so only one is loaded at a time. */}
        {expanded ? null : (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents={Platform.OS === 'web' ? undefined : 'none'}
            style={styles.map}>
            {still}
          </View>
        )}
        <Pressable
          accessibilityLabel="Parkplatzkarte vergrößern"
          accessibilityRole="button"
          onPress={open}
          style={styles.open}>
          <View style={styles.expand}>
            <Feather color={colors.buddy.icon} name="maximize-2" size={18} />
          </View>
        </Pressable>
      </View>
      <Modal accessibilityLabel="Parkplatzkarte" animationType="fade" onRequestClose={close} visible={expanded}>
        <View style={styles.full}>
          <MapView
            attributionPlacement="below-zoom"
            initialRegion={region}
            mapPadding={{ top: insets.top, right: 0, bottom: 0, left: 0 }}
            onRegionChangeComplete={(next) => setDetailed(next.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA)}
            style={styles.fullMap}
            toolbarEnabled={false}>
            {renderMarkers(true, detailed)}
          </MapView>
          <MapStatusBarScrim />
          <Pressable
            accessibilityLabel="Karte schließen"
            accessibilityRole="button"
            onPress={close}
            style={[styles.close, { top: insets.top + 12 }]}>
            <Feather color={colors.buddy.icon} name="minimize-2" size={20} />
          </Pressable>
          <View accessibilityLiveRegion="polite" style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>
            {selected ? (
              <>
                <Text style={styles.name}>{selected.point.name}</Text>
                <Text style={styles.hint}>{describeParkingLocation(selected)}</Text>
                <PlannerButton
                  title="Hier starten"
                  onPress={() => { close(); onChoose(selected.point); }}
                />
              </>
            ) : (
              <Text style={styles.hint}>
                Tippe auf einen Parkplatz, um dort zu starten.{detailed ? '' : ' Beim Hineinzoomen erscheinen auch die Stempel.'}
              </Text>
            )}
          </View>
        </View>
      </Modal>
    </View>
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
  open: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    // Keeps the licence links of the web map reachable.
    bottom: Platform.OS === 'web' ? 56 : 0,
    // Above the panes of the web map.
    zIndex: 1100,
  },
  expand: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line('#c7d2c3'),
    backgroundColor: colors.fill('#ffffff'),
  },
  full: { flex: 1, backgroundColor: colors.buddy.illustration },
  fullMap: { flex: 1, width: '100%' },
  close: {
    position: 'absolute',
    right: 16,
    zIndex: 1100,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line('#c7d2c3'),
    backgroundColor: colors.fill('#ffffff'),
  },
  panel: { paddingHorizontal: 24, paddingTop: 16, gap: 10, backgroundColor: colors.fill('#ffffff') },
  name: { color: colors.ink('#1e2a1e'), fontSize: 18, lineHeight: 24, fontWeight: '600' },
  hint: { color: colors.app.textMuted, fontSize: 15, lineHeight: 21 },
  unavailable: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: Radii.sm,
    backgroundColor: colors.buddy.input,
  },
  unavailableText: { flex: 1, color: colors.app.textMuted, fontSize: 13, lineHeight: 20 },
}));

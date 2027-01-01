import Feather from '@expo/vector-icons/Feather';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

import MapView, { type MapViewRef, type Region } from '@/components/maps/map-primitives';
import { PageButton } from '@/components/page-shell';
import { renderPlaceMarkers } from '@/components/parking-map';
import { useSafeAreaInsets } from '@/components/safe-area';
import { Fonts, Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { PointOfInterest } from '@/lib/api';
import { AppendOnlyMapChildren } from '@/lib/append-only-markers';
import { MAP_DETAIL_LONGITUDE_DELTA } from '@/lib/map-stamp-visibility';
import { useOfflineMaps } from '@/lib/offline-map-store';
import { isCoveredByPacks, OFFLINE_MAP_MAX_ZOOM } from '@/lib/offline-maps';
import { buildParkingSuggestions, regularStampPoints, type LocatedPoint } from '@/lib/parking-suggestions';
import { isPreviewMapBlocked } from '@/lib/preview-diagnostics';
import { usePointsOfInterestQuery, useStampsOverviewQuery } from '@/lib/queries';
import { START_PIN_COLOR, START_PIN_NAME } from '@/lib/start-pin';

type Coordinate = { latitude: number; longitude: number };

const HARZ_REGION: Region = { latitude: 51.7544, longitude: 10.6182, latitudeDelta: 0.42, longitudeDelta: 0.42 };
const NO_POINTS: PointOfInterest[] = [];
/** Close enough to recognise single ways and houses. */
const PLACED_DELTA = 0.02;
const PIN_SIZE = 48;
/** The tip of the icon lies at 22 of its 24 units. */
const PIN_TIP = PIN_SIZE * 22 / 24;
/** Moving the map by this share of its width takes the choice back from a tapped marker. Zooming keeps it. */
const MOVED_SHARE = 0.04;

type StartPinPickerProps = {
  isOffline: boolean;
  /** A pin to move, otherwise the map opens on `region`. */
  pin?: Coordinate | null;
  region?: Region;
  /** What happens with the chosen place. */
  note: string;
  onClose: () => void;
  onChoosePin: (coordinate: Coordinate) => void;
  onChoosePlace: (point: LocatedPoint) => void;
};

/**
 * Full-screen choice of any place as the start of a tour. The pin stays in the middle and the map moves
 * below it, so that neither moving nor zooming can set it by accident. Mount it only while it is open.
 */
export function StartPinPicker({ isOffline, pin, region, note, onClose, onChoosePin, onChoosePlace }: StartPinPickerProps) {
  const colors = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { packs } = useOfflineMaps();
  const { data: points = NO_POINTS } = usePointsOfInterestQuery();
  const { data: overview } = useStampsOverviewQuery();
  const [initialRegion] = useState<Region>(() => pin
    ? { ...pin, latitudeDelta: PLACED_DELTA, longitudeDelta: PLACED_DELTA }
    : region ?? HARZ_REGION);
  const map = useRef<MapViewRef | null>(null);
  const shown = useRef(initialRegion);
  const selectedAt = useRef<Region | null>(null);
  const confirming = useRef(false);
  const [detailed, setDetailed] = useState(initialRegion.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA);
  const [selected, setSelected] = useState<LocatedPoint | null>(null);
  const visited = useMemo(
    () => new Set(overview?.stamps.filter((stamp) => stamp.hasVisited).map((stamp) => stamp.ID)),
    [overview]
  );
  const stamps = useMemo(() => regularStampPoints(points), [points]);
  const suggestions = useMemo(() => buildParkingSuggestions(points, null), [points]);

  const hasSavedMap = isOffline &&
    isCoveredByPacks(packs, initialRegion.latitude, initialRegion.longitude, OFFLINE_MAP_MAX_ZOOM);
  const isUnavailable = !hasSavedMap && (isOffline || isPreviewMapBlocked);

  const select = (point: LocatedPoint) => {
    selectedAt.current = shown.current;
    setSelected(point);
  };
  const zoomBy = async (steps: number) => {
    const camera = await map.current?.getCamera().catch(() => null);
    if (typeof camera?.zoom === 'number') {
      map.current?.animateCamera({ center: camera.center, zoom: camera.zoom + steps }, { duration: 180 });
      return;
    }
    // Apple Maps knows no zoom level.
    const factor = 2 ** -steps;
    map.current?.animateToRegion({
      ...shown.current,
      latitudeDelta: Math.min(1.2, shown.current.latitudeDelta * factor),
      longitudeDelta: Math.min(1.2, shown.current.longitudeDelta * factor),
    }, 180);
  };
  const confirm = async () => {
    if (selected) return onChoosePlace(selected);
    if (confirming.current) return;
    confirming.current = true;
    // The last reported region is outdated while the map still glides.
    const camera = await map.current?.getCamera().catch(() => null);
    const { latitude, longitude } = camera?.center ?? shown.current;
    onChoosePin({ latitude, longitude });
  };

  return (
    <Modal accessibilityLabel="Start auf der Karte wählen" animationType="fade" onRequestClose={onClose} visible>
      <View style={styles.screen}>
        <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
          <Text accessibilityRole="header" style={styles.title}>Start auf der Karte</Text>
          <Pressable
            accessibilityLabel="Abbrechen"
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <Feather color={colors.buddy.icon} name="x" size={22} />
          </Pressable>
        </View>
        {isUnavailable ? (
          <View style={styles.unavailable}>
            <Feather color={colors.buddy.icon} name={isOffline ? 'wifi-off' : 'map'} size={28} />
            <Text style={styles.hint}>
              {isOffline ? 'Die Karte ist offline nicht verfügbar.' : 'Die Karte ist in dieser App-Version nicht verfügbar.'}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.mapArea}>
              <MapView
                ref={map}
                initialRegion={initialRegion}
                keepCenterOnResize
                moveOnMarkerPress={false}
                onPress={(event) => {
                  if ('action' in event.nativeEvent && event.nativeEvent.action === 'marker-press') return;
                  setSelected(null);
                  map.current?.animateCamera({ center: event.nativeEvent.coordinate }, { duration: 250 });
                }}
                onRegionChangeComplete={(next) => {
                  shown.current = next;
                  setDetailed(next.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA);
                  const from = selectedAt.current;
                  if (!from) return;
                  // Zooming keeps the place below the fingers, which moves the center as well.
                  if (Math.abs(next.longitudeDelta / from.longitudeDelta - 1) > 0.01) {
                    selectedAt.current = next;
                  } else if (Math.max(Math.abs(next.latitude - from.latitude), Math.abs(next.longitude - from.longitude))
                    > next.longitudeDelta * MOVED_SHARE) {
                    selectedAt.current = null;
                    setSelected(null);
                  }
                }}
                pitchEnabled={false}
                style={styles.map}
                testID="start-map"
                toolbarEnabled={false}>
                <AppendOnlyMapChildren>
                  {renderPlaceMarkers({
                    stamps, visited, suggestions, showDetails: detailed, selectedId: selected?.ID,
                    onPressStamp: select, onPressParking: ({ point }) => select(point),
                  })}
                </AppendOnlyMapChildren>
              </MapView>
              {selected ? null : (
                <View pointerEvents="none" style={styles.pinArea}>
                  <View accessible accessibilityLabel="Stecknadel in der Kartenmitte" style={styles.pin} testID="start-pin">
                    <MaterialIcons color="#ffffff" name="location-pin" size={PIN_SIZE + 6} style={styles.pinEdge} />
                    <View style={styles.pinHole} />
                    <MaterialIcons color={START_PIN_COLOR} name="location-pin" size={PIN_SIZE} />
                  </View>
                </View>
              )}
              <View style={styles.zoom}>
                {([['plus', 'Karte vergrößern', 1], ['minus', 'Karte verkleinern', -1]] as const).map(([icon, label, steps]) => (
                  <Pressable
                    key={icon}
                    accessibilityLabel={label}
                    accessibilityRole="button"
                    onPress={() => void zoomBy(steps)}
                    style={({ pressed }) => [styles.zoomButton, pressed && styles.pressed]}>
                    <Feather color={colors.buddy.icon} name={icon} size={20} />
                  </Pressable>
                ))}
              </View>
            </View>
            <View style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>
              <ScrollView bounces={false} style={styles.panelScroll} contentContainerStyle={styles.panelCopy}>
                <Text accessibilityLiveRegion="polite" style={styles.name}>
                  {selected ? selected.poiType === 'stamp' ? `#${selected.stampNumber} · ${selected.name}` : selected.name : START_PIN_NAME}
                </Text>
                <Text style={styles.hint}>
                  {selected
                    ? 'Verschiebe die Karte, um stattdessen die Stecknadel zu setzen.'
                    : `Verschiebe die Karte, bis die Stecknadel auf deinem Start steht${detailed ? '' : ', und zoome für die genaue Stelle hinein'}. ${note}`}
                </Text>
              </ScrollView>
              <PageButton label="Hier starten" onPress={() => void confirm()} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.fill('#f5f3ee') },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 24, paddingRight: 12, paddingBottom: 4,
    width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center',
  },
  title: { flex: 1, fontFamily: Fonts.serif, fontSize: 22, lineHeight: 28, color: colors.buddy.titleText },
  close: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  mapArea: { flex: 1, minHeight: 160, overflow: 'hidden', backgroundColor: colors.buddy.illustration },
  map: { flex: 1, width: '100%' },
  // Above the panes of the web map.
  pinArea: { position: 'absolute', top: '50%', left: '50%', zIndex: 1100 },
  pin: { position: 'absolute', left: -PIN_SIZE / 2, top: -PIN_TIP, width: PIN_SIZE, height: PIN_SIZE },
  // A light edge keeps the pin visible on woods and on the dark map.
  pinEdge: { position: 'absolute', left: -3, top: -3 },
  // Without it, markers below show through the hole of the icon.
  pinHole: { position: 'absolute', left: 16, top: 10, width: 16, height: 16, borderRadius: 8, backgroundColor: '#ffffff' },
  zoom: { position: 'absolute', right: 12, top: 12, gap: 8, zIndex: 1100 },
  zoomButton: {
    width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: colors.line('#c7d2c3'), backgroundColor: colors.fill('#ffffff'),
  },
  panel: {
    paddingHorizontal: 24, paddingTop: 16, gap: 12, maxHeight: '48%',
    width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center',
  },
  // With large text the map and the button keep their place.
  panelScroll: { flexGrow: 0, flexShrink: 1 },
  panelCopy: { gap: 4 },
  name: { color: colors.buddy.titleText, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  hint: { color: colors.buddy.body, fontSize: 15, lineHeight: 21 },
  unavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
}));

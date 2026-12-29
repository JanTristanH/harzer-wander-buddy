import {
  Camera, GeoJSONSource, Images, Layer, Map as MapLibreMap, Marker, useCurrentPosition, UserLocation,
  type CameraRef, type MapRef, type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View, type ImageSourcePropType, type NativeSyntheticEvent } from 'react-native';
import type MapView from 'react-native-maps';
import type { Camera as AppCamera, LatLng, Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDuoTabs } from '@/hooks/use-duo-tabs';
import type { ColorScheme } from '@/constants/theme';
import { OfflineMapContext, OfflineMapRegistry, type OfflineMarker } from '@/components/maps/offline-map-context';
import { OfflineMapNotice } from '@/components/maps/offline-map-notice';
import { cameraForBox, coordinatesBox, fromAppZoom, regionBox, toAppZoom, visibleRegion, type MapInsets, type MapSize } from '@/lib/offline-map-camera';
import { geometry } from '@/lib/map-marker-style';
import { offlineMapDirectory } from '@/lib/offline-map-storage';
import { OFFLINE_MAP_ATTRIBUTION, offlineMapStyle } from '@/lib/offline-map-style';
import { isCoveredByPacks, OFFLINE_MAP_MIN_ZOOM, type OfflineMapPack } from '@/lib/offline-maps';
import { getMapSheetBottomOffset } from '@/lib/tab-bar-layout';

const MAX_ZOOM = 18;
const MAX_PRESS_MS = 1000;
const HARZ_REGION: Region = { latitude: 51.75, longitude: 10.65, latitudeDelta: 0.45, longitudeDelta: 0.45 };
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const OVERLAY_IMAGES = {
  'pin-outline-light': require('@/assets/images/map/offline-pin-outline.png'),
  'pin-outline-dark': require('@/assets/images/map/offline-pin-outline-dark.png'),
  'pin-label': require('@/assets/images/map/offline-pin-label.png'),
  'pin-notice': require('@/assets/images/map/offline-pin-notice.png'),
};
const PIN_LAYOUT = { 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true } as const;
const SELECTED_SCALE = geometry.selectedWidth / geometry.outputWidth;
/** Distance from the pin tip to the middle of its number, in units of the text size. */
const labelOffset = (size: number) => -(geometry.height - geometry.badgeY) * geometry.outputHeight / geometry.height / size;
const LABEL_SIZE = geometry.fontSize * geometry.outputWidth / geometry.width;

type SurfaceProps = Omit<React.ComponentProps<typeof MapView>, 'ref'> & {
  packs: OfflineMapPack[];
  interactive: boolean;
  noNetwork: boolean;
  scheme: ColorScheme;
  attributionPlacement?: 'bottom-right' | 'below-zoom';
  attributionBottomOffset?: number;
};

const imageKey = (image: ImageSourcePropType) => `pin:${typeof image === 'number' ? image : Image.resolveAssetSource(image)?.uri}`;

function MapFeatures({ registry, isOwnTouch, scheme }: { registry: OfflineMapRegistry; isOwnTouch: () => boolean; scheme: ColorScheme }) {
  const version = useSyncExternalStore(registry.subscribe, registry.getVersion);
  const { pins, lines, views, images } = useMemo(() => {
    void version;
    const images: Record<string, { source: ImageSourcePropType }> = {};
    const pins: GeoJSON.Feature[] = [];
    const views: [string, OfflineMarker][] = [];
    for (const [id, marker] of registry.markers) {
      if (!marker.image) { views.push([id, marker]); continue; }
      const key = imageKey(marker.image);
      images[key] = { source: marker.image };
      pins.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [marker.coordinate.longitude, marker.coordinate.latitude] },
        properties: { id, image: key, label: marker.label ?? '', selected: marker.selected, notice: marker.notice,
          // Southern pins overlap northern ones, as on the online maps.
          order: marker.zIndex + (90 - marker.coordinate.latitude) / 100 } });
    }
    const lines: GeoJSON.Feature[] = [...registry.lines.values()].filter(line => line.coordinates.length > 1)
      .sort((a, b) => a.order - b.order)
      .map(line => ({ type: 'Feature', properties: { color: line.color, width: line.width, order: line.order },
        geometry: { type: 'LineString', coordinates: line.coordinates.map(point => [point.longitude, point.latitude]) } }));
    return { pins, lines, views, images };
  }, [registry, version]);

  const pressPin = useCallback((event: NativeSyntheticEvent<{ features?: GeoJSON.Feature[] }>) => {
    const top = [...event.nativeEvent.features ?? []].sort((a, b) =>
      Number(b.properties?.selected ?? false) - Number(a.properties?.selected ?? false) ||
      (b.properties?.order ?? 0) - (a.properties?.order ?? 0))[0];
    if (!top) return;
    event.stopPropagation();
    if (!isOwnTouch()) return;
    registry.markers.get(top.properties?.id)?.onPress?.();
  }, [isOwnTouch, registry]);

  return <>
    <Images images={{ ...OVERLAY_IMAGES, ...images }} />
    <GeoJSONSource id="hwb-lines" data={{ type: 'FeatureCollection', features: lines }}>
      <Layer id="hwb-lines" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'order'] }}
        paint={{ 'line-color': ['get', 'color'], 'line-width': ['get', 'width'] }} />
    </GeoJSONSource>
    <GeoJSONSource id="hwb-pins" data={{ type: 'FeatureCollection', features: pins }} onPress={pressPin}>
      <Layer id="hwb-pins" type="symbol" filter={['!', ['get', 'selected']]}
        layout={{ ...PIN_LAYOUT, 'icon-image': ['get', 'image'], 'symbol-sort-key': ['get', 'order'] }} />
      {/* Numbers hide each other where pins crowd; zooming in shows them. */}
      <Layer id="hwb-pin-labels" type="symbol" filter={['all', ['!', ['get', 'selected']], ['!=', ['get', 'label'], '']]}
        layout={{ 'icon-image': 'pin-label', 'icon-anchor': 'bottom', 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'],
          'text-size': LABEL_SIZE, 'text-offset': [0, labelOffset(LABEL_SIZE)] }}
        paint={{ 'text-color': geometry.textColor }} />
      <Layer id="hwb-pin-notices" type="symbol" filter={['all', ['!', ['get', 'selected']], ['get', 'notice']]}
        layout={{ ...PIN_LAYOUT, 'icon-image': 'pin-notice', 'symbol-sort-key': ['get', 'order'] }} />
      <Layer id="hwb-selected-outline" type="symbol" filter={['get', 'selected']}
        layout={{ ...PIN_LAYOUT, 'icon-image': `pin-outline-${scheme}`, 'icon-size': SELECTED_SCALE }} />
      <Layer id="hwb-selected-pin" type="symbol" filter={['get', 'selected']}
        layout={{ ...PIN_LAYOUT, 'icon-image': ['get', 'image'], 'icon-size': SELECTED_SCALE }} />
      <Layer id="hwb-selected-label" type="symbol" filter={['all', ['get', 'selected'], ['!=', ['get', 'label'], '']]}
        layout={{ ...PIN_LAYOUT, 'icon-image': 'pin-label', 'icon-size': SELECTED_SCALE, 'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Regular'], 'text-size': LABEL_SIZE * SELECTED_SCALE, 'text-allow-overlap': true,
          'text-offset': [0, labelOffset(LABEL_SIZE)] }}
        paint={{ 'text-color': geometry.textColor }} />
      <Layer id="hwb-selected-notice" type="symbol" filter={['all', ['get', 'selected'], ['get', 'notice']]}
        layout={{ ...PIN_LAYOUT, 'icon-image': 'pin-notice', 'icon-size': SELECTED_SCALE }} />
    </GeoJSONSource>
    {/* The map below a view reports the same tap as well; using up the touch keeps it from deselecting. */}
    {views.map(([id, marker]) => marker.children ? (
      <Marker key={id} id={id} anchor="bottom" lngLat={[marker.coordinate.longitude, marker.coordinate.latitude]}
        onPress={() => { if (isOwnTouch()) marker.onPress?.(); }}>
        <View collapsable={false}>{marker.children}</View>
      </Marker>
    ) : null)}
  </>;
}

/** Reports positions in the shape of the online maps, so the screens need no second code path. */
function PositionReporter({ onChange }: { onChange: NonNullable<SurfaceProps['onUserLocationChange']> }) {
  const position = useCurrentPosition();
  const callback = useRef(onChange);
  useEffect(() => { callback.current = onChange; });
  useEffect(() => {
    if (!position) return;
    const { latitude, longitude } = position.coords;
    callback.current({ nativeEvent: { coordinate: { latitude, longitude } } } as Parameters<typeof onChange>[0]);
  }, [position]);
  return null;
}

/**
 * Draws a map screen from saved tiles, without network or because the user chose it. It takes the props and
 * offers the ref methods of the online map that the app uses.
 */
export const OfflineMapSurface = React.forwardRef<MapView, SurfaceProps>(function OfflineMapSurface({
  packs, interactive, noNetwork, scheme, attributionPlacement, attributionBottomOffset, children, style, initialRegion, mapPadding,
  showsUserLocation, onUserLocationChange, onMapReady, onPress, onRegionChange, onRegionChangeComplete,
}, ref) {
  const [registry] = useState(() => new OfflineMapRegistry());
  const map = useRef<MapRef>(null);
  const camera = useRef<CameraRef>(null);
  const safeArea = useSafeAreaInsets();
  const hasNativeTabs = useDuoTabs();
  const insets: MapInsets = { ...NO_INSETS, ...mapPadding };
  const layout = useRef<{ size: MapSize; insets: MapInsets }>({ size: { width: 0, height: 0 }, insets });
  useLayoutEffect(() => { layout.current.insets = insets; });
  const [start, setStart] = useState<{ center: [number, number]; zoom: number } | null>(null);
  const ready = useRef(false);
  // On Android a tap on controls above the map also reaches MapLibre. React Native knows the
  // touched view, so only touches that began on the map itself count as map presses.
  const touchedAt = useRef(0);
  const isOwnTouch = useCallback(() => {
    const own = Date.now() - touchedAt.current < MAX_PRESS_MS;
    touchedAt.current = 0; // One touch is at most one press.
    return own;
  }, []);
  const [failed, setFailed] = useState(false);
  const [covered, setCovered] = useState(true);
  const mapStyle = useMemo(() => offlineMapStyle(packs, pack => offlineMapDirectory(pack).uri, scheme), [packs, scheme]);

  useImperativeHandle(ref, () => {
    const show = (box: ReturnType<typeof regionBox>, padding: MapInsets, duration: number) => {
      const { size, insets } = layout.current;
      if (!size.width || !size.height) return;
      // Like the online maps, showing a region also turns the map back to north.
      camera.current?.easeTo({
        ...cameraForBox(box, size, { top: insets.top + padding.top, right: insets.right + padding.right,
          bottom: insets.bottom + padding.bottom, left: insets.left + padding.left }, OFFLINE_MAP_MIN_ZOOM, MAX_ZOOM),
        bearing: 0, pitch: 0, duration, easing: 'ease',
      });
    };
    return {
      animateToRegion: (next: Region, duration = 500) => show(regionBox(next), NO_INSETS, duration),
      fitToCoordinates: (coordinates: LatLng[], options) => {
        if (coordinates.length) show(coordinatesBox(coordinates), { ...NO_INSETS, ...options?.edgePadding }, options?.animated === false ? 0 : 500);
      },
      animateCamera: async (next: Partial<AppCamera>, options?: { duration?: number }) => {
        const current = await map.current?.getViewState();
        if (!current) return;
        camera.current?.easeTo({
          center: next.center ? [next.center.longitude, next.center.latitude] : current.center,
          zoom: next.zoom === undefined ? current.zoom : fromAppZoom(next.zoom),
          bearing: next.heading ?? current.bearing, pitch: next.pitch ?? current.pitch, duration: options?.duration ?? 500,
        });
      },
      getCamera: async () => {
        const current = await map.current?.getViewState();
        if (!current) throw new Error('Karte ist noch nicht bereit.');
        return { center: { longitude: current.center[0], latitude: current.center[1] }, zoom: toAppZoom(current.zoom),
          heading: current.bearing, pitch: current.pitch, altitude: 0 };
      },
    } as Partial<MapView> as MapView;
  }, []);

  function report({ center, zoom, userInteraction }: ViewStateChangeEvent, complete: boolean) {
    const next = visibleRegion(center, zoom, layout.current.size, layout.current.insets);
    const details = { isGesture: userInteraction };
    if (userInteraction) touchedAt.current = 0; // This touch moved the map.
    if (!complete) { onRegionChange?.(next, details); return; }
    setCovered(isCoveredByPacks(packs, next.latitude, next.longitude, zoom));
    onRegionChangeComplete?.(next, details);
  }

  return (
    <View style={[style, styles.clip]} onLayout={({ nativeEvent: { layout: { width, height } } }) => {
      layout.current.size = { width, height };
      if (!start && width && height) {
        setStart(cameraForBox(regionBox(initialRegion ?? HARZ_REGION), { width, height }, insets, OFFLINE_MAP_MIN_ZOOM, MAX_ZOOM));
      }
    }} onTouchStart={() => { touchedAt.current = Date.now(); }} testID="offline-map-surface">
      <OfflineMapContext.Provider value={registry}>
        {start ? <MapLibreMap
          ref={map}
          // The default SurfaceView cuts a hole into the Android window. The hole outlives the view, so
          // after returning to the online map the edges of the whole app stayed black or gray.
          androidView="texture"
          mapStyle={mapStyle}
          style={StyleSheet.absoluteFill}
          attribution={false} logo={false} compass={false}
          dragPan={interactive} touchZoom={interactive} doubleTapZoom={interactive} touchRotate={interactive} touchPitch={interactive}
          onDidFinishLoadingStyle={() => {
            if (ready.current) return;
            ready.current = true;
            onMapReady?.();
          }}
          onDidFailLoadingMap={() => setFailed(true)}
          onPress={event => {
            if (!isOwnTouch()) return;
            const [longitude, latitude] = event.nativeEvent.lngLat;
            onPress?.({ nativeEvent: { coordinate: { latitude, longitude } } } as Parameters<NonNullable<typeof onPress>>[0]);
          }}
          onRegionIsChanging={onRegionChange ? event => report(event.nativeEvent, false) : undefined}
          onRegionDidChange={event => report(event.nativeEvent, true)}>
          <Camera ref={camera} minZoom={OFFLINE_MAP_MIN_ZOOM} maxZoom={MAX_ZOOM}
            initialViewState={start} />
          <MapFeatures isOwnTouch={isOwnTouch} registry={registry} scheme={scheme} />
          {showsUserLocation ? <UserLocation accuracy /> : null}
          {showsUserLocation && onUserLocationChange ? <PositionReporter onChange={onUserLocationChange} /> : null}
        </MapLibreMap> : null}
        {children}
      </OfflineMapContext.Provider>
      {interactive && (failed || !covered) ? (
        <OfflineMapNotice>{failed
          ? 'Die gespeicherte Karte lässt sich nicht öffnen. Lade sie mit Internetverbindung neu.'
          : noNetwork
            ? 'Hier ist keine Karte gespeichert. Ohne Internet siehst du nur deine geladenen Bereiche.'
            : 'Hier ist keine Karte gespeichert. Wähle über das Ebenen-Symbol eine andere Karte oder lade diesen Bereich herunter.'}</OfflineMapNotice>
      ) : null}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Offline-Karte. ${OFFLINE_MAP_ATTRIBUTION}`}
        onPress={() => { void Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => undefined); }}
        style={[styles.attribution, scheme === 'dark' && styles.attributionDark, attributionPlacement === 'bottom-right' ? styles.right : styles.left, {
          bottom: attributionPlacement === 'below-zoom'
            ? attributionBottomOffset ?? getMapSheetBottomOffset(safeArea.bottom, hasNativeTabs)
            : insets.bottom + 4,
        }]}>
        <Text style={[styles.attributionText, scheme === 'dark' && styles.attributionTextDark]}>{interactive ? 'Offline · ' : ''}{OFFLINE_MAP_ATTRIBUTION}</Text>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  attribution: { position: 'absolute', maxWidth: '72%', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: 'rgba(250, 249, 244, 0.85)' },
  attributionDark: { backgroundColor: 'rgba(20, 25, 20, 0.85)' },
  attributionText: { color: '#3f503f', fontSize: 9, lineHeight: 12 },
  attributionTextDark: { color: '#c3d3c4' },
  left: { left: 12 },
  right: { right: 8, maxWidth: '94%' },
});

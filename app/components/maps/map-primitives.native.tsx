import MapView, {
  Marker as NativeMarker,
  Polyline as NativePolyline,
  type Camera,
  type LatLng,
  type Region,
} from 'react-native-maps';
import Svg, { Path } from 'react-native-svg';
import { appendOnlyMarkerStyle } from '@/lib/append-only-markers';
import { geometry, type PinType, markerHeight } from '@/lib/map-marker-style';
import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from '@/components/safe-area';
import { OfflineLineEntry, OfflineMarkerEntry, useOfflineMapRegistry } from '@/components/maps/offline-map-context';
import { OfflineMapNotice } from '@/components/maps/offline-map-notice';
import { MapSchemeContext, useMapScheme } from '@/hooks/use-map-scheme';
import { useSteadyConnectivity } from '@/lib/connectivity';
import { GOOGLE_NIGHT_MAP_BACKGROUND } from '@/lib/google-night-map-style';
import { SELECTED_MARKER_Z_INDEX } from '@/lib/map-marker-selection';
import { shownMapView, type MapViewChoice } from '@/lib/map-view-preference';
import { nativeMapStyleProps } from '@/lib/native-map-style';
import { useOfflineMaps } from '@/lib/offline-map-store';
import { isPreviewMapBlocked, recordPreviewEvent } from '@/lib/preview-diagnostics';

export type { Camera, LatLng, Region };

export type MapViewRef = MapView;
type NativeMapViewProps = Omit<React.ComponentProps<typeof MapView>, 'userInterfaceStyle' | 'customMapStyle'> & {
  attributionPlacement?: 'bottom-right' | 'below-zoom';
  attributionBottomOffset?: number;
  /** Web only, native maps always keep their center. */
  keepCenterOnResize?: boolean;
  scrollWheelZoomEnabled?: boolean;
  controlsAtTop?: boolean;
  /** `mapPadding.bottom` starts at the screen edge, like the height of a sheet, and so includes the safe area. */
  paddingFromScreenEdge?: boolean;
  /** `false` turns the map into a still preview without gestures. */
  interactive?: boolean;
  /** Map chosen by the user. Without network a saved map still takes over. */
  mapView?: MapViewChoice;
};

/** Satellite images come with place and road names, so that hikers keep their bearings. */
const MAP_TYPES = { standard: 'standard', satellite: 'hybrid', terrain: 'terrain' } as const;
const SWITCH_QUIET_MS = 2500;
/** Pins must not stay hidden for long when tiles are slow or missing. */
const DARK_COVER_MAX_MS = 2500;

const isSameView = (a: Region, b: Region) =>
  Math.abs(a.latitude - b.latitude) < a.latitudeDelta * 0.1 &&
  Math.abs(a.longitude - b.longitude) < a.longitudeDelta * 0.1 &&
  Math.abs(a.longitudeDelta - b.longitudeDelta) < a.longitudeDelta * 0.2;

const STILL_MAP_PROPS = {
  liteMode: true,
  scrollEnabled: false,
  zoomEnabled: false,
  rotateEnabled: false,
  pitchEnabled: false,
  showsCompass: false,
} as const;

/**
 * Online the map comes from Google or Apple. Without network or on request, and with at least one
 * saved area, the same screen is drawn from local tiles. The region survives the change.
 */
const AppMapView = React.forwardRef<MapView, NativeMapViewProps>(function AppMapView({ mapView = 'standard', ...props }, ref) {
  const { packs, loaded } = useOfflineMaps();
  const { offline: disconnected, confirmedOffline: noNetwork } = useSteadyConnectivity();
  const shown = shownMapView(mapView, { noNetwork, hasPacks: packs.length > 0 });
  const offline = shown === 'offline';
  const scheme = useMapScheme(shown);
  // Apple Maps does not report the region it starts with.
  const lastRegion = useRef<Region | null>(props.initialRegion ?? null);
  const [mode, setMode] = useState<{ offline: boolean; region: Region | null }>({ offline, region: null });
  useLayoutEffect(() => {
    if (mode.offline !== offline) setMode({ offline, region: lastRegion.current });
  }, [mode.offline, offline]);
  // The offline banner and the other map shift the region without the user moving it. Screens
  // read live changes as gestures and would fold an open sheet; settled regions still arrive.
  const quietUntil = useRef(0);
  const isFirstRender = useRef(true);
  useLayoutEffect(() => {
    if (!isFirstRender.current) quietUntil.current = Date.now() + SWITCH_QUIET_MS;
    isFirstRender.current = false;
  }, [disconnected, offline]);
  const mapProps = {
    ...props,
    initialRegion: mode.region ?? props.initialRegion,
    onRegionChangeComplete: ((region, details) => {
      // Each renderer reports a slightly different region for the same start. Adopting it would
      // move the map a little further with every change of the network.
      if (Date.now() >= quietUntil.current || !lastRegion.current || !isSameView(lastRegion.current, region)) lastRegion.current = region;
      props.onRegionChangeComplete?.(region, details);
    }) as NativeMapViewProps['onRegionChangeComplete'],
    onRegionChange: props.onRegionChange && ((region, details) => {
      if (Date.now() >= quietUntil.current) props.onRegionChange?.(region, details);
    }) as NativeMapViewProps['onRegionChange'],
  };
  if (!mode.offline || !packs.length) {
    return <MapSchemeContext.Provider value={scheme}>
      <NativeMapView ref={ref} {...mapProps} mapType={MAP_TYPES[shown === 'offline' ? 'standard' : shown]} />
      {noNetwork && loaded && props.interactive !== false ? (
        <OfflineMapNotice>Ohne Internet kann die Karte leer bleiben. Lade vor der nächsten Wanderung unter „Offline-Karten“ den Harz herunter.</OfflineMapNotice>
      ) : null}
    </MapSchemeContext.Provider>;
  }
  // Loaded on demand: the online map must not pay for the second renderer.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { OfflineMapSurface } = require('./offline-map-surface') as typeof import('./offline-map-surface');
  return <MapSchemeContext.Provider value={scheme}>
    <OfflineMapSurface ref={ref} {...mapProps} interactive={props.interactive ?? true} noNetwork={noNetwork} packs={packs} scheme={scheme} />
  </MapSchemeContext.Provider>;
});

const NativeMapView = React.forwardRef<MapView, NativeMapViewProps>(function NativeMapView(
  { attributionPlacement: _attributionPlacement, attributionBottomOffset: _attributionBottomOffset, keepCenterOnResize: _keepCenterOnResize, scrollWheelZoomEnabled: _scrollWheelZoomEnabled, controlsAtTop: _controlsAtTop, paddingFromScreenEdge = false, interactive = true, ...props },
  ref
) {
  const scheme = useContext(MapSchemeContext);
  const insets = useSafeAreaInsets();
  // Apple Maps adds the safe area to the padding, which left Apple's logo floating above the sheet.
  const mapPadding = Platform.OS === 'ios' && paddingFromScreenEdge && props.mapPadding
    ? { ...props.mapPadding, bottom: Math.max(0, props.mapPadding.bottom - insets.bottom) }
    : props.mapPadding;
  // Google paints its empty map light, whatever the style, until the first tiles are there.
  const [isCovered, setIsCovered] = useState(Platform.OS === 'android' && scheme === 'dark');
  useEffect(() => {
    if (!isCovered) return;
    const timer = setTimeout(() => setIsCovered(false), DARK_COVER_MAX_MS);
    return () => clearTimeout(timer);
  }, [isCovered]);
  useEffect(() => {
    void recordPreviewEvent(isPreviewMapBlocked ? 'map.blocked_missing_key' : 'map.opened');
  }, []);
  if (isPreviewMapBlocked) {
    return (
      <View style={[props.style, styles.unavailable]} accessibilityRole="alert">
        <Text style={styles.title}>Karte in dieser Preview nicht verfügbar</Text>
        <Text style={styles.message}>Der Google-Maps-Key fehlt in diesem Android-Build. Liste und Anmeldung können weiter verwendet werden.</Text>
        <Text style={styles.message}>Details stehen im Profil unter „Technische Details → Preview-Protokoll“.</Text>
      </View>
    );
  }
  const schemeProps = Platform.OS === 'ios' && props.mapType === 'hybrid' ? undefined : nativeMapStyleProps(scheme);
  const map = <MapView ref={ref} {...schemeProps} {...(interactive ? undefined : STILL_MAP_PROPS)} {...props} mapPadding={mapPadding}
    style={Platform.OS === 'android' ? StyleSheet.absoluteFill : props.style}
    onMapLoaded={(event) => {
      setIsCovered(false);
      props.onMapLoaded?.(event);
    }}
    onMapReady={(event) => {
      void recordPreviewEvent('map.ready');
      props.onMapReady?.(event);
    }} />;
  if (Platform.OS !== 'android') return map;
  return <View style={props.style}>
    {map}
    {isCovered && scheme === 'dark' && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.darkCover]} testID="dark-map-cover" />}
  </View>;
});

type MarkerProps = React.ComponentProps<typeof NativeMarker> & {
  noticeBadge?: boolean;
  selected?: boolean;
  pinType?: PinType;
  /** Tour badges/halos must not cover the selected GPS pin. */
  selectionOverlay?: boolean;
  /** Set on every marker of a list ordered by `useAppendOnlyMarkers`; a number is the height of its custom children. */
  appendOnly?: boolean | number;
  /** Image and number for the offline map, where a pin with child views would be slow. */
  offlinePin?: { image: ImageSourcePropType; label?: string };
};

const SELECTED_PIN_IMAGE = require('@/assets/images/map/selected-pin.png');

const Marker = React.forwardRef<React.ComponentRef<typeof NativeMarker>, MarkerProps>(function Marker(
  { pinType, selected: selectedProp, selectionOverlay = false, noticeBadge = false, appendOnly = false, offlinePin, ...props },
  ref
) {
  const offlineMap = useOfflineMapRegistry();
  const scheme = useContext(MapSchemeContext);
  const selected = selectedProp ?? props.accessibilityState?.selected ?? false;
  const innerRef = React.useRef<React.ComponentRef<typeof NativeMarker>>(null);
  const heldRef = React.useRef<React.ComponentRef<typeof NativeMarker>>(null);
  React.useImperativeHandle(ref, () => innerRef.current as React.ComponentRef<typeof NativeMarker>);
  // Android snapshots the enlarged pin before its bitmap is decoded, which showed only the black outline.
  // Until then the normal pin stays and the enlarged one is invisible. iOS must not insert markers.
  const [isPinDrawn, setIsPinDrawn] = useState(false);
  if (!selected && isPinDrawn) setIsPinDrawn(false);
  const awaitsPin = Platform.OS === 'android' && selected && !!pinType && !!props.image && !isPinDrawn;
  if (selected && selectionOverlay) return null;
  if (offlineMap) {
    const image = offlinePin?.image ?? (props.image as ImageSourcePropType | undefined) ?? (props.children ? undefined : SELECTED_PIN_IMAGE);
    return <OfflineMarkerEntry registry={offlineMap} coordinate={props.coordinate as LatLng} image={image} label={offlinePin?.label}
      selected={selected} notice={noticeBadge && (!selected || !!pinType)} zIndex={props.zIndex ?? 0}
      onPress={props.onPress as (() => void) | undefined}>{props.children}</OfflineMarkerEntry>;
  }
  function renderPin(selected: boolean) {
    const pinRef = selected || !awaitsPin ? innerRef : heldRef;
    const selectedPin = selected && !!pinType;
    const showNotice = noticeBadge && (!selected || selectedPin);
    const width = selectedPin ? geometry.selectedWidth : geometry.outputWidth;
    const size = { width, height: markerHeight(width) };
    const contentHeight = selectedPin || showNotice ? size.height
      : !selected && props.children ? typeof appendOnly === 'number' ? appendOnly : geometry.outputHeight : 0;

    const showBitmap = () => {
      pinRef.current?.redraw();
      // The native redraw is queued; the new icon must be in place before the pin becomes visible.
      if (selected && awaitsPin) requestAnimationFrame(() => setIsPinDrawn(true));
    };
    return (
      <NativeMarker
        {...props}
        // Recreate only the changed native marker to discard stale child snapshots
        // when returning from a bitmap to a custom group marker with tracking off.
        key={selected ? `selected-${scheme}` : 'normal'}
        ref={pinRef}
        style={appendOnly ? [props.style, appendOnlyMarkerStyle(contentHeight)] : props.style}
        accessibilityState={{ ...props.accessibilityState, selected }}
        opacity={selected && awaitsPin ? 0 : props.opacity}
        image={selectedPin ? undefined : selected ? SELECTED_PIN_IMAGE : showNotice ? undefined : props.image}
        tracksViewChanges={selected ? false : props.tracksViewChanges}
        zIndex={selected ? SELECTED_MARKER_Z_INDEX : props.zIndex}>
        {selectedPin || showNotice ? <View collapsable={false} style={size}>
          {selectedPin && <Svg {...size} style={StyleSheet.absoluteFill} viewBox={`0 0 ${geometry.width} ${geometry.height}`}>
            <Path d={geometry.pinPath} stroke={geometry.outlineColors[scheme]} strokeWidth={6} />
          </Svg>}
          {/* After an OTA update images come from files, which Android fades in; the redraw would catch them transparent. */}
          {props.image ? <Image fadeDuration={0} onLoad={showBitmap} onError={showBitmap} source={props.image} style={size} /> :
            <View style={selectedPin && { alignSelf: 'center', marginTop: (size.height - geometry.outputHeight) / 2, transform: [{ scale: width / geometry.outputWidth }] }}>{props.children}</View>}
          {showNotice && <Text allowFontScaling={false} style={{ position: 'absolute', right: 0, top: 0, borderRadius: 9, backgroundColor: '#ffe19a', color: '#713b09', fontSize: 10, lineHeight: 14, width: 15, textAlign: 'center', includeFontPadding: false }}>⚡</Text>}
        </View> : selected ? null : props.children}
      </NativeMarker>
    );
  }

  // The keys keep the pin that is already on the map.
  return awaitsPin ? <>{renderPin(false)}{renderPin(true)}</> : renderPin(selected);
});

// React Native lists static children before all others. Lines need the same position as append-only
// markers, or a new marker would still be inserted before them.
function Polyline(props: React.ComponentProps<typeof NativePolyline>) {
  const offlineMap = useOfflineMapRegistry();
  if (!offlineMap) return <NativePolyline {...props} style={[props.style, appendOnlyMarkerStyle(0)]} />;
  return <OfflineLineEntry registry={offlineMap} coordinates={props.coordinates}
    color={String(props.strokeColor ?? '#000')} width={props.strokeWidth ?? 1} order={props.zIndex ?? 0} />;
}

export default AppMapView;
export { Marker, Polyline };

const styles = StyleSheet.create({
  darkCover: { backgroundColor: GOOGLE_NIGHT_MAP_BACKGROUND },
  unavailable: { flex: 1, backgroundColor: '#f3f5ee', justifyContent: 'center', padding: 28, gap: 14 },
  title: { color: '#1e2a1e', fontSize: 20, fontWeight: '600' },
  message: { color: '#4d5d4d', fontSize: 15, lineHeight: 22 },
});

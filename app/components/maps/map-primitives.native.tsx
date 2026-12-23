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
import React, { useEffect } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { SELECTED_MARKER_Z_INDEX } from '@/lib/map-marker-selection';
import { isPreviewMapBlocked, recordPreviewEvent } from '@/lib/preview-diagnostics';

export type { Camera, LatLng, Region };

export type MapViewRef = MapView;
type NativeMapViewProps = React.ComponentProps<typeof MapView> & {
  attributionPlacement?: 'bottom-right' | 'below-zoom';
  attributionBottomOffset?: number;
  scrollWheelZoomEnabled?: boolean;
  controlsAtTop?: boolean;
  /** `false` turns the map into a still preview without gestures. */
  interactive?: boolean;
};

const STILL_MAP_PROPS = {
  liteMode: true,
  scrollEnabled: false,
  zoomEnabled: false,
  rotateEnabled: false,
  pitchEnabled: false,
  showsCompass: false,
} as const;

const NativeMapView = React.forwardRef<MapView, NativeMapViewProps>(function NativeMapView(
  { attributionPlacement: _attributionPlacement, attributionBottomOffset: _attributionBottomOffset, scrollWheelZoomEnabled: _scrollWheelZoomEnabled, controlsAtTop: _controlsAtTop, interactive = true, ...props },
  ref
) {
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
  return <MapView ref={ref} {...(interactive ? undefined : STILL_MAP_PROPS)} {...props} onMapReady={(event) => {
    void recordPreviewEvent('map.ready');
    props.onMapReady?.(event);
  }} />;
});

type MarkerProps = React.ComponentProps<typeof NativeMarker> & {
  noticeBadge?: boolean;
  selected?: boolean;
  pinType?: PinType;
  /** Tour badges/halos must not cover the selected GPS pin. */
  selectionOverlay?: boolean;
  /** Set on every marker of a list ordered by `useAppendOnlyMarkers`; a number is the height of its custom children. */
  appendOnly?: boolean | number;
};

const SELECTED_PIN_IMAGE = require('@/assets/images/map/selected-pin.png');

const Marker = React.forwardRef<React.ComponentRef<typeof NativeMarker>, MarkerProps>(function Marker(
  { pinType, selected: selectedProp, selectionOverlay = false, noticeBadge = false, appendOnly = false, ...props },
  ref
) {
  const selected = selectedProp ?? props.accessibilityState?.selected ?? false;
  const innerRef = React.useRef<React.ComponentRef<typeof NativeMarker>>(null);
  React.useImperativeHandle(ref, () => innerRef.current as React.ComponentRef<typeof NativeMarker>);
  const selectedPin = selected && !!pinType;
  const showNotice = noticeBadge && (!selected || selectedPin);
  const width = selectedPin ? geometry.selectedWidth : geometry.outputWidth;
  const size = { width, height: markerHeight(width) };
  if (selected && selectionOverlay) return null;
  const contentHeight = selectedPin || showNotice ? size.height
    : !selected && props.children ? typeof appendOnly === 'number' ? appendOnly : geometry.outputHeight : 0;

  return (
    <NativeMarker
      {...props}
      // Recreate only the changed native marker to discard stale child snapshots
      // when returning from a bitmap to a custom group marker with tracking off.
      key={selected ? 'selected' : 'normal'}
      ref={innerRef}
      style={appendOnly ? [props.style, appendOnlyMarkerStyle(contentHeight)] : props.style}
      accessibilityState={{ ...props.accessibilityState, selected }}
      image={selectedPin ? undefined : selected ? SELECTED_PIN_IMAGE : showNotice ? undefined : props.image}
      tracksViewChanges={selected ? false : props.tracksViewChanges}
      zIndex={selected ? SELECTED_MARKER_Z_INDEX : props.zIndex}>
      {selectedPin || showNotice ? <View collapsable={false} style={size}>
        {selectedPin && <Svg {...size} style={StyleSheet.absoluteFill} viewBox={`0 0 ${geometry.width} ${geometry.height}`}>
          <Path d={geometry.pinPath} stroke={geometry.textColor} strokeWidth={6} />
        </Svg>}
        {props.image ? <Image onLoad={() => innerRef.current?.redraw()} source={props.image} style={size} /> :
          <View style={selectedPin && { alignSelf: 'center', marginTop: (size.height - geometry.outputHeight) / 2, transform: [{ scale: width / geometry.outputWidth }] }}>{props.children}</View>}
        {showNotice && <Text allowFontScaling={false} style={{ position: 'absolute', right: 0, top: 0, borderRadius: 9, backgroundColor: '#ffe19a', color: '#713b09', fontSize: 10, lineHeight: 14, width: 15, textAlign: 'center', includeFontPadding: false }}>⚡</Text>}
      </View> : selected ? null : props.children}
    </NativeMarker>
  );
});

// React Native lists static children before all others. Lines need the same position as append-only
// markers, or a new marker would still be inserted before them.
function Polyline(props: React.ComponentProps<typeof NativePolyline>) {
  return <NativePolyline {...props} style={[props.style, appendOnlyMarkerStyle(0)]} />;
}

export default NativeMapView;
export { Marker, Polyline };

const styles = StyleSheet.create({
  unavailable: { flex: 1, backgroundColor: '#f3f5ee', justifyContent: 'center', padding: 28, gap: 14 },
  title: { color: '#1e2a1e', fontSize: 20, fontWeight: '600' },
  message: { color: '#4d5d4d', fontSize: 15, lineHeight: 22 },
});

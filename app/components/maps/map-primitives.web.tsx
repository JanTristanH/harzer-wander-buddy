import { fitMapBounds } from '@/lib/fit-map-bounds';
import { Design, Themes, type ColorScheme } from '@/constants/theme';
import { MapSchemeContext, useMapScheme } from '@/hooks/use-map-scheme';
import type { LeafletEventHandlerFnMap, Map as LeafletMap } from 'leaflet';
import L from 'leaflet';
import React, { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Marker as LeafletMarker,
  Polyline as LeafletPolyline,
  MapContainer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';

import { loadWebMaplibre } from '@/lib/load-web-maplibre';
import { SELECTED_MAP_PIN, SELECTED_MARKER_Z_INDEX, createSelectedMapPinHtml } from '@/lib/map-marker-selection';
import { useMapStylePreference } from '@/lib/map-style-preferences';
import { areMapCoordinatesEqual } from '@/lib/map-viewport';
import { CanvasMapMarkers, deferTargetZoom, type CanvasMapMarker } from '@/lib/canvas-map-markers';
import { DARK_WEB_MAP_BACKGROUND, readableDarkStyle, reduceWalkingStyle, vectorStyleUrl, WEB_MAP_STYLES, type WebMapStyleId } from '@/lib/web-map-style';
import { geometry, type PinType, markerHeight } from '@/lib/map-marker-style';
import { createCssMapMarkerHtml, normalizeWebMarkerLabel, WEB_MAP_MARKER_CSS } from '@/lib/web-map-marker';

let lastTooltipClose = 0;

export type LatLng = {
  latitude: number;
  longitude: number;
};

export type Region = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

export type Camera = {
  center?: LatLng;
  heading?: number;
  pitch?: number;
  zoom?: number;
};

type EdgePadding = {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
};

type FitToCoordinatesOptions = {
  edgePadding?: EdgePadding;
  animated?: boolean;
};

type AnimateCameraOptions = {
  duration?: number;
};

export type MapViewRef = {
  animateToRegion: (region: Region, duration?: number) => void;
  fitToCoordinates: (coordinates: LatLng[], options?: FitToCoordinatesOptions) => void;
  getCamera: () => Promise<Required<Pick<Camera, 'heading' | 'pitch' | 'zoom'>> & { center: LatLng }>;
  animateCamera: (camera: Camera, options?: AnimateCameraOptions) => void;
};

type MapViewProps = {
  controlsAtTop?: boolean;
  mapPadding?: {top:number;right:number;bottom:number;left:number};
  attributionPlacement?: 'bottom-right' | 'below-zoom';
  /** Distance from the map bottom; keeps the credits above an open sheet. */
  attributionBottomOffset?: number;
  /** Keeps the center instead of the top left corner when the map changes its size. */
  keepCenterOnResize?: boolean;
  children?: React.ReactNode;
  initialRegion?: Region;
  onMapReady?: () => void;
  onPress?: (event: { nativeEvent: { coordinate: LatLng } }) => void;
  onRegionChange?: (region: Region) => void;
  onRegionChangeComplete?: (region: Region) => void;
  onUserLocationChange?: (event: { nativeEvent: { coordinate: LatLng } }) => void;
  showsUserLocation?: boolean;
  style?: StyleProp<ViewStyle>;
  toolbarEnabled?: boolean;
  showsCompass?: boolean;
  showsMyLocationButton?: boolean;
  /** Embedded maps leave mouse-wheel scrolling to the surrounding page. */
  scrollWheelZoomEnabled?: boolean;
  /** `false` turns the map into a still preview: clicks work, gestures scroll the page. */
  interactive?: boolean;
};

type MarkerProps = {
  noticeBadge?: boolean;
  identifier?: string;
  selected?: boolean;
  pinType?: PinType;
  accessibilityLabel?: string;
  anchor?: { x: number; y: number };
  children?: React.ReactNode;
  coordinate: LatLng;
  image?: unknown;
  onPress?: () => void;
  pinColor?: string;
  tracksViewChanges?: boolean;
  zIndex?: number;
};

type PolylineProps = {
  coordinates: LatLng[];
  strokeColor?: string;
  strokeWidth?: number;
};

const DEFAULT_REGION: Region = {
  latitude: 51.7544,
  longitude: 10.6182,
  latitudeDelta: 0.42,
  longitudeDelta: 0.42,
};

const MAP_CONTAINER_STYLE = { height: '100%', width: '100%' } as const;
// High-DPI phones otherwise rasterize nine physical pixels per CSS pixel.
// Keep DOM markers/text at full device resolution; limit only the GL basemap.
const MAX_BASEMAP_PIXEL_RATIO = 1.5;
const OPEN_FREE_MAP_ATTRIBUTION =
  '<a href="https://openfreemap.org/">OpenFreeMap</a> <a href="https://openmaptiles.org/">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a>';
const RASTER_MAP_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap contributors</a>';
const WEB_MARKER_SIZE = geometry.outputWidth;
const WEB_MARKER_SIZE_COMPACT = 24;
const MIN_ZOOM = 2;
const MAX_ZOOM = 19;
const WEB_MAP_DIAGNOSTIC_INTERVAL_MS = 4000;
const LEAFLET_STYLE_TAG_ID = 'hwb-leaflet-runtime-css';
const LEAFLET_RUNTIME_CSS = `
.hwb-map-marker-selected {
  background: transparent;
  border: 0;
  filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.25));
}

.leaflet-container {
  background: #ddd;
  overflow: hidden;
  outline: 0;
  touch-action: none;
  user-select: none;
}
.leaflet-container * {
  touch-action: none;
}
.leaflet-container.hwb-map-still,
.leaflet-container.hwb-map-still * {
  cursor: pointer;
  touch-action: auto;
}
.leaflet-pane,
.leaflet-tile,
.leaflet-marker-icon,
.leaflet-marker-shadow,
.leaflet-tile-container,
.leaflet-pane > svg,
.leaflet-pane > canvas {
  left: 0;
  position: absolute;
  top: 0;
}
.leaflet-pane { z-index: 400; }
.leaflet-tile-pane { z-index: 200; }
.leaflet-overlay-pane { z-index: 400; }
.leaflet-shadow-pane { z-index: 500; }
.leaflet-marker-pane { z-index: 600; }
.leaflet-tooltip { position: absolute; pointer-events: none; white-space: nowrap; padding: 5px 9px;
  background: white; color: #183d2b; border-radius: 6px; box-shadow: 0 2px 8px #0002; }
.leaflet-tooltip-pane { z-index: 650; }
.leaflet-popup-pane { z-index: 700; }
.leaflet-top,
.leaflet-bottom {
  pointer-events: none;
  position: absolute;
  z-index: 1000;
}
.leaflet-top { top: 0; }
.leaflet-right { right: 0; }
.leaflet-bottom { bottom: 0; }
.leaflet-left { left: 0; }
.leaflet-control {
  clear: both;
  pointer-events: auto;
  position: relative;
  z-index: 800;
}
.leaflet-right .leaflet-control {
  float: right;
  margin-right: 10px;
}
.leaflet-bottom .leaflet-control {
  margin-bottom: 10px;
}
.leaflet-control-attribution {
  background: rgba(255, 255, 255, 0.85);
  border-radius: 6px;
  color: #333;
  font: 12px/1.25 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  padding: 3px 7px;
}
.leaflet-control-attribution a {
  color: #1b63c3;
  text-decoration: none;
}
.leaflet-control-attribution a:hover {
  text-decoration: underline;
}
.hwb-map-attribution {
  align-items: center;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid ${Design.color.border};
  border-radius: 999px;
  box-sizing: border-box;
  display: flex;
  min-height: 48px;
  overflow: hidden;
}
.hwb-map-attribution-toggle {
  align-items: center;
  background: ${Design.color.surface};
  border: 0;
  border-radius: 50%;
  color: ${Design.color.brand};
  cursor: pointer;
  display: inline-flex;
  font: 700 20px/1 Arial, sans-serif;
  height: 42px;
  justify-content: center;
  margin: 3px;
  padding: 0;
  width: 42px;
}
.hwb-map-attribution-toggle:focus-visible {
  outline: 2px solid ${Design.color.brand};
  outline-offset: -3px;
}
@media (prefers-reduced-motion: reduce) {
  .hwb-map-attribution-content { transition: none; }
}
.hwb-map-attribution-content {
  color: #333;
  font: 14px/1.25 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  max-width: 0;
  opacity: 0;
  overflow: hidden;
  transition: max-width 180ms ease, opacity 140ms ease, padding-right 180ms ease;
  white-space: nowrap;
}
.hwb-map-attribution.is-expanded .hwb-map-attribution-content {
  max-width: min(680px, calc(100vw - 80px));
  opacity: 1;
  padding-right: 10px;
}
.hwb-map-attribution-content a {
  color: #1b63c3;
  text-decoration: none;
}
.hwb-map-attribution-content a:hover {
  text-decoration: underline;
}
/* A small preview cannot fit the credits on one line; wrap them inside its frame. */
.hwb-map-still .hwb-map-attribution {
  border-radius: 24px;
  max-width: calc(100vw - 84px);
}
.hwb-map-still .hwb-map-attribution-content { white-space: normal; }
.hwb-leaflet-map.hwb-attribution-below-zoom .leaflet-bottom.leaflet-right {
  display: none;
}
.hwb-leaflet-map.hwb-attribution-below-zoom .leaflet-bottom.leaflet-left .hwb-map-attribution {
  margin-bottom: var(--hwb-attribution-bottom, 100px);
  margin-left: 10px;
}
/* Wrap the credits left of the zoom buttons instead of running behind them. */
.hwb-leaflet-map.hwb-attribution-below-zoom .hwb-map-attribution.is-expanded {
  border-radius: 24px;
}
.hwb-leaflet-map.hwb-attribution-below-zoom .is-expanded .hwb-map-attribution-content {
  max-width: min(680px, calc(100vw - 144px));
  transition: none;
  white-space: normal;
}
.leaflet-map-pane canvas { z-index: 100; }
.leaflet-map-pane svg { z-index: 200; }
.leaflet-zoom-box {
  border: 2px dotted #38f;
  height: 0;
  pointer-events: none;
  width: 0;
}
.leaflet-tile {
  user-select: none;
  visibility: hidden;
}
.leaflet-tile-loaded { visibility: inherit; }
.leaflet-zoom-animated { transform-origin: 0 0; }
svg.leaflet-zoom-animated { will-change: transform; }
.leaflet-zoom-anim .leaflet-zoom-animated {
  transition: transform 0.25s cubic-bezier(0, 0, 0.25, 1);
}
.leaflet-zoom-anim .leaflet-tile,
.leaflet-pan-anim .leaflet-tile {
  transition: none;
}
.leaflet-zoom-anim .leaflet-zoom-hide {
  visibility: hidden;
}
.leaflet-container img {
  max-height: none;
  max-width: none !important;
  width: auto;
}
.hwb-leaflet-div-icon {
  background: transparent;
  border: 0;
  overflow: visible;
}
.hwb-canvas-marker-target { background: transparent; border: 0; }
/* Transparent pin corners must pass clicks through to the map. Keep compact
   dots unchanged. The selected DOM pin stays unclipped, or its outline is cut off. */
.hwb-marker-pin-target {
  clip-path: polygon(50% 0%, 73% 5%, 88% 20%, 90% 44%, 77% 68%, 50% 100%, 23% 68%, 10% 44%, 12% 20%, 27% 5%);
}
.hwb-canvas-marker-target .hwb-css-marker__label {
  clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden;
  padding: 0; position: absolute; white-space: nowrap;
}
${WEB_MAP_MARKER_CSS}
.leaflet-container.hwb-map-dark { background: ${DARK_WEB_MAP_BACKGROUND}; }
/* OpenStreetMap has no dark tiles. Inverting them and turning the hue back keeps forests green and water blue. */
.hwb-map-dark .hwb-raster-tiles { filter: invert(1) hue-rotate(180deg) saturate(0.7) contrast(0.88); }
.hwb-map-dark .hwb-map-attribution { background: rgba(23, 28, 24, 0.92); border-color: ${Themes.dark.app.border}; }
.hwb-map-dark .hwb-map-attribution-toggle { background: ${Themes.dark.app.surface}; color: ${Themes.dark.app.primary}; }
.hwb-map-dark .hwb-map-attribution-content { color: ${Themes.dark.app.textSecondary}; }
.hwb-map-dark .hwb-map-attribution-content a { color: #9cc4ff; }
`;

const CanvasMarkerContext = createContext<CanvasMapMarkers | null>(null);

function CanvasMarkerProvider({ children }: { children: React.ReactNode }) {
  const map = useMap();
  const renderer = useMemo(() => new CanvasMapMarkers(map), [map]);
  const [active, setActive] = useState<boolean | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    // Explicit diagnostic baseline for same-build touch/paint comparisons.
    setActive(query.get('markerRenderer') !== 'dom' && renderer.attach());
    if (process.env.EXPO_PUBLIC_DATA_MODE === 'static' && query.has('mapPerf')) {
      (window as Window & { __HWB_MAP_PERF__?: LeafletMap }).__HWB_MAP_PERF__ = map;
    }
    return () => {
      renderer.detach();
      delete (window as Window & { __HWB_MAP_PERF__?: LeafletMap }).__HWB_MAP_PERF__;
    };
  }, [map, renderer]);
  // Mount pins with their final icons, avoiding a full DOM-marker pass first.
  return <CanvasMarkerContext.Provider value={active ? renderer : null}>
    {active !== null ? children : null}
  </CanvasMarkerContext.Provider>;
}

function CanvasMarkerRegistration({ renderer, record }: { renderer: CanvasMapMarkers; record: CanvasMapMarker }) {
  const key = useRef(Symbol('map-marker')).current;
  const { latitude, longitude, color, label, size, anchorX, anchorY, zIndex, selected, outlineColor, pinType } = record;
  useEffect(() => {
    renderer.set(key, { latitude, longitude, color, label, size, anchorX, anchorY, zIndex, selected, outlineColor, pinType });
    return () => renderer.delete(key);
  }, [renderer, key, latitude, longitude, color, label, size, anchorX, anchorY, zIndex, selected, outlineColor, pinType]);
  return null;
}

const iconCache = new Map<string, L.Icon | L.DivIcon>();
const webMapPerfDebugState = {
  iconCacheHits: 0,
  iconCacheMisses: 0,
  markerRenders: 0,
  markerMounts: 0,
  markerUnmounts: 0,
  mapMoveEvents: 0,
  mapMoveEndEvents: 0,
  maxMoveDurationMs: 0,
};

function isLocalhostMapPerfEnabled() {
  if (typeof window === 'undefined') {
    return false;
  }

  const hostName = window.location.hostname;
  return hostName === 'localhost' || hostName === '127.0.0.1';
}

function ensureLeafletRuntimeCss() {
  if (typeof document === 'undefined') {
    return;
  }

  if (document.getElementById(LEAFLET_STYLE_TAG_ID)) {
    return;
  }

  const styleTag = document.createElement('style');
  styleTag.id = LEAFLET_STYLE_TAG_ID;
  styleTag.textContent = LEAFLET_RUNTIME_CSS;
  document.head.appendChild(styleTag);
}

function clampZoom(value: number) {
  if (!Number.isFinite(value)) {
    return 12;
  }

  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}

function zoomFromLongitudeDelta(longitudeDelta: number, viewportWidth = 256) {
  const normalized = Math.max(0.000001, longitudeDelta);
  const normalizedViewportWidth = Number.isFinite(viewportWidth)
    ? Math.max(1, viewportWidth)
    : 256;

  return clampZoom(Math.log2((360 * normalizedViewportWidth) / (256 * normalized)));
}

function regionFromMap(map: LeafletMap): Region {
  const center = map.getCenter();
  const bounds = map.getBounds();

  return {
    latitude: center.lat,
    longitude: center.lng,
    latitudeDelta: Math.max(0.000001, bounds.getNorth() - bounds.getSouth()),
    longitudeDelta: Math.max(0.000001, bounds.getEast() - bounds.getWest()),
  };
}

function coordinateToTuple(coordinate: LatLng): [number, number] {
  return [coordinate.latitude, coordinate.longitude];
}

function moveMapEfficiently(
  map: LeafletMap,
  center: L.LatLngExpression,
  zoom: number,
  durationMs: number
) {
  if (Math.abs(map.getZoom() - zoom) > 0.000001) {
    map.setView(center, zoom, { animate: durationMs > 0 });
    return;
  }

  map.panTo(center, {
    animate: durationMs > 0,
    duration: Math.max(0, durationMs) / 1000,
  });
}

function extractMarkerLabel(children: React.ReactNode): string | null {
  if (children == null || typeof children === 'boolean') {
    return null;
  }

  if (typeof children === 'string' || typeof children === 'number') {
    const text = String(children).trim();
    return text || null;
  }

  if (Array.isArray(children)) {
    for (const child of children) {
      const nestedText = extractMarkerLabel(child);
      if (nestedText) {
        return nestedText;
      }
    }
    return null;
  }

  if (React.isValidElement(children)) {
    return extractMarkerLabel((children.props as { children?: React.ReactNode }).children);
  }

  return null;
}

type ResolvedImageSource = {
  uri: string;
  width?: number;
  height?: number;
};

function resolveImageSource(source: unknown): ResolvedImageSource | null {
  if (!source) {
    return null;
  }

  if (typeof source === 'string') {
    return { uri: source };
  }

  if (typeof source === 'number') {
    const resolved = Image.resolveAssetSource(source);
    if (!resolved?.uri) {
      return null;
    }

    return {
      height: typeof resolved.height === 'number' ? resolved.height : undefined,
      uri: resolved.uri,
      width: typeof resolved.width === 'number' ? resolved.width : undefined,
    };
  }

  if (typeof source === 'object' && source !== null && 'uri' in source) {
    const candidate = source as { uri?: unknown; width?: unknown; height?: unknown };
    if (typeof candidate.uri !== 'string') {
      return null;
    }

    return {
      height: typeof candidate.height === 'number' ? candidate.height : undefined,
      uri: candidate.uri,
      width: typeof candidate.width === 'number' ? candidate.width : undefined,
    };
  }

  return null;
}

function createIcon(options: {
  anchor?: { x: number; y: number };
  color: string;
  noticeBadge?: boolean;
  imageUri?: string | null;
  imageSize?: { height?: number; width?: number } | null;
  label?: string | null;
  size: number;
  canvas?: boolean;
  selected?: boolean;
  pinType?: PinType;
}) {
  const { pinType, anchor, color, imageSize, imageUri, label, size, canvas, selected = false, noticeBadge = false } = options;
  const width = size;
  const inferredImageRatio =
    imageSize?.width && imageSize?.height && imageSize.width > 0 && imageSize.height > 0
      ? imageSize.height / imageSize.width
      : null;
  const height = inferredImageRatio
    ? Math.round(width * inferredImageRatio)
    : size <= 18
      ? size
      : selected && !pinType ? SELECTED_MAP_PIN.height : markerHeight(size);
  const iconAnchor: [number, number] = [
    Math.round((anchor?.x ?? 0.5) * width),
    Math.round((anchor?.y ?? 1) * height),
  ];

  const normalizedLabel = normalizeWebMarkerLabel(label ?? null);
  const cacheKey = `${pinType}:${noticeBadge}:${selected}:${canvas ? 'canvas' : imageUri ?? 'css'}:${color}:${size}:${iconAnchor[0]}:${iconAnchor[1]}:${normalizedLabel ?? ''}:${
    imageSize?.width ?? ''
  }x${imageSize?.height ?? ''}`;
  const existing = iconCache.get(cacheKey);
  if (existing) {
    if (isLocalhostMapPerfEnabled()) {
      webMapPerfDebugState.iconCacheHits += 1;
    }
    return existing;
  }

  const badge = '<span style="position:absolute;right:-2px;top:-3px;width:16px;height:16px;text-align:center;border-radius:9px;background:#ffe19a;color:#713b09;font-size:11px;line-height:16px">⚡</span>';
  const escapeAttribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const icon = noticeBadge && (!selected || pinType)
    ? L.divIcon({ className: 'hwb-leaflet-div-icon', iconAnchor, iconSize: [width, height],
        html: `<span style="position:relative;display:block;width:${width}px;height:${height}px">${imageUri ? `<img alt="" src="${escapeAttribute(imageUri)}" style="width:100%;height:100%" />` : createCssMapMarkerHtml({ color, label: normalizedLabel, size, pinType, selected })}${badge}</span>` })
    : imageUri && !selected
    ? L.icon({
        className: 'hwb-marker-pin-target',
        iconAnchor,
        iconSize: [width, height],
        iconUrl: imageUri,
      })
    : L.divIcon({
        className: `${canvas ? 'hwb-canvas-marker-target' : 'hwb-leaflet-div-icon'}${size > WEB_MARKER_SIZE_COMPACT && (canvas || !selected) ? ' hwb-marker-pin-target' : ''}${selected && !canvas ? ' hwb-map-marker-selected' : ''}`,
        html: canvas
          ? `<span aria-hidden="true" class="hwb-css-marker__label">${(normalizedLabel ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')}</span>`
          : selected && !pinType ? createSelectedMapPinHtml() : createCssMapMarkerHtml({ color, label: normalizedLabel, size, pinType, selected }),
        iconAnchor,
        iconSize: [width, height],
      });

  iconCache.set(cacheKey, icon);
  if (isLocalhostMapPerfEnabled()) {
    webMapPerfDebugState.iconCacheMisses += 1;
  }
  return icon;
}

function MapEventBridge(props: {
  onPress?: MapViewProps['onPress'];
  onRegionChange?: MapViewProps['onRegionChange'];
  onRegionChangeComplete?: MapViewProps['onRegionChangeComplete'];
}) {
  const { onPress, onRegionChange, onRegionChangeComplete } = props;
  const moveStartAtRef = useRef<number | null>(null);
  const perfDebugEnabled = isLocalhostMapPerfEnabled();


  useMapEvents({
    click(event) {
      onPress?.({
        nativeEvent: {
          coordinate: { latitude: event.latlng.lat, longitude: event.latlng.lng },
        },
      });
    },
    move(event) {
      if (perfDebugEnabled) {
        webMapPerfDebugState.mapMoveEvents += 1;
        if (moveStartAtRef.current === null) {
          moveStartAtRef.current = performance.now();
        }
      }

      if (!onRegionChange) {
        return;
      }

      onRegionChange(regionFromMap(event.target));
    },
    moveend(event) {
      if (perfDebugEnabled) {
        webMapPerfDebugState.mapMoveEndEvents += 1;
        if (moveStartAtRef.current !== null) {
          const durationMs = performance.now() - moveStartAtRef.current;
          webMapPerfDebugState.maxMoveDurationMs = Math.max(
            webMapPerfDebugState.maxMoveDurationMs,
            durationMs
          );
          moveStartAtRef.current = null;
        }
      }

      if (!onRegionChangeComplete) {
        return;
      }

      onRegionChangeComplete(regionFromMap(event.target));
    },
  });

  return null;
}

function MapInstanceBridge(props: { onMapReady?: (map: LeafletMap) => void }) {
  const { onMapReady } = props;
  const map = useMap();
  const hasReportedReadyRef = useRef(false);
  const onMapReadyRef = useRef(onMapReady);

  useEffect(() => {
    onMapReadyRef.current = onMapReady;
  }, [onMapReady]);

  useEffect(() => {
    if (hasReportedReadyRef.current) {
      return;
    }

    hasReportedReadyRef.current = true;
    onMapReadyRef.current?.(map);
  }, [map]);

  return null;
}

function OpenFreeMapLayer({ styleId, scheme = 'light', onVectorLoadError }: {
  styleId: WebMapStyleId;
  scheme?: ColorScheme;
  onVectorLoadError: (style: WebMapStyleId) => void;
}) {
  const map = useMap();
  const layerRef = useRef<L.MaplibreGL | null>(null);
  const appliedStyleRef = useRef('');
  const requestedStyleRef = useRef({ styleId, scheme });
  const isRaster = styleId === 'raster';

  const applyVectorStyle = React.useCallback((layer: L.MaplibreGL, requested: { styleId: WebMapStyleId; scheme: ColorScheme }) => {
    if (requested.styleId === 'raster') return;
    const url = vectorStyleUrl(requested.styleId, requested.scheme);
    const isWalking = requested.styleId === 'walking';
    const applied = `${url}${isWalking ? '#walking' : ''}`;
    if (appliedStyleRef.current === applied) return;
    layer.getMaplibreMap().setStyle(url, {
      transformStyle: (_previous, next) => {
        const style = requested.scheme === 'dark' ? readableDarkStyle(next) : next;
        return isWalking ? reduceWalkingStyle(style) : style;
      },
    });
    appliedStyleRef.current = applied;
  }, []);

  useEffect(() => {
    requestedStyleRef.current = { styleId, scheme };
    if (layerRef.current) applyVectorStyle(layerRef.current, requestedStyleRef.current);
  }, [applyVectorStyle, scheme, styleId]);

  useEffect(() => {
    if (isRaster) {
      // Browser-composited images avoid vector decoding, label placement and GL
      // rendering during gestures. Keep ordinary 256px tiles on high-DPI phones.
      const layer = L.tileLayer(WEB_MAP_STYLES.raster.url, {
        attribution: RASTER_MAP_ATTRIBUTION,
        className: 'hwb-raster-tiles',
        detectRetina: false,
        maxNativeZoom: MAX_ZOOM,
        maxZoom: MAX_ZOOM,
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: 1,
      }).addTo(map);
      return () => { layer.remove(); };
    }
    let active = true;
    void loadWebMaplibre().then(() => {
      if (!active) return;
      const requested = requestedStyleRef.current;
      const initialUrl = vectorStyleUrl(requested.styleId === 'raster' ? 'standard' : requested.styleId, requested.scheme);
      const layer = L.maplibreGL({
        attributionControl: { customAttribution: OPEN_FREE_MAP_ATTRIBUTION },
        pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_BASEMAP_PIXEL_RATIO),
        // Leaflet already animates the map. Avoid extra GL label fade frames.
        fadeDuration: 0,
        style: initialUrl,
      }).addTo(map);
      layerRef.current = layer;
      // The dark style always needs its readable paths and labels.
      appliedStyleRef.current = requested.scheme === 'dark' ? '' : initialUrl;
      applyVectorStyle(layer, requested);
    }).catch((error: unknown) => {
      if (!active) return;
      console.warn('Vektorkarte konnte nicht geladen werden.', error);
      onVectorLoadError(requestedStyleRef.current.styleId);
    });

    return () => {
      active = false;
      layerRef.current?.remove();
      layerRef.current = null;
    };
  }, [applyVectorStyle, map, isRaster, onVectorLoadError]);

  return null;
}

function OpenFreeMapAttribution({ attributionPlacement, styleId, controlsAtTop }: Pick<MapViewProps, 'attributionPlacement' | 'controlsAtTop'> & { styleId: WebMapStyleId }) {
  const map = useMap();

  useEffect(() => {
    const control = new L.Control({
      position: controlsAtTop ? 'topleft' : attributionPlacement === 'below-zoom' ? 'bottomleft' : 'bottomright',
    });

    control.onAdd = () => {
      const container = L.DomUtil.create('div', 'leaflet-control hwb-map-attribution');
      const toggle = L.DomUtil.create('button', 'hwb-map-attribution-toggle', container);
      const content = L.DomUtil.create('span', 'hwb-map-attribution-content', container);

      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Kartendaten und Lizenz anzeigen');
      toggle.textContent = 'i';
      content.innerHTML = styleId === 'raster' ? RASTER_MAP_ATTRIBUTION : OPEN_FREE_MAP_ATTRIBUTION;
      if (styleId === 'raster') {
        // The raster tile provider requires visible attribution, not a hidden
        // credit behind the information toggle.
        container.classList.add('is-expanded');
        container.style.cssText = 'min-height:0;border-radius:6px;padding:3px 5px;';
        toggle.style.display = 'none';
        content.style.cssText = 'max-width:none;opacity:1;padding:0;font-size:11px;';
      }

      // Keep credits below the route legend when a sheet covers the map bottom.
      if (controlsAtTop) container.style.marginTop = '80px';

      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.on(toggle, 'click', () => {
        const expanded = container.classList.toggle('is-expanded');
        toggle.setAttribute('aria-expanded', String(expanded));
        content.hidden = !expanded;
        toggle.setAttribute('aria-label', expanded ? 'Kartendaten und Lizenz ausblenden' : 'Kartendaten und Lizenz anzeigen');
      });

      return container;
    };

    control.addTo(map);
    return () => {
      control.remove();
    };
  }, [attributionPlacement, map, styleId, controlsAtTop]);

  return null;
}

const MapView = forwardRef<MapViewRef, MapViewProps>(function MapView(props, ref) {
  const {
    attributionPlacement = 'bottom-right',
    attributionBottomOffset,
    keepCenterOnResize = false,
    controlsAtTop = false,
    children,
    initialRegion,
    onMapReady,
    onPress,
    onRegionChange,
    onRegionChangeComplete,
    onUserLocationChange,
    showsUserLocation,
    interactive = true,
    scrollWheelZoomEnabled: scrollWheelZoomRequested = true,
    style,
  } = props;
  const scrollWheelZoomEnabled = interactive && scrollWheelZoomRequested;
  const [map, setMap] = useState<LeafletMap | null>(null);
  const preferredMapStyle = useMapStylePreference();
  const [failedMapStyle, setFailedMapStyle] = useState<WebMapStyleId | null>(null);
  const mapStyle = failedMapStyle === preferredMapStyle ? 'raster' : preferredMapStyle;
  const scheme = useMapScheme();
  const [isClient, setIsClient] = useState(false);
  const [userLocation, setUserLocation] = useState<LatLng | null>(null);
  const lastUserLocationRef = useRef<LatLng | null>(null);
  const onUserLocationChangeRef = useRef(onUserLocationChange);
  const perfDebugEnabled = isLocalhostMapPerfEnabled();

  useEffect(() => {
    if (!map) return;
    if (scrollWheelZoomEnabled) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
  }, [map, scrollWheelZoomEnabled]);

  // Leaflet reads its class name only once, when the map is created.
  useEffect(() => {
    map?.getContainer().classList.toggle('hwb-map-dark', scheme === 'dark');
  }, [map, scheme]);

  useEffect(() => {
    if (!map) return;
    const { style: containerStyle } = map.getContainer();
    if (attributionBottomOffset == null) containerStyle.removeProperty('--hwb-attribution-bottom');
    else containerStyle.setProperty('--hwb-attribution-bottom', `${attributionBottomOffset}px`);
  }, [map, attributionBottomOffset]);

  const effectiveRegion = initialRegion ?? DEFAULT_REGION;
  const centerTuple = useMemo(
    () => coordinateToTuple({ latitude: effectiveRegion.latitude, longitude: effectiveRegion.longitude }),
    [effectiveRegion.latitude, effectiveRegion.longitude]
  );
  const initialZoom = useMemo(
    () => zoomFromLongitudeDelta(effectiveRegion.longitudeDelta),
    [effectiveRegion.longitudeDelta]
  );

  useEffect(() => {
    ensureLeafletRuntimeCss();
    setIsClient(true);
  }, []);

  useEffect(() => {
    onUserLocationChangeRef.current = onUserLocationChange;
  }, [onUserLocationChange]);

  useEffect(() => {
    if (!map) {
      return;
    }

    let frameId: number;
    const resizeAndInvalidate = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => map.invalidateSize({ pan: keepCenterOnResize }));
    };
    // Fullscreen cards resize without a window resize; retain the same map.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resizeAndInvalidate);
    observer?.observe(map.getContainer());
    resizeAndInvalidate();
    window.addEventListener('resize', resizeAndInvalidate);

    return () => {
      cancelAnimationFrame(frameId);
      observer?.disconnect();
      window.removeEventListener('resize', resizeAndInvalidate);
    };
  }, [map, keepCenterOnResize]);

  useEffect(() => {
    if (!perfDebugEnabled || typeof window === 'undefined') {
      return;
    }

    const intervalId = window.setInterval(() => {
      console.debug(
        `[map perf][leaflet] iconCache(size=${iconCache.size},hits=${webMapPerfDebugState.iconCacheHits},misses=${webMapPerfDebugState.iconCacheMisses}) markers(renders=${webMapPerfDebugState.markerRenders},mounts=${webMapPerfDebugState.markerMounts},unmounts=${webMapPerfDebugState.markerUnmounts}) moves(count=${webMapPerfDebugState.mapMoveEvents},end=${webMapPerfDebugState.mapMoveEndEvents},maxMs=${webMapPerfDebugState.maxMoveDurationMs.toFixed(1)})`
      );

      webMapPerfDebugState.iconCacheHits = 0;
      webMapPerfDebugState.iconCacheMisses = 0;
      webMapPerfDebugState.markerRenders = 0;
      webMapPerfDebugState.markerMounts = 0;
      webMapPerfDebugState.markerUnmounts = 0;
      webMapPerfDebugState.mapMoveEvents = 0;
      webMapPerfDebugState.mapMoveEndEvents = 0;
      webMapPerfDebugState.maxMoveDurationMs = 0;
    }, WEB_MAP_DIAGNOSTIC_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [perfDebugEnabled]);

  useImperativeHandle(
    ref,
    () => ({
      animateToRegion(region, duration = 250) {
        if (!map) {
          return;
        }

        moveMapEfficiently(
          map,
          coordinateToTuple(region),
          zoomFromLongitudeDelta(region.longitudeDelta, map.getSize().x),
          duration
        );
      },
      fitToCoordinates(coordinates, options) {
        if (!map || coordinates.length === 0) {
          return;
        }

        const bounds = L.latLngBounds(coordinates.map((coordinate) => coordinateToTuple(coordinate)));
        const edgePadding = options?.edgePadding ?? {};

        fitMapBounds(map, bounds, {
          animate: options?.animated ?? true,
          paddingBottomRight: [edgePadding.right ?? 0, edgePadding.bottom ?? 0],
          paddingTopLeft: [edgePadding.left ?? 0, edgePadding.top ?? 0],
        });
      },
      async getCamera() {
        if (!map) {
          return {
            center: {
              latitude: effectiveRegion.latitude,
              longitude: effectiveRegion.longitude,
            },
            heading: 0,
            pitch: 0,
            zoom: initialZoom,
          };
        }

        const center = map.getCenter();
        return {
          center: {
            latitude: center.lat,
            longitude: center.lng,
          },
          heading: 0,
          pitch: 0,
          zoom: map.getZoom(),
        };
      },
      animateCamera(camera, options) {
        if (!map) {
          return;
        }

        const center = camera.center ? coordinateToTuple(camera.center) : map.getCenter();
        const zoom = typeof camera.zoom === 'number' ? clampZoom(camera.zoom) : map.getZoom();

        moveMapEfficiently(map, center, zoom, options?.duration ?? 250);
      },
    }),
    [effectiveRegion.latitude, effectiveRegion.longitude, initialZoom, map]
  );

  useEffect(() => {
    if (!showsUserLocation) {
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const coordinate = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };

        if (
          !Number.isFinite(coordinate.latitude) ||
          !Number.isFinite(coordinate.longitude) ||
          areMapCoordinatesEqual(lastUserLocationRef.current, coordinate)
        ) {
          return;
        }

        lastUserLocationRef.current = coordinate;
        setUserLocation(coordinate);
        onUserLocationChangeRef.current?.({ nativeEvent: { coordinate } });
      },
      () => {
        // Web geolocation can be denied by browser policy/user settings.
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 10000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
      lastUserLocationRef.current = null;
    };
  }, [showsUserLocation]);

  if (!isClient) {
    return <View style={style} />;
  }

  return (
    <View style={style}>
      <MapContainer
        className={`hwb-leaflet-map ${
          attributionPlacement === 'below-zoom' ? 'hwb-attribution-below-zoom' : 'hwb-attribution-bottom-right'
        }${interactive ? '' : ' hwb-map-still'}${scheme === 'dark' ? ' hwb-map-dark' : ''}`}
        center={centerTuple}
        attributionControl={false}
        fadeAnimation={false}
        markerZoomAnimation
        maxZoom={MAX_ZOOM}
        minZoom={MIN_ZOOM}
        style={MAP_CONTAINER_STYLE}
        wheelDebounceTime={120}
        wheelPxPerZoomLevel={100}
        zoom={initialZoom}
        zoomAnimation
        zoomSnap={1}
        scrollWheelZoom={scrollWheelZoomEnabled}
        boxZoom={interactive}
        doubleClickZoom={interactive}
        dragging={interactive}
        keyboard={interactive}
        touchZoom={interactive}
        zoomControl={false}>
        <MapInstanceBridge
          onMapReady={(nextMap) => {
            setMap(nextMap);
            // Report the measured viewport on mount as well as after gestures.
            // Overlays need its actual scale when a fullscreen map replaces a card.
            onRegionChangeComplete?.(regionFromMap(nextMap));
            onMapReady?.();
          }}
        />
        <OpenFreeMapLayer styleId={mapStyle} scheme={scheme} onVectorLoadError={setFailedMapStyle} />
        <OpenFreeMapAttribution attributionPlacement={attributionPlacement} styleId={mapStyle} controlsAtTop={controlsAtTop} />
        <MapEventBridge
          onPress={onPress}
          onRegionChange={onRegionChange}
          onRegionChangeComplete={onRegionChangeComplete}
        />

        {showsUserLocation && userLocation ? (
          <LeafletMarker
            icon={createIcon({
              color: '#2f7dd7',
              size: 14,
            })}
            position={coordinateToTuple(userLocation)}
            zIndexOffset={80}
          />
        ) : null}
        <MapSchemeContext.Provider value={scheme}>
          <CanvasMarkerProvider>{children}</CanvasMarkerProvider>
        </MapSchemeContext.Provider>
      </MapContainer>
    </View>
  );
});

type InternalMarkerProps = MarkerProps & {
  children?: React.ReactNode;
};

function Marker(props: InternalMarkerProps) {
  const canvasRenderer = useContext(CanvasMarkerContext);
  const scheme = useContext(MapSchemeContext);
  const {
    accessibilityLabel,
    pinType,
    noticeBadge,
    anchor,
    children,
    coordinate,
    image,
    onPress,
    pinColor,
    zIndex,
    selected = false,
  } = props;
  const perfDebugEnabled = isLocalhostMapPerfEnabled();
  const map = useMap();
  const markerRef = useRef<L.Marker | null>(null);
  useEffect(() => {
    const marker = markerRef.current;
    if (!marker || !accessibilityLabel) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tip: L.Tooltip | undefined;
    function hide() {
      clearTimeout(timer);
      if (tip) {
        tip.remove();
        tip = undefined;
        lastTooltipClose = Date.now();
      }
    }
    const show = () => {
      if (!window.matchMedia('(hover: hover)').matches) return;
      hide();
      timer = setTimeout(() => {
        const label = document.createElement('span');
        label.textContent = accessibilityLabel;
        tip = L.tooltip({ direction: 'top', offset: [0, -24] })
          .setContent(label).setLatLng(marker.getLatLng()).addTo(map);
      }, Date.now() - lastTooltipClose < 400 ? 0 : 450);
    };
    marker.on('mouseover', show).on('mouseout click remove', hide);
    return () => {
      hide();
      marker.off('mouseover', show).off('mouseout click remove', hide);
    };
  }, [accessibilityLabel, map]);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const isPressable = Boolean(onPress);
  const markerLatitude = coordinate.latitude;
  const markerLongitude = coordinate.longitude;
  const markerEventHandlers = useMemo<LeafletEventHandlerFnMap | undefined>(
    () =>
      isPressable
        ? {
            click(event) {
              event.originalEvent?.stopPropagation?.();
              onPressRef.current?.();
            },
            keydown(event) {
              const key = event.originalEvent.key;
              if (key !== 'Enter' && key !== ' ') return;
              event.originalEvent.preventDefault();
              event.originalEvent.stopPropagation();
              if (!event.originalEvent.repeat) onPressRef.current?.();
            },
          }
        : undefined,
    [isPressable]
  );
  const position = useMemo<[number, number]>(
    () => [markerLatitude, markerLongitude],
    [markerLatitude, markerLongitude]
  );

  useEffect(() => {
    if (!perfDebugEnabled) {
      return undefined;
    }

    webMapPerfDebugState.markerMounts += 1;
    return () => {
      webMapPerfDebugState.markerUnmounts += 1;
    };
  }, [perfDebugEnabled]);

  useEffect(() => {
    const markerElement = markerRef.current?.getElement();
    if (!markerElement) {
      return;
    }

    if (accessibilityLabel) {
      markerElement.setAttribute('aria-label', accessibilityLabel);
    } else {
      markerElement.removeAttribute('aria-label');
    }

    if (isPressable) {
      markerElement.setAttribute('role', 'button');
      markerElement.setAttribute('aria-pressed', String(selected));
    } else {
      markerElement.removeAttribute('role');
      markerElement.removeAttribute('aria-pressed');
    }
  }, [accessibilityLabel, isPressable, selected]);

  const imageSource = resolveImageSource(image);
  const imageUri = imageSource?.uri ?? null;
  // A selected image marker is drawn as a pin, so its number is needed as well.
  const markerLabel = imageUri && !selected ? null : extractMarkerLabel(children);
  const shouldUseCompactMarker = Boolean(children) && !imageUri && !markerLabel;
  const derivedColor =
    pinColor ?? (typeof zIndex === 'number' && zIndex <= 14 ? '#2f7dd7' : '#2e6b4b');
  const isDecorativeOverlayMarker = Boolean(children) && !imageUri && !pinColor && !onPress;
  const useCanvas = Boolean(canvasRenderer) && !imageUri && !noticeBadge && !isDecorativeOverlayMarker;
  useEffect(() => {
    if (useCanvas && markerRef.current) return deferTargetZoom(map, markerRef.current);
  }, [map, useCanvas]);
  if (isDecorativeOverlayMarker) {
    return null;
  }

  const size = selected
    ? (pinType ? geometry.selectedWidth : SELECTED_MAP_PIN.width)
    : (shouldUseCompactMarker ? WEB_MARKER_SIZE_COMPACT : WEB_MARKER_SIZE);
  const icon = createIcon({
    pinType,
    noticeBadge,
    anchor,
    color: derivedColor,
    imageSize: imageSource,
    imageUri,
    label: markerLabel,
    size,
    canvas: useCanvas,
    selected,
  });

  if (perfDebugEnabled) {
    webMapPerfDebugState.markerRenders += 1;
  }

  return (
    <>
    {useCanvas && canvasRenderer ? <CanvasMarkerRegistration renderer={canvasRenderer} record={{
      latitude: markerLatitude, longitude: markerLongitude, color: derivedColor, pinType,
      label: normalizeWebMarkerLabel(markerLabel), size, anchorX: anchor?.x ?? 0.5,
      anchorY: anchor?.y ?? 1, zIndex: selected ? SELECTED_MARKER_Z_INDEX : zIndex ?? 0, selected,
      outlineColor: geometry.outlineColors[scheme],
    }} /> : null}
    <LeafletMarker
      alt={accessibilityLabel}
      eventHandlers={markerEventHandlers}
      icon={icon}
      position={position}
      ref={markerRef}
      zIndexOffset={selected ? SELECTED_MARKER_Z_INDEX : zIndex ?? 0}
    />
    </>
  );
}

function Polyline(props: PolylineProps) {
  const { coordinates, strokeColor = '#2e6b4b', strokeWidth = 3 } = props;
  if (coordinates.length === 0) {
    return null;
  }

  return (
    <LeafletPolyline
      pathOptions={{ color: strokeColor, weight: strokeWidth }}
      positions={coordinates.map((coordinate) => coordinateToTuple(coordinate))}
    />
  );
}

export default MapView;
export { Marker, Polyline };

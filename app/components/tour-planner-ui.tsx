import { MotionButton } from '@/components/ui/motion';
import Feather from '@expo/vector-icons/Feather';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import MapView, {
  Marker,
  Polyline,
  type MapViewRef,
} from '@/components/maps/map-primitives';
import { fullMapLatitudeDelta, useRouteDirectionArrows } from '@/components/maps/route-direction-arrows';
import { AppendOnlyMapChildren } from '@/lib/append-only-markers';
import { buildTourRouteSegments, derivePoiSequence, TOUR_ROUTE_COLORS, TOUR_ROUTE_STYLES } from '@/lib/tour-route';
import { OnImage } from '@/constants/theme';
import { useMapScheme } from '@/hooks/use-map-scheme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { HikingRouteResult, PointOfInterest, Stampbox } from '@/lib/api';
import { useImageRetry } from '@/lib/image-retry';
import { geometry } from '@/lib/map-marker-style';
import { getPreGeneratedMapMarkerFallbackImageSource, getPreGeneratedMapMarkerImageSource } from '@/lib/map-marker-images';
import { CONNECTOR_FLEX, CONNECTOR_OVERLAP, STEP_LABEL_SIZE, STEPPER_PADDING, stepLabelsFit } from '@/lib/planner-stepper';
import { isSpecialStamp } from '@/lib/stamp-catalog';
import { isStartPin, START_PIN_COLOR } from '@/lib/start-pin';
import { parseActiveNotices } from '@/lib/stamp-notices';
import {
  formatRouteOrder,
  routeStopEntries,
  routeStops,
} from '@/lib/tour-automation';

const ORDER_BADGE_TRACKS_VIEW_CHANGES_MS = 250;

export function usePlannerColors() {
  const colors = useTheme();
  return {
    background: colors.fill('#f5f3ee'), surface: colors.fill('#ffffff'), text: colors.buddy.titleText,
    secondary: colors.buddy.hint, accent: colors.buddy.link, button: colors.buddy.primary,
    soft: colors.buddy.selected, border: colors.line('#c7d2c3'), inputBorder: colors.buddy.inputBorderStrong, track: colors.buddy.track, onButton: colors.ink('#ffffff'),
  };
}

export function PlannerButton({
  title,
  accessibilityHint,
  onPress,
  disabled,
  secondary,
  testID,
  sparkle,
  loading,
}: {
  title: string;
  accessibilityHint?: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  testID?: string;
  sparkle?: boolean;
  loading?: boolean;
}) {
  const ui = usePlannerStyles();
  const planner = usePlannerColors();
  return (
    <MotionButton
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      aria-disabled={Boolean(disabled)}
      accessibilityState={{ disabled: Boolean(disabled), busy: Boolean(loading) }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={[
        ui.button,
        { backgroundColor: secondary ? planner.soft : planner.button },
        disabled && { opacity: 0.5 },
      ]}>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10}}>
        {loading ? <ActivityIndicator color={secondary?planner.accent:planner.onButton} size="small"/> : sparkle ? <MaterialIcons name="auto-awesome" size={21} color={secondary?planner.accent:planner.onButton}/> : null}
        <Text style={[ui.buttonText,{color:secondary?planner.accent:planner.onButton}]}>{title}</Text>
      </View>
    </MotionButton>
  );
}

export function PlannerStepper({
  step,
  labels,
  onStepPress,
}: {
  step: number;
  labels: readonly string[];
  onStepPress?: (step: number) => void;
}) {
  const ui = usePlannerStyles();
  const planner = usePlannerColors();
  const { width, fontScale } = useWindowDimensions();
  // Labels that would break inside a word give way to one line naming the current step.
  const compact = !stepLabelsFit(labels, width, fontScale);
  const steps = (
    <View style={[ui.stepper, compact && ui.compactStepper]} accessibilityLabel={`Schritt ${step} von ${labels.length}`}>
      {labels.map((label, index) => {
        const number = index + 1,
          complete = number < step,
          active = number === step;
        return (
          <React.Fragment key={label}>
            {index > 0 ? (
              <View
                style={[
                  ui.connector,
                  compact && ui.compactConnector,
                  {
                    backgroundColor:
                      number <= step ? planner.accent : planner.border,
                  },
                ]}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${label}, ${complete ? 'abgeschlossen' : active ? 'aktueller Schritt' : 'noch offen'}`}
              aria-selected={active}
              accessibilityState={{
                selected: active,
                disabled: !complete || !onStepPress,
              }}
              disabled={!complete || !onStepPress}
              onPress={() => onStepPress?.(number)}
              style={[ui.step, compact && ui.compactStep]}>
              <View
                style={[
                  ui.stepDot,
                  {
                    borderColor:
                      active || complete ? planner.accent : planner.border,
                    backgroundColor: complete ? planner.accent : 'transparent',
                  },
                ]}>
                {complete ? (
                  <Feather name="check" size={15} color={planner.background} />
                ) : active ? (
                  <View
                    style={[ui.dotCenter, { backgroundColor: planner.accent }]}
                  />
                ) : null}
              </View>
              {compact ? null : <Text
                style={[
                  ui.stepLabel,
                  {
                    color: active || complete ? planner.text : planner.secondary,
                    fontWeight: active ? '700' : '400',
                  },
                ]}>
                {label}
              </Text>}
            </Pressable>
          </React.Fragment>
        );
      })}
    </View>
  );
  if (!compact) return steps;
  return (
    <View>
      {steps}
      <Text style={[ui.compactStepLabel, { color: planner.text }]}>
        {`${step} von ${labels.length} · ${labels[step - 1]}`}
      </Text>
    </View>
  );
}

export function TourThumbnail({
  svg,
  image,
  size = 100,
}: {
  svg?: string;
  /** URL of the server-rendered map preview; preferred over the plain route SVG. */
  image?: string;
  size?: number;
}) {
  const colors = useTheme();
  // Offline, overloaded or not renderable: fall back to the route SVG. A changed route has a
  // new URL and loads at once; the same URL is tried again much later.
  const { failed, onError, onLoad } = useImageRetry(image);
  if (image && !failed) {
    return (
      <View
        style={{
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <View style={{ width: size, aspectRatio: 4 / 3, borderRadius: 14, overflow: 'hidden' }}>
          <Image
            source={{ uri: image }}
            cachePolicy="disk"
            recyclingKey={image}
            onError={onError}
            onLoad={onLoad}
            contentFit="cover"
            accessibilityLabel="Kartenvorschau des tatsächlichen Routenverlaufs"
            style={{ width: '100%', height: '100%' }}
          />
          <Text
            accessibilityLabel="Karte: OpenFreeMap, © OpenMapTiles, Daten © OpenStreetMap-Mitwirkende"
            style={{
              position: 'absolute',
              right: 0,
              bottom: 0,
              paddingHorizontal: 3,
              borderTopLeftRadius: 4,
              backgroundColor: colors.fill('rgba(255, 255, 255, 0.75)'),
              color: colors.ink('#4f5a49'),
              fontSize: 6,
              lineHeight: 8,
            }}>
            © OSM
          </Text>
        </View>
      </View>
    );
  }
  return svg ? (
    <Image
      source={{
        uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      }}
      contentFit="contain"
      accessibilityLabel="Vorschau des tatsächlichen Routenverlaufs"
      style={{ width: size, height: size, borderRadius: 14 }}
    />
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 14,
        backgroundColor: colors.fill('#e6eee4'),
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <Feather name="map" color={colors.ink('#2e6b4b')} size={28} />
    </View>
  );
}

const MARKER_ANCHOR = { x: 0.5, y: 1 };

export function TourRouteMap({
  route,
  points,
  stampsById,
  animate = true,
  compact = false,
  fullHeight = false,
  sheetHeight,
  onShowRoute,
  showOrderBadges = false,
}: {
  route: HikingRouteResult;
  points: PointOfInterest[];
  stampsById: ReadonlyMap<string, Stampbox>;
  animate?: boolean;
  compact?: boolean;
  fullHeight?: boolean;
  sheetHeight?: number;
  onShowRoute?: () => void;
  /** Show the route order (A, B, …) above each stop like the tour editor. */
  showOrderBadges?: boolean;
}) {
  const colors = useTheme();
  const ui = usePlannerStyles();
  const ref = useRef<MapViewRef | null>(null);
  const { height } = useWindowDimensions();
  const [latitudeDelta, setLatitudeDelta] = useState(.02);
  const [{ width: mapWidth, height: mapHeight }, setMapSize] = useState({ width: 0, height: 0 });
  const segments = useMemo(() => {
    return buildTourRouteSegments(route.path, derivePoiSequence(route.path));
  }, [route.path]);
  const mapScheme = useMapScheme();
  const routeColors = TOUR_ROUTE_COLORS[mapScheme];
  const { arrows: directionArrows } = useRouteDirectionArrows(segments, latitudeDelta, mapHeight || height);
  const coordinates = useMemo(
    () => segments.flatMap((segment) => segment.coordinates),
    [segments]
  );
  const stops = useMemo(
    () => [
      ...new Map(
        routeStops(route, points).map((point) => [point.ID, point])
      ).values(),
    ],
    [points, route]
  );
  const orderLabels = useMemo(() => {
    const positions = new Map<string, number[]>();
    for (const { point, position } of routeStopEntries(route, points))
      positions.set(point.ID, [...(positions.get(point.ID) ?? []), position]);
    return new Map(
      [...positions].map(([id, list]) => [id, [...new Set(list.map(formatRouteOrder))].join('/')])
    );
  }, [points, route]);
  // Android snapshots custom marker views; track changes only until they have rendered.
  const [tracksBadgeChanges, setTracksBadgeChanges] = useState(true);
  useEffect(() => {
    setTracksBadgeChanges(true);
    const timeout = setTimeout(() => setTracksBadgeChanges(false), ORDER_BADGE_TRACKS_VIEW_CHANGES_MS);
    return () => clearTimeout(timeout);
  }, [orderLabels]);
  const [ready, setReady] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [fraction, setFraction] = useState(1);
  const progress = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (mounted) setReduceMotion(value);
      })
      .catch(() => {});
    const listener = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduceMotion
    );
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);
  useEffect(() => {
    if (!ready || reduceMotion || !animate) {
      setFraction(1);
      return;
    }
    progress.setValue(0);
    const listener = progress.addListener(({ value }) => setFraction(value));
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 650,
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
      progress.removeListener(listener);
    };
  }, [animate, progress, ready, reduceMotion]);
  const sheetPadding = fullHeight
    ? Math.round(sheetHeight ?? Math.min(350, mapHeight * 0.52))
    : 0;
  const routeKey = useMemo(() => JSON.stringify([route.id, route.path.map(link =>
    [link.rank, link.travelTime?.positionString])]), [route.id, route.path]);
  // Turning an iPad or resizing its window would leave part of the route outside.
  const fitKey = Platform.OS === 'ios' && Platform.isPad
    ? `${routeKey}:${Math.round(mapWidth)}:${Math.round(mapHeight)}`
    : routeKey;
  const fittedRoute = useRef<string | null>(null);
  // Native maps add edgePadding to the permanent mapPadding during a fit; web does not.
  const fit = React.useCallback(() => {
    if (!ready || !coordinates.length || !ref.current) return;
    // A hidden map can already report its full height but have no usable width.
    const inset = 45;
    if (mapWidth <= 2 * inset || mapHeight <= sheetPadding + 2 * inset) return;
    fittedRoute.current = fitKey;
    ref.current.fitToCoordinates(coordinates, {
      edgePadding: {
        top: inset, right: inset, left: inset,
        bottom: Platform.OS === 'web' ? sheetPadding + inset : inset,
      },
      animated: false,
    });
  }, [coordinates, fitKey, mapHeight, mapWidth, ready, sheetPadding]);
  useEffect(() => {
    if (fittedRoute.current === fitKey) return;
    const frame = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(frame);
  }, [fit, fitKey]);
  if (!coordinates.length)
    return (
      <View style={ui.noMap}>
        <Feather name="map" size={36} color={colors.ink('#2e6b4b')} />
        <Text style={{ color: colors.ink('#000000') }}>Kartenverlauf nicht verfügbar</Text>
      </View>
    );
  const latitudes = coordinates.map((point) => point.latitude),
    longitudes = coordinates.map((point) => point.longitude);
  const minLat = Math.min(...latitudes),
    maxLat = Math.max(...latitudes),
    minLng = Math.min(...longitudes),
    maxLng = Math.max(...longitudes);
  let offset = 0;
  return (
    <View
      onLayout={event => setMapSize(event.nativeEvent.layout)}
      style={[
        ui.map,
        compact && { height: Math.max(200, Math.min(270, height * 0.28)) },
        fullHeight && { height: '100%', borderRadius: 0 },
      ]}>
      <MapView
        ref={ref}
        controlsAtTop={fullHeight}
        paddingFromScreenEdge
        mapPadding={{top:0,right:0,bottom:sheetPadding,left:0}}
        style={StyleSheet.absoluteFill}
        initialRegion={{
          latitude: (minLat + maxLat) / 2,
          longitude: (minLng + maxLng) / 2,
          latitudeDelta: Math.max(0.008, (maxLat - minLat) * 1.4),
          longitudeDelta: Math.max(0.008, (maxLng - minLng) * 1.4),
        }}
        onRegionChangeComplete={region => {
          // Scaling here keeps sheet moves from redrawing the arrows on their own.
          setLatitudeDelta(fullMapLatitudeDelta(region.latitudeDelta, mapHeight || height, sheetPadding));
        }}
        onMapReady={() => setReady(true)}>
        <AppendOnlyMapChildren>
        {segments.map((segment, index) => {
          const visibleCount = Math.max(
            0,
            Math.ceil(coordinates.length * Math.min(1, fraction / .9)) - offset
          );
          offset += segment.coordinates.length;
          return (
            <Polyline
              key={index}
              coordinates={visibleCount < segment.coordinates.length ? segment.coordinates.slice(0, visibleCount) : segment.coordinates}
              strokeColor={routeColors[segment.mode]}
              strokeWidth={5}
            />
          );
        })}
        {/* The route is complete at .9. Apple Maps would draw a later change of the line above the arrows. */}
        {fraction >= .95 && directionArrows}
        {stops
          .filter(
            (point) =>
              point.latitude !== undefined && point.longitude !== undefined
          )
          .map((point, index) => {
            const stamp = stampsById.get(point.ID);
            const hasNotice = parseActiveNotices(stamp?.activeNotices).length > 0;
            if (isStartPin(point.ID)) return (
              <Marker
                key={point.ID}
                accessibilityLabel={point.name}
                anchor={MARKER_ANCHOR}
                appendOnly
                coordinate={{ latitude: point.latitude!, longitude: point.longitude! }}
                pinColor={START_PIN_COLOR}>
                {Platform.OS === 'web' ? <Text>{orderLabels.get(point.ID)}</Text> : undefined}
              </Marker>
            );
            const parking = point.poiType === 'parking';
            // Guests have no stamp overview, so the POI itself must identify stamp stops.
            const stampStop = !parking && (!!stamp || point.poiType === 'stamp' || !!point.stampNumber);
            const special = !parking && (stamp ? isSpecialStamp(stamp) : !!point.stampNumber && isSpecialStamp({ number: point.stampNumber }));
            const kind = parking ? 'parking' : stamp?.hasVisited ? 'visited-stamp' : 'open-stamp';
            const color = !parking && !stampStop ? '#647466' : geometry.colors[kind];
            const label = parking ? 'P' : String(point.stampNumber || stamp?.number || (special ? 'S' : index));
            const image = !parking && !stampStop ? undefined : getPreGeneratedMapMarkerImageSource({
              kind: special ? (stamp?.hasVisited ? 'special-visited-stamp' : 'special-open-stamp') : kind,
              label,
            }) ?? getPreGeneratedMapMarkerFallbackImageSource(kind);
            return (
              <Marker
                key={point.ID}
                anchor={MARKER_ANCHOR}
                tracksViewChanges={!image}
                pinColor={image ? undefined : color}
                image={image}
                pinType={parking ? 'parking' : special ? 'special' : 'regular'}
                noticeBadge={hasNotice}
                appendOnly={image ? true : ui.marker.height}
                coordinate={{
                  latitude: point.latitude!,
                  longitude: point.longitude!,
                }}
                accessibilityLabel={hasNotice ? `${point.name}. Aktuelle Sperrung oder Meldung` : point.name}>
                {!image && <View style={[ui.marker, { backgroundColor: color }]}>
                  <Text style={ui.markerText}>
                    {label}
                  </Text>
                </View>}
              </Marker>
            );
          })}
        {showOrderBadges && stops
          .filter(
            (point) =>
              point.latitude !== undefined && point.longitude !== undefined && orderLabels.has(point.ID)
          )
          .map((point) => (
            <Marker
              key={`order-badge:${point.ID}:${orderLabels.get(point.ID)}`}
              anchor={{ x: 0.5, y: 1 }}
              coordinate={{ latitude: point.latitude!, longitude: point.longitude! }}
              tracksViewChanges={tracksBadgeChanges}
              selectionOverlay
              appendOnly={ui.orderBadgeWrap.height}
              zIndex={30}>
              <View collapsable={false} pointerEvents="none" style={ui.orderBadgeWrap}>
                <View testID="tour-map-order-badge" style={ui.orderBadge}>
                  <Feather color={OnImage} name="map-pin" size={9} />
                  <Text style={ui.orderBadgeLabel}>{orderLabels.get(point.ID)}</Text>
                </View>
              </View>
            </Marker>
          ))}
        </AppendOnlyMapChildren>
      </MapView>
      {segments.length > 0 && (
        <View pointerEvents="none" style={[ui.routeLegend, mapScheme === 'dark' && ui.routeLegendDark]}>
          {(['walk', 'drive'] as const).map(mode => {
            if (!segments.some(segment => segment.mode === mode)) return null;
            return (
              <View key={mode} style={ui.legendItem}>
                <View style={[ui.legendLine, { backgroundColor: routeColors[mode] }]} />
                <Text style={[ui.legendLabel, mapScheme === 'dark' && ui.legendLabelDark]}>{TOUR_ROUTE_STYLES[mode].label}</Text>
              </View>
            );
          })}
        </View>
      )}
      <Pressable
        onPress={() => {
          // Wait for the collapsed padding before fitting the entire route.
          fittedRoute.current = null;
          if (onShowRoute) onShowRoute();
          else fit();
        }}
        accessibilityRole="button"
        accessibilityLabel="Ganze Route anzeigen"
        style={ui.fitButton}>
        <Feather name="maximize" size={20} color={colors.ink('#2e6b4b')} />
      </Pressable>
    </View>
  );
}

export const usePlannerStyles = themedStyles((colors) => ({
  button: {
    minHeight: 54,
    paddingVertical: 15,
    paddingHorizontal: 18,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  iconButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
  },
  disabled: { opacity: 0.35 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: STEPPER_PADDING,
    paddingBottom: 24,
    paddingTop: 8,
  },
  step: { alignItems: 'center', gap: 8, minHeight: 55, flex: 1 },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotCenter: { width: 14, height: 14, borderRadius: 7 },
  stepLabel: { fontSize: STEP_LABEL_SIZE, textAlign: 'center' },
  compactStepper: { paddingTop: 0, paddingBottom: 0 },
  compactStep: { minHeight: 48, justifyContent: 'center' },
  compactConnector: { marginTop: 24 },
  compactStepLabel: { fontSize: 14, fontWeight: '700', textAlign: 'center', paddingHorizontal: 24, paddingBottom: 16 },
  connector: { height: 1, flex: CONNECTOR_FLEX, marginTop: 13, marginHorizontal: -CONNECTOR_OVERLAP },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  body: { fontSize: 15, lineHeight: 22 },
  metrics: { fontSize: 17, lineHeight: 26 },
  map: { height: 310, backgroundColor: colors.fill('#dfe7d8'), overflow: 'hidden' },
  noMap: {
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: colors.fill('#e6eee4'),
  },
  // Follows the map like the route colors it explains; the map can stay light in the dark design.
  routeLegend: {
    position: 'absolute',
    top: 12,
    left: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 3,
  },
  routeLegendDark: { backgroundColor: 'rgba(23, 28, 24, 0.9)' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendLine: { width: 22, height: 4 },
  legendLabel: { fontSize: 12, color: '#263526' },
  legendLabelDark: { color: '#e8ede3' },
  fitButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 44,
    height: 44,
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marker: {
    minWidth: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  markerText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  // Same geometry as the tour editor's in-tour marker badge.
  orderBadgeWrap: {
    width: 58,
    height: 62,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  orderBadge: {
    position: 'absolute',
    top: 2,
    right: 1,
    minWidth: 22,
    borderRadius: 999,
    backgroundColor: colors.buddy.routeOrder,
    paddingHorizontal: 5,
    paddingVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  orderBadgeLabel: {
    color: OnImage,
    fontSize: 8,
    lineHeight: 10,
    fontWeight: '700',
  },
  proposal: { marginTop: -16, borderRadius: 24, padding: 20, gap: 12 },
  grabber: {
    width: 34,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.fill('#c7d2c3'),
    alignSelf: 'center',
    marginTop: -9,
    marginBottom: 2,
  },
  badge: {
    fontSize: 13,
    fontWeight: '600',
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignSelf: 'flex-start',
    borderRadius: 12,
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 15,
    borderWidth: 1,
  },
}));

import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { MapSearchResults, useKeyboardHeight } from '@/components/keyboard-viewport';
import { AppendOnlyMapChildren } from '@/lib/append-only-markers';
import { geometry } from '@/lib/map-marker-style';
import { isSpecialStamp } from '@/lib/stamp-catalog';
import { specialMarkerVisualKind } from '@/lib/group-marker';
import { BuddyColors, Fonts, Layout, OnImage, Themes, type Theme } from '@/constants/theme';
import { useMapScheme } from '@/hooks/use-map-scheme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { TOUR_PAGE_MAX_WIDTH, TourHeader } from '@/components/tour-header';
import TourScreen from '@/components/tour-screen';
import { RouteSourceNote } from '@/components/route-source-note';
import { TourSheet, type TourSheetRef } from '@/components/tour-sheet';
import { StartPinPicker } from '@/components/start-pin-picker';
import { TourStopRow } from '@/components/tour-stop-row';
import { formatRouteOrder } from '@/lib/tour-automation';
import { canOfferParkingAsStart, insertStop, isRoundTrip, nearestStops, planTourInsertion, straightLineKm, suggestTourName } from '@/lib/tour-editing';
import {
  canSwapStops, isStartPin, removeStopAt, replaceStart, START_PIN_COLOR, START_PIN_NAME, START_PIN_PRIVACY,
  startPinCoordinate, startPinId,
} from '@/lib/start-pin';
import { formatDistance, formatDuration, formatRouteLeg } from '@/lib/tour-leg-format';
import { formatTourElevation } from '@/lib/tour-elevation';
import { buildGoogleMapsDirectionsUrl } from '@/lib/tour-links';
import { StampNoticeBadge } from '@/components/stamp-notice-badge';
import { parseActiveNotices } from '@/lib/stamp-notices';
import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  type ImageRequireSource,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  Animated as RNAnimated,
  Easing as RNEasing,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from '@/components/safe-area';

import { ClearableSearchInput } from '@/components/clearable-search-input';
import MapView, { Marker, Polyline, type MapViewRef, type Region } from '@/components/maps/map-primitives';
import { fullMapLatitudeDelta, useRouteDirectionArrows } from '@/components/maps/route-direction-arrows';
import { GroupSelector } from '@/components/group-selector';
import { SkeletonBlock } from '@/components/skeleton';
import {
  HttpStatusError,
  NEW_TOUR_DEFAULT_NAME,
  type PlaceSearchResult,
  type Tour,
  type TourPathEntry,
  type TourUpdateResponse,
  searchPlacesByName,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { confirmAction, showMessage } from '@/lib/confirm-action';
import { clearNewTourDraft, isNewTourDraft } from '@/lib/new-tour-drafts';
import { StampImage } from '@/components/stamp-image';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { useOfflineStampResolver } from '@/lib/offline-stamp-images';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { buildTourRouteSegments, derivePoiSequence, TOUR_ROUTE_COLORS, TOUR_ROUTE_STYLES } from '@/lib/tour-route';
import { useHikingGroup } from '@/lib/hiking-group';
import {
  getPreGeneratedMapMarkerFallbackImageSource,
  getPreGeneratedMapMarkerImageSource,
} from '@/lib/map-marker-images';
import {
  isNetworkUnavailableError,
  requireOnlineForWrite,
} from '@/lib/offline-write';
import {
  useDeleteTourMutation,
  useMapDataQuery,
  useTourDetailQuery,
  useUpdateTourByPOIListMutation,
  useUpdateTourNameMutation,
} from '@/lib/queries';
import { BuddyBackdrop, PageButton } from '@/components/page-shell';

const HARZ_REGION: Region = {
  latitude: 51.7544,
  longitude: 10.6182,
  latitudeDelta: 0.42,
  longitudeDelta: 0.42,
};

const MAP_EDGE_PADDING = {
  top: 168,
  right: 70,
  bottom: 64,
  left: 48,
};

const START_UNREACHABLE =
  'Von deiner Stecknadel führt kein Wanderweg zur Tour. Setze sie näher an einen Weg oder an die nächste Station.';
const MIN_ZOOM_DELTA = 0.008;
const MAX_ZOOM_DELTA = 1.2;
const CAMERA_MIN_ZOOM = 2;
const CAMERA_MAX_ZOOM = 19;
const FOCUS_TARGET_DELTA = 0.08;
// A tapped marker only moves the map when it is hard to see where it lies.
const OVERVIEW_DELTA = 0.12;
const SELECTION_CARD_SHARE = 0.72;
// Bar offset, search field and gap above the result list in the fullscreen map.
const SEARCH_BAR_TOP = 10;
const SEARCH_RESULTS_TOP = SEARCH_BAR_TOP + 48 + 8;
const SEARCH_RESULT_LIMIT = 5;
const REMOTE_SEARCH_DEBOUNCE_MS = 350;
const POI_AUTOSAVE_DEBOUNCE_MS = 300;
const TOUR_NAME_AUTOSAVE_DEBOUNCE_MS = 2000;
const MARKER_OVERLAY_TRACKS_VIEW_CHANGES_MS = 250;
const MARKER_Z_INDEX_BASE = 20;
const MARKER_Z_INDEX_BADGE = 30;
const MARKER_Z_INDEX_SELECTED_HALO = 59;
const MARKER_Z_INDEX_SELECTED_BADGE = 61;
const MARKER_Z_INDEX_PARKING_BASE = 10;
const MARKER_Z_INDEX_PARKING_BADGE = 13;
const MARKER_Z_INDEX_PARKING_SELECTED_HALO = 12;
const MARKER_Z_INDEX_PARKING_SELECTED_BADGE = 14;
const DIGITS_ONLY_PATTERN = /^\d+$/;
const STAMP_TOKEN_PATTERN = /\b(?:[A-Za-z]{1,3}\d{1,4}|\d{1,4}[A-Za-z]{1,3}|\d{1,4}|[A-Za-z]{1,3})\b/g;
const STAMP_TOKEN_IGNORED = new Set(['P', 'POI']);

type Coordinate = {
  latitude: number;
  longitude: number;
};

type TourMapMarkerKind = 'visited-stamp' | 'open-stamp' | 'parking' | 'poi' | 'pin';

type TourMapItem = {
  activeNotices?: string;
  ID: string;
  name: string;
  typeLabel: string;
  markerLabel: string;
  stampType?: 'regular' | 'special';
  stampNumber?: string;
  kind: TourMapMarkerKind;
  latitude: number;
  longitude: number;
  description?: string;
  imageUrl?: string;
};

type LiveTourMetrics = {
  distance: number | null;
  duration: number | null;
  stampCount: number | null;
  newStampCountForUser: number | null;
  averageGroupStampings: number | null;
  totalElevationGain: number | null;
  totalElevationLoss: number | null;
  elevationIncomplete?: boolean;
};

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

type SearchCandidate = TourMapItem & {
  distanceKm: number;
};

type ExternalPlaceSearchCandidate = PlaceSearchResult & {
  distanceKm: number;
};

type SearchResultRank = {
  matchTier: number;
  matchIndex: number;
  numberDelta: number;
  nameLength: number;
};

type ExpoImageSource = React.ComponentProps<typeof Image>['source'];

type MarkerBaseImageKind = 'visited-stamp' | 'open-stamp' | 'parking';
type MarkerOverlayKind = 'none' | 'badge';

type MarkerRenderState = {
  id: string;
  item: TourMapItem;
  coordinate: Coordinate;
  kind: TourMapMarkerKind;
  isInTour: boolean;
  routeOrderLabel: string | null;
  baseImageKind: MarkerBaseImageKind;
  baseImageLabel: string;
  baseImage: ImageRequireSource;
  overlayKind: MarkerOverlayKind;
  baseKey: string;
  overlayKey: string;
};

type PopMetricValueProps = {
  value: string;
  numericValue: number | null;
  textStyle?: React.ComponentProps<typeof Text>['style'];
};

function PopMetricValue({ value, numericValue, textStyle }: PopMetricValueProps) {
  const styles = useStyles();
  const [displayValue, setDisplayValue] = useState(value);
  const popScale = useRef(new RNAnimated.Value(1)).current;
  const popTranslateY = useRef(new RNAnimated.Value(0)).current;
  const isFirstRenderRef = useRef(true);
  const previousNumericValueRef = useRef<number | null>(numericValue);
  const popAnimationRef = useRef<RNAnimated.CompositeAnimation | null>(null);

  useEffect(() => {
    return () => {
      popAnimationRef.current?.stop();
      popScale.stopAnimation();
      popTranslateY.stopAnimation();
    };
  }, [popScale, popTranslateY]);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      setDisplayValue(value);
      previousNumericValueRef.current = numericValue;
      return;
    }

    if (value === displayValue) {
      previousNumericValueRef.current = numericValue;
      return;
    }

    const previousNumericValue = previousNumericValueRef.current;
    const isGrowingValue =
      typeof previousNumericValue === 'number' &&
      Number.isFinite(previousNumericValue) &&
      typeof numericValue === 'number' &&
      Number.isFinite(numericValue) &&
      numericValue > previousNumericValue;

    previousNumericValueRef.current = numericValue;
    setDisplayValue(value);

    popAnimationRef.current?.stop();
    popScale.stopAnimation();
    popTranslateY.stopAnimation();

    popScale.setValue(isGrowingValue ? 0.82 : 0.9);
    popTranslateY.setValue(4);

    const animation = RNAnimated.sequence([
      RNAnimated.parallel([
        RNAnimated.timing(popScale, {
          toValue: isGrowingValue ? 1.18 : 1.08,
          duration: 130,
          easing: RNEasing.out(RNEasing.cubic),
          useNativeDriver: true,
        }),
        RNAnimated.timing(popTranslateY, {
          toValue: -2,
          duration: 130,
          easing: RNEasing.out(RNEasing.cubic),
          useNativeDriver: true,
        }),
      ]),
      RNAnimated.parallel([
        RNAnimated.spring(popScale, {
          toValue: 1,
          speed: 20,
          bounciness: 9,
          useNativeDriver: true,
        }),
        RNAnimated.spring(popTranslateY, {
          toValue: 0,
          speed: 20,
          bounciness: 8,
          useNativeDriver: true,
        }),
      ]),
    ]);

    popAnimationRef.current = animation;
    animation.start();
  }, [displayValue, numericValue, popScale, popTranslateY, value]);

  return (
    <RNAnimated.Text
      style={[
        styles.metrics,
        styles.metricValueText,
        textStyle,
        {
          transform: [{ scale: popScale }, { translateY: popTranslateY }],
        },
      ]}>
      {displayValue}
    </RNAnimated.Text>
  );
}

function formatStraightLineDistance(distanceKm: number) {
  if (!Number.isFinite(distanceKm)) {
    return '-- km';
  }

  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} m Luftlinie`;
  }

  return `${distanceKm.toFixed(1).replace('.', ',')} km Luftlinie`;
}

// Long addresses are shortened, the distance always stays readable.
function SearchResultMeta({ label, distanceKm }: { label: string; distanceKm: number }) {
  const styles = useStyles();
  return (
    <View style={styles.searchResultMetaRow}>
      <Text numberOfLines={1} style={[styles.searchResultMeta, styles.searchResultMetaLabel]}>{label}</Text>
      <Text numberOfLines={1} style={[styles.searchResultMeta, styles.searchResultMetaDistance]}>{` • ${formatStraightLineDistance(distanceKm)}`}</Text>
    </View>
  );
}

function getReadableHttpErrorMessage(error: HttpStatusError) {
  const body = error.body.trim();
  if (!body) {
    return error.message;
  }

  try {
    const parsed = JSON.parse(body) as {
      error?: {
        message?: string | { value?: string };
      };
    };
    const message = parsed.error?.message;
    if (typeof message === 'string') {
      return message;
    }
    if (message?.value) {
      return message.value;
    }
  } catch {
    return error.message;
  }

  return error.message;
}


function resolveRouteOrderLabel(positions: number[]) {
  const labels = Array.from(
    new Set(
      [...positions]
        .filter((position) => Number.isFinite(position) && position > 0)
        .sort((left, right) => left - right)
        .map((position) => formatRouteOrder(position))
    )
  );

  if (labels.length === 0) {
    return '--';
  }

  if (labels.length === 1) {
    return labels[0];
  }

  return labels.join('/');
}

function deriveBaseMarkerImageKind(kind: TourMapMarkerKind): MarkerBaseImageKind {
  if (kind === 'visited-stamp') {
    return 'visited-stamp';
  }

  if (kind === 'open-stamp') {
    return 'open-stamp';
  }

  if (kind === 'parking') {
    return 'parking';
  }

  return 'open-stamp';
}

function deriveBaseMarkerImageLabel(item: TourMapItem, baseImageKind: MarkerBaseImageKind) {
  if (baseImageKind === 'parking') {
    return 'P';
  }

  if (item.kind === 'poi') {
    return '--';
  }

  return extractStampToken(item.markerLabel) || '--';
}

function selectMarkerImage(baseImageKind: MarkerBaseImageKind, baseImageLabel: string): ImageRequireSource {
  const exactMatch = getPreGeneratedMapMarkerImageSource({
    kind: baseImageKind,
    label: baseImageLabel,
  });
  if (exactMatch) {
    return exactMatch;
  }

  if (baseImageKind !== 'parking') {
    const kindFallback = getPreGeneratedMapMarkerImageSource({
      kind: baseImageKind,
      label: '--',
    });
    if (kindFallback) {
      return kindFallback;
    }
  }

  const openStampFallback = getPreGeneratedMapMarkerImageSource({
    kind: 'open-stamp',
    label: '--',
  });
  if (openStampFallback) {
    return openStampFallback;
  }

  return getPreGeneratedMapMarkerFallbackImageSource('open-stamp');
}

function createMarkerKeys(input: {
  id: string;
  baseImageKind: MarkerBaseImageKind;
  baseImageLabel: string;
}) {
  const normalizedId = input.id.trim().toLowerCase();
  const normalizedBaseImageLabel = input.baseImageLabel.trim().toUpperCase() || '--';

  return {
    baseKey: `${normalizedId}:base:${input.baseImageKind}:${normalizedBaseImageLabel}`,
    overlayKey: `${normalizedId}:overlay`,
  };
}

function deriveMarkerRenderState(
  item: TourMapItem,
  positionsById: Map<string, number[]>
): MarkerRenderState {
  const normalizedItemId = item.ID.toLowerCase();
  const routePositions = positionsById.get(normalizedItemId) ?? [];
  const isInTour = routePositions.length > 0;
  const routeOrderLabel = isInTour ? resolveRouteOrderLabel(routePositions) : null;
  const baseImageKind = deriveBaseMarkerImageKind(item.kind);
  const baseImageLabel = deriveBaseMarkerImageLabel(item, baseImageKind);
  const specialImage = item.stampType === 'special' && baseImageKind !== 'parking'
    ? getPreGeneratedMapMarkerImageSource({ kind: specialMarkerVisualKind(baseImageKind), label: baseImageLabel })
    : undefined;
  const baseImage = specialImage ?? selectMarkerImage(baseImageKind, baseImageLabel);
  const overlayKind: MarkerOverlayKind = isInTour ? 'badge' : 'none';
  const { baseKey, overlayKey } = createMarkerKeys({
    id: item.ID,
    baseImageKind,
    baseImageLabel,
  });

  return {
    id: item.ID,
    item,
    coordinate: {
      latitude: item.latitude,
      longitude: item.longitude,
    },
    kind: item.kind,
    isInTour,
    routeOrderLabel,
    baseImageKind,
    baseImageLabel,
    baseImage,
    overlayKind,
    baseKey,
    overlayKey,
  };
}

function markerBaseZIndex(kind: TourMapMarkerKind) {
  if (kind === 'parking') {
    return MARKER_Z_INDEX_PARKING_BASE;
  }

  return MARKER_Z_INDEX_BASE;
}

function markerHaloZIndex(kind: TourMapMarkerKind) {
  if (kind === 'parking') {
    return MARKER_Z_INDEX_PARKING_SELECTED_HALO;
  }

  return MARKER_Z_INDEX_SELECTED_HALO;
}

function markerBadgeZIndex(kind: TourMapMarkerKind, isSelected: boolean) {
  if (kind === 'parking') {
    return isSelected ? MARKER_Z_INDEX_PARKING_SELECTED_BADGE : MARKER_Z_INDEX_PARKING_BADGE;
  }

  return isSelected ? MARKER_Z_INDEX_SELECTED_BADGE : MARKER_Z_INDEX_BADGE;
}

function toFiniteCoordinateNumber(value?: number | string) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().replace(',', '.');
    if (!normalized) {
      return null;
    }

    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function extractCoordinate(value?: { latitude?: number | string; longitude?: number | string }): Coordinate | null {
  const latitude = toFiniteCoordinateNumber(value?.latitude);
  const longitude = toFiniteCoordinateNumber(value?.longitude);

  if (latitude === null || longitude === null) {
    return null;
  }

  return { latitude, longitude };
}

function cleanText(value?: string | null) {
  const normalized = value?.trim();
  return normalized && normalized.length > 0 ? normalized : undefined;
}

function normalizeUserId(value?: string | null) {
  const normalized = value?.trim().toLowerCase();
  return normalized && normalized.length > 0 ? normalized : null;
}

function clampDelta(value: number) {
  return Math.min(MAX_ZOOM_DELTA, Math.max(MIN_ZOOM_DELTA, value));
}

function normalizeSearchValue(value: string) {
  return value.trim().toLowerCase();
}

function normalizeStampToken(value?: string | null) {
  const normalized = cleanText(value);
  if (!normalized) {
    return null;
  }

  const upper = normalized.toUpperCase();
  if (upper === '--' || STAMP_TOKEN_IGNORED.has(upper)) {
    return null;
  }

  if (/^\d{1,4}$/.test(upper)) {
    const parsed = Number.parseInt(upper, 10);
    return Number.isFinite(parsed) ? String(parsed) : null;
  }

  if (/^[A-Z]{1,3}$/.test(upper)) {
    return upper;
  }

  if (/^[A-Z]{1,3}\d{1,4}$/.test(upper) || /^\d{1,4}[A-Z]{1,3}$/.test(upper)) {
    return upper;
  }

  return null;
}

function extractStampToken(value?: string | null) {
  const direct = normalizeStampToken(value);
  if (direct) {
    return direct;
  }

  const normalized = cleanText(value);
  if (!normalized) {
    return null;
  }

  const matches = normalized.match(STAMP_TOKEN_PATTERN);
  if (!matches || matches.length === 0) {
    return null;
  }

  const tokens = matches
    .map((token) => normalizeStampToken(token))
    .filter((token): token is string => Boolean(token));

  if (tokens.length === 0) {
    return null;
  }

  const tokenWithDigits = tokens.find((token) => /\d/.test(token));
  return tokenWithDigits ?? tokens[0];
}

function arraysEqual(left: string[], right: string[]) {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((value, index) => value === right[index]);
}

function createLiveTourMetrics(tour: Tour): LiveTourMetrics {
  return {
    distance: tour.distance,
    duration: tour.duration,
    stampCount: tour.stampCount,
    newStampCountForUser: tour.newStampCountForUser,
    averageGroupStampings: tour.averageGroupStampings,
    totalElevationGain: tour.totalElevationGain,
    totalElevationLoss: tour.totalElevationLoss,
    elevationIncomplete: tour.elevationIncomplete,
  };
}

function updateMetricsFromResponse(current: LiveTourMetrics, response: TourUpdateResponse): LiveTourMetrics {
  return {
    distance: response.distance ?? current.distance,
    duration: response.duration ?? current.duration,
    stampCount: response.stampCount ?? current.stampCount,
    newStampCountForUser: response.newStampCountForUser ?? current.newStampCountForUser,
    averageGroupStampings: current.averageGroupStampings,
    // Null means unknown for the new route; the previous totals belong to the old one.
    totalElevationGain: response.totalElevationGain,
    totalElevationLoss: response.totalElevationLoss,
    elevationIncomplete: response.elevationIncomplete,
  };
}

function createEmptyLiveTourMetrics(): LiveTourMetrics {
  return {
    distance: null,
    duration: null,
    stampCount: null,
    newStampCountForUser: null,
    averageGroupStampings: null,
    totalElevationGain: null,
    totalElevationLoss: null,
  };
}

function buildLegMetricsByArrivalIndex(draftPoiIds: string[], path: TourPathEntry[]) {
  const legsByArrivalIndex: (TourPathEntry['travelTime'] | null)[] = draftPoiIds.map(() => null);
  if (draftPoiIds.length < 2 || path.length === 0) {
    return legsByArrivalIndex;
  }

  const sortedPath = [...path].sort((left, right) => left.rank - right.rank);
  const queueByPair = new Map<string, TourPathEntry['travelTime'][]>();

  for (const entry of sortedPath) {
    const travelTime = entry.travelTime;
    const fromPoi = travelTime?.fromPoi?.trim().toLowerCase();
    const toPoi = travelTime?.toPoi?.trim().toLowerCase();
    if (!travelTime || !fromPoi || !toPoi) {
      continue;
    }

    const pairKey = `${fromPoi}->${toPoi}`;
    const queue = queueByPair.get(pairKey) ?? [];
    queue.push(travelTime);
    queueByPair.set(pairKey, queue);
  }

  for (let index = 1; index < draftPoiIds.length; index += 1) {
    const fromPoi = draftPoiIds[index - 1]?.trim().toLowerCase();
    const toPoi = draftPoiIds[index]?.trim().toLowerCase();
    if (!fromPoi || !toPoi) {
      continue;
    }

    const pairKey = `${fromPoi}->${toPoi}`;
    const queue = queueByPair.get(pairKey);
    if (queue && queue.length > 0) {
      legsByArrivalIndex[index] = queue.shift() ?? null;
      continue;
    }

    legsByArrivalIndex[index] = sortedPath[index - 1]?.travelTime ?? null;
  }

  return legsByArrivalIndex;
}

function rankSearchItem(item: TourMapItem, normalizedQuery: string): SearchResultRank | null {
  const name = normalizeSearchValue(item.name);
  const description = normalizeSearchValue(item.description ?? '');
  const nameIndex = name.indexOf(normalizedQuery);
  const descriptionIndex = description.indexOf(normalizedQuery);

  if (nameIndex < 0 && descriptionIndex < 0) {
    return null;
  }

  const normalizedStampNumber = normalizeSearchValue(item.stampNumber || '');
  const normalizedMarkerNumber =
    item.kind === 'parking' ? '' : normalizeSearchValue(extractStampToken(item.markerLabel) || '');
  const normalizedNumber = normalizedStampNumber || normalizedMarkerNumber;

  const hasNumericQuery = DIGITS_ONLY_PATTERN.test(normalizedQuery);
  const hasNumericNumber =
    normalizedNumber.length > 0 && DIGITS_ONLY_PATTERN.test(normalizedNumber);
  const queryValue = hasNumericQuery ? Number.parseInt(normalizedQuery, 10) : Number.NaN;
  const numberValue = hasNumericNumber ? Number.parseInt(normalizedNumber, 10) : Number.NaN;
  const numberDelta =
    Number.isFinite(queryValue) && Number.isFinite(numberValue)
      ? Math.abs(numberValue - queryValue)
      : Number.MAX_SAFE_INTEGER;

  if (normalizedNumber && normalizedNumber === normalizedQuery) {
    return { matchTier: 0, matchIndex: 0, numberDelta, nameLength: name.length };
  }

  if (name === normalizedQuery) {
    return { matchTier: 1, matchIndex: 0, numberDelta, nameLength: name.length };
  }

  if (normalizedNumber && normalizedNumber.startsWith(normalizedQuery)) {
    return { matchTier: 2, matchIndex: 0, numberDelta, nameLength: name.length };
  }

  if (nameIndex === 0) {
    return { matchTier: 3, matchIndex: 0, numberDelta, nameLength: name.length };
  }

  if (nameIndex > 0) {
    return { matchTier: 4, matchIndex: nameIndex, numberDelta, nameLength: name.length };
  }

  return { matchTier: 5, matchIndex: descriptionIndex, numberDelta, nameLength: name.length };
}

function getStampNumber(item?: TourMapItem | null) {
  if (!item) {
    return null;
  }

  const explicitStampNumber = extractStampToken(item.stampNumber);
  if (explicitStampNumber) {
    return explicitStampNumber;
  }

  if (
    item.kind !== 'visited-stamp' &&
    item.kind !== 'open-stamp' &&
    item.kind !== 'poi'
  ) {
    return null;
  }

  const markerLabel = extractStampToken(item.markerLabel);
  if (!markerLabel || markerLabel === '--') {
    return null;
  }

  return markerLabel;
}

function getMapItemGradientColors(kind: TourMapMarkerKind): readonly [string, string] {
  if (kind === 'visited-stamp') {
    return ['#4b875f', '#8fd2a4'] as const;
  }

  if (kind === 'open-stamp') {
    return ['#ab8d7d', '#dbc6b7'] as const;
  }

  if (kind === 'parking') {
    return ['#2f7dd7', '#6cb1ff'] as const;
  }

  return ['#5c7f62', '#9fc3a5'] as const;
}

function resolveMapItemImageSource(
  imageUrl: string | undefined,
  accessToken: string | null
): ExpoImageSource | null {
  if (!imageUrl) {
    return null;
  }

  return buildAuthenticatedImageSource(imageUrl, accessToken, { width: 128 });
}

/** The default name counts as no name, so the field stays free for a suggestion. */
function editableTourName(name = '') {
  return name === NEW_TOUR_DEFAULT_NAME ? '' : name;
}

function TourEditor() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { accessToken, canPerformWrites, isOffline, logout } = useAuth();
  const offlineUri = useOfflineStampResolver(isOffline);
  const claims = useIdTokenClaims<{ sub?: string }>();
  const { groupUserIds, selectedFriendIds } = useHikingGroup();
  const currentUserId = claims?.sub;
  const normalizedCurrentUserId = normalizeUserId(currentUserId);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string | string[]; edit?: string | string[] }>();
  const tourId = Array.isArray(params.id) ? params.id[0] : params.id;
  const editParam = Array.isArray(params.edit) ? params.edit[0] : params.edit;
  const shouldStartInEditMode = editParam === '1' || editParam === 'true';
  // A tour created from the list stays a draft until "Fertig"; cancelling deletes it again.
  const [isUnfinishedNewTour, setIsUnfinishedNewTour] = useState(() => isNewTourDraft(tourId));
  const { data, error, isPending, isFetching, refetch } = useTourDetailQuery(tourId, {
    groupUserIds,
  });
  const { data: mapData } = useMapDataQuery({ groupUserIds });
  const deleteTourMutation = useDeleteTourMutation(tourId);
  const updateTourNameMutation = useUpdateTourNameMutation(tourId);
  const updateTourMutation = useUpdateTourByPOIListMutation(tourId);
  // Stable across renders; depending on the whole mutation object re-created the
  // autosave chain on every status change and retried failed saves endlessly.
  const updateTourMutateAsync = updateTourMutation.mutateAsync;
  const updateTourNameMutateAsync = updateTourNameMutation.mutateAsync;

  const [draftPoiIds, setDraftPoiIds] = useState<string[]>([]);
  const [lastPersistedPoiIds, setLastPersistedPoiIds] = useState<string[]>([]);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [selectedMapItemId, setSelectedMapItemId] = useState<string | null>(null);
  const [selectedExternalPlace, setSelectedExternalPlace] = useState<ExternalPlaceSearchCandidate | null>(null);
  const [poiSearchQuery, setPoiSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [remoteSearchResults, setRemoteSearchResults] = useState<ExternalPlaceSearchCandidate[]>([]);
  const [isRemoteSearchLoading, setIsRemoteSearchLoading] = useState(false);
  const [remoteSearchError, setRemoteSearchError] = useState<string | null>(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [routeRegion, setRouteRegion] = useState(HARZ_REGION);
  const [arrowLatitudeDelta, setArrowLatitudeDelta] = useState(routeRegion.latitudeDelta);
  const [routeMapHeight, setRouteMapHeight] = useState(0);
  const [mapCenter, setMapCenter] = useState<Coordinate>({
    latitude: HARZ_REGION.latitude,
    longitude: HARZ_REGION.longitude,
  });
  const [liveTourMetrics, setLiveTourMetrics] = useState<LiveTourMetrics | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  // POI list whose route save failed, with its message. saveStatus is shared
  // with the rename autosave, so route errors live here.
  const [routeSaveError, setRouteSaveError] = useState<{ poiIds: string[]; message: string } | null>(null);
  const routeSyncStateRef = useRef<'clean' | 'pending' | 'error'>('clean');
  const [livePathEntries, setLivePathEntries] = useState<TourPathEntry[]>([]);
  const [lastSaveErrorCode, setLastSaveErrorCode] = useState<403 | 404 | 422 | null>(null);
  const [blockingErrorCode, setBlockingErrorCode] = useState<403 | 404 | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isChoosingStart, setIsChoosingStart] = useState(false);
  const [finishRequested, setFinishRequested] = useState(false);
  const [isRemoveVisitDialogOpen, setIsRemoveVisitDialogOpen] = useState(false);
  const [tourNameDraft, setTourNameDraft] = useState('');
  const [tracksOverlayViewChanges, setTracksOverlayViewChanges] = useState(true);
  // Earlier stop lists of this editing session, newest last, with what changed them.
  // Parking spots this editing session already offered as the start.
  const offeredParkingStartsRef = useRef(new Set<string>());
  const [undoStack, setUndoStack] = useState<{ poiIds: string[]; label: string }[]>([]);
  const lastChange = undoStack[undoStack.length - 1];

  const mapRef = useRef<MapViewRef | null>(null);
  const sheetRef = useRef<TourSheetRef | null>(null);
  const hasAppliedAutoStartEditModeRef = useRef(false);
  const regionRef = useRef<Region>(HARZ_REGION);
  const activeSaveRequestIdRef = useRef(0);
  const queuedPoiIdsRef = useRef<string[] | null>(null);
  const latestDraftPoiIdsRef = useRef<string[]>([]);
  const lastPersistedPoiIdsRef = useRef<string[]>([]);
  const poiAutosaveDebounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchBlurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didInitialFitRef = useRef(false);
  const searchFitSignatureRef = useRef('');
  useEffect(() => { didInitialFitRef.current = false; }, [tourId]);
  const isAutoSaveRunningRef = useRef(false);
  const wasEditModeRef = useRef(false);
  const renameDebounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overlayTracksViewChangesTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The keyboard lies over the map, so the search has to know how much it covers.
  const keyboardHeight = useKeyboardHeight();

  // The keyboard would otherwise stay open and cover the details of the selected point.
  const leaveSearch = useCallback(() => {
    if (searchBlurTimeoutRef.current) {
      clearTimeout(searchBlurTimeoutRef.current);
      searchBlurTimeoutRef.current = null;
    }
    setIsSearchFocused(false);
    if (Platform.OS !== 'web') Keyboard.dismiss();
  }, []);

  useEffect(() => {
    if (!tourId) {
      return;
    }

    hasAppliedAutoStartEditModeRef.current = false;
    setHasInitialized(false);
    setBlockingErrorCode(null);
    setLastSaveErrorCode(null);
    setSaveStatus('idle');
    setRouteSaveError(null);
    setIsEditMode(false);
    setUndoStack([]);
    setSelectedExternalPlace(null);
    setRemoteSearchResults([]);
    setRemoteSearchError(null);
    setIsRemoteSearchLoading(false);
    activeSaveRequestIdRef.current = 0;
    queuedPoiIdsRef.current = null;
    latestDraftPoiIdsRef.current = [];
    isAutoSaveRunningRef.current = false;
    if (poiAutosaveDebounceTimeoutRef.current) {
      clearTimeout(poiAutosaveDebounceTimeoutRef.current);
      poiAutosaveDebounceTimeoutRef.current = null;
    }
    if (renameDebounceTimeoutRef.current) {
      clearTimeout(renameDebounceTimeoutRef.current);
      renameDebounceTimeoutRef.current = null;
    }
    if (searchBlurTimeoutRef.current) {
      clearTimeout(searchBlurTimeoutRef.current);
      searchBlurTimeoutRef.current = null;
    }
  }, [tourId]);

  useEffect(() => {
    return () => {
      if (searchBlurTimeoutRef.current) {
        clearTimeout(searchBlurTimeoutRef.current);
        searchBlurTimeoutRef.current = null;
      }
    };
  }, []);

  const originalPoiIds = useMemo(() => derivePoiSequence(data?.path ?? []), [data?.path]);

  useEffect(() => {
    if (!data || hasInitialized) {
      return;
    }

    // Skip placeholder tour detail state (cached tour with empty path) while
    // the real tour detail request is still in flight.
    if (isFetching && originalPoiIds.length === 0) {
      return;
    }

    setDraftPoiIds(originalPoiIds);
    setLastPersistedPoiIds(originalPoiIds);
    setLivePathEntries(data.path ?? []);
    setLiveTourMetrics(createLiveTourMetrics(data.tour));
    setHasInitialized(true);
  }, [data, hasInitialized, isFetching, originalPoiIds]);

  useEffect(() => {
    if (!data || isEditMode) {
      return;
    }

    setTourNameDraft(editableTourName(data.tour.name));
  }, [data, isEditMode]);

  const allMapItems = useMemo<TourMapItem[]>(() => {
    const itemsById = new Map<string, TourMapItem>();

    for (const stamp of mapData?.stamps ?? []) {
      const coordinate = extractCoordinate(stamp);
      if (!coordinate) {
        continue;
      }

      const markerLabel = cleanText(stamp.number) || '--';
      itemsById.set(stamp.ID.toLowerCase(), {
        ID: stamp.ID,
        name: cleanText(stamp.name) || stamp.ID,
        typeLabel: stamp.kind === 'visited-stamp' ? 'Besucht' : 'Unbesucht',
        markerLabel,
        stampType: isSpecialStamp(stamp) ? 'special' : 'regular',
        stampNumber: extractStampToken(markerLabel) || undefined,
        kind: stamp.kind,
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        description: cleanText(stamp.description),
        activeNotices: stamp.activeNotices,
        imageUrl: cleanText(stamp.heroImageUrl || stamp.image),
      });
    }

    for (const parkingSpot of mapData?.parkingSpots ?? []) {
      const coordinate = extractCoordinate(parkingSpot);
      if (!coordinate) {
        continue;
      }

      itemsById.set(parkingSpot.ID.toLowerCase(), {
        ID: parkingSpot.ID,
        name: cleanText(parkingSpot.name) || 'Parkplatz',
        typeLabel: 'Parkplatz',
        markerLabel: 'P',
        kind: 'parking',
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        description: cleanText(parkingSpot.description),
        imageUrl: cleanText(parkingSpot.image),
      });
    }

    return Array.from(itemsById.values());
  }, [mapData?.parkingSpots, mapData?.stamps]);

  const startPin = isStartPin(draftPoiIds[0]) ? draftPoiIds[0] : null;
  const startPinItem = useMemo<TourMapItem | null>(() => {
    const coordinate = startPin && startPinCoordinate(startPin);
    return coordinate
      ? { ID: startPin, name: START_PIN_NAME, typeLabel: 'Frei gewählter Punkt', markerLabel: '', kind: 'pin', ...coordinate }
      : null;
  }, [startPin]);
  const mapItemById = useMemo(() => {
    const nextMap = new Map<string, TourMapItem>();
    for (const item of startPinItem ? [...allMapItems, startPinItem] : allMapItems) {
      nextMap.set(item.ID.toLowerCase(), item);
    }

    return nextMap;
  }, [allMapItems, startPinItem]);

  const draftPoiStats = useMemo(() => {
    const positionsById = new Map<string, number[]>();
    draftPoiIds.forEach((poiId, index) => {
      const normalizedId = poiId.toLowerCase();
      const positions = positionsById.get(normalizedId) ?? [];
      positions.push(index + 1);
      positionsById.set(normalizedId, positions);
    });

    return { positionsById };
  }, [draftPoiIds]);

  const selectedMapItem = useMemo(() => {
    if (!selectedMapItemId) {
      return null;
    }

    return mapItemById.get(selectedMapItemId.toLowerCase()) ?? null;
  }, [mapItemById, selectedMapItemId]);
  const normalizedSelectedMapItemId = useMemo(
    () => selectedMapItemId?.toLowerCase() ?? null,
    [selectedMapItemId]
  );

  const mapItemsForRendering = useMemo(() => {
    const search = normalizeSearchValue(poiSearchQuery.trim());
    if (!isSearchFocused || !search) return allMapItems;

    // Keep route context while making matching destinations individually visible.
    return allMapItems.filter((item) =>
      draftPoiStats.positionsById.has(item.ID.toLowerCase()) || rankSearchItem(item, search) !== null
    );
  }, [allMapItems, draftPoiStats.positionsById, isSearchFocused, poiSearchQuery]);

  const markerRenderStates = useMemo(
    () =>
      (startPinItem ? [...mapItemsForRendering, startPinItem] : mapItemsForRendering)
        .map((item) => deriveMarkerRenderState(item, draftPoiStats.positionsById)),
    [draftPoiStats.positionsById, mapItemsForRendering, startPinItem]
  );
  const overlayRenderSignature = useMemo(
    () =>
      markerRenderStates
        .filter((state) => state.overlayKind !== 'none')
        .map((state) => `${state.id}:${state.overlayKind}:${state.routeOrderLabel ?? ''}`)
        .join('|'),
    [markerRenderStates]
  );

  const routeSegments = useMemo(
    () => buildTourRouteSegments(livePathEntries, draftPoiIds),
    [livePathEntries, draftPoiIds]
  );
  const routeCoordinates = useMemo(() => routeSegments.flatMap((segment) => segment.coordinates), [routeSegments]);
  const mapScheme = useMapScheme();
  const routeColors = TOUR_ROUTE_COLORS[mapScheme];
  const { arrows: routeDirectionArrows, hasSharedSections } =
    useRouteDirectionArrows(routeSegments, arrowLatitudeDelta, routeMapHeight);
  const stopCoordinates = useMemo(
    () =>
      draftPoiIds
        .map((poiId) => mapItemById.get(poiId.toLowerCase()))
        .filter((item): item is TourMapItem => Boolean(item))
        .map((item) => ({ latitude: item.latitude, longitude: item.longitude })),
    [draftPoiIds, mapItemById]
  );

  useEffect(() => {
    if (overlayTracksViewChangesTimeoutRef.current) {
      clearTimeout(overlayTracksViewChangesTimeoutRef.current);
    }

    setTracksOverlayViewChanges(true);
    overlayTracksViewChangesTimeoutRef.current = setTimeout(() => {
      setTracksOverlayViewChanges(false);
      overlayTracksViewChangesTimeoutRef.current = null;
    }, MARKER_OVERLAY_TRACKS_VIEW_CHANGES_MS);

    return () => {
      if (overlayTracksViewChangesTimeoutRef.current) {
        clearTimeout(overlayTracksViewChangesTimeoutRef.current);
        overlayTracksViewChangesTimeoutRef.current = null;
      }
    };
  }, [normalizedSelectedMapItemId, overlayRenderSignature]);

  const hasPendingChanges = useMemo(
    () => !arraysEqual(draftPoiIds, lastPersistedPoiIds),
    [draftPoiIds, lastPersistedPoiIds]
  );

  useEffect(() => {
    latestDraftPoiIdsRef.current = draftPoiIds;
  }, [draftPoiIds]);

  useEffect(() => {
    lastPersistedPoiIdsRef.current = lastPersistedPoiIds;
  }, [lastPersistedPoiIds]);

  useEffect(() => {
    if (!hasInitialized || !data || isEditMode) {
      return;
    }

    if (saveStatus === 'saving' || saveStatus === 'pending' || hasPendingChanges) {
      return;
    }

    setLiveTourMetrics(createLiveTourMetrics(data.tour));
    setLivePathEntries(data.path ?? []);
    if (!arraysEqual(draftPoiIds, originalPoiIds)) {
      setDraftPoiIds(originalPoiIds);
    }
    if (!arraysEqual(lastPersistedPoiIds, originalPoiIds)) {
      setLastPersistedPoiIds(originalPoiIds);
    }
  }, [data, draftPoiIds, hasInitialized, hasPendingChanges, isEditMode, lastPersistedPoiIds, originalPoiIds, saveStatus]);

  const normalizedTourOwnerId = normalizeUserId(data?.tour.createdBy);
  const ownershipResolved = Boolean(normalizedCurrentUserId && normalizedTourOwnerId);
  const canEnterEditMode = ownershipResolved && normalizedTourOwnerId === normalizedCurrentUserId;
  const editingBlocked =
    !isEditMode ||
    !canPerformWrites ||
    blockingErrorCode === 403 ||
    blockingErrorCode === 404;
  // The route geometry only arrives with the autosave response, so mark the
  // drawn route as outdated from the moment the stop list changes.
  const didRouteSaveFailForDraft =
    routeSaveError !== null && arraysEqual(routeSaveError.poiIds, draftPoiIds);
  const isRouteUpdating =
    !editingBlocked &&
    draftPoiIds.length >= 2 &&
    (updateTourMutation.isPending || (hasPendingChanges && !didRouteSaveFailForDraft));

  useEffect(() => {
    routeSyncStateRef.current = didRouteSaveFailForDraft ? 'error' : hasPendingChanges ? 'pending' : 'clean';
  }, [didRouteSaveFailForDraft, hasPendingChanges]);

  // An error belongs to the list that failed. Any later change of the stops,
  // including going back to the saved list, starts fresh, so re-adding the
  // same stop is saved again instead of being suppressed as "already failed".
  useEffect(() => {
    if (routeSaveError && !arraysEqual(routeSaveError.poiIds, draftPoiIds)) {
      setRouteSaveError(null);
      setLastSaveErrorCode(null);
    }
  }, [draftPoiIds, routeSaveError]);
  const selectedItemInTourCount = selectedMapItem
    ? (draftPoiStats.positionsById.get(selectedMapItem.ID.toLowerCase()) ?? []).length
    : 0;
  const selectedItemVisitOptions = useMemo(() => {
    if (!selectedMapItem) {
      return [] as { draftIndex: number; orderLabel: string }[];
    }

    const normalizedSelectedId = selectedMapItem.ID.toLowerCase();
    const options: { draftIndex: number; orderLabel: string }[] = [];

    draftPoiIds.forEach((poiId, index) => {
      if (poiId.toLowerCase() !== normalizedSelectedId) {
        return;
      }

      options.push({
        draftIndex: index,
        orderLabel: formatRouteOrder(index + 1),
      });
    });

    return options;
  }, [draftPoiIds, selectedMapItem]);
  const selectedRouteOrderLabel = useMemo(() => {
    if (!selectedMapItem) {
      return null;
    }

    const positions = draftPoiStats.positionsById.get(selectedMapItem.ID.toLowerCase()) ?? [];
    if (positions.length === 0) {
      return null;
    }

    return resolveRouteOrderLabel(positions);
  }, [draftPoiStats.positionsById, selectedMapItem]);
  const selectedMapItemImageSource = useMemo<ExpoImageSource | null>(
    () => {
      const imageUrl = selectedMapItem?.imageUrl;
      return resolveMapItemImageSource(imageUrl && (offlineUri(imageUrl) ?? imageUrl), accessToken);
    },
    [accessToken, offlineUri, selectedMapItem?.imageUrl]
  );
  const routeLegMetricsByArrivalIndex = useMemo(
    () => buildLegMetricsByArrivalIndex(draftPoiIds, livePathEntries),
    [draftPoiIds, livePathEntries]
  );
  useEffect(() => {
    if (isEditMode && selectedItemVisitOptions.length > 1) {
      return;
    }

    setIsRemoveVisitDialogOpen(false);
  }, [isEditMode, selectedItemVisitOptions.length]);

  const draftCoordinates = useMemo(
    () => draftPoiIds.map((poiId) => mapItemById.get(poiId.toLowerCase()) ?? null),
    [draftPoiIds, mapItemById]
  );
  const isLoop = isRoundTrip(draftPoiIds);
  const suggestedTourName = useMemo(() => suggestTourName(draftPoiIds, draftCoordinates), [draftCoordinates, draftPoiIds]);
  // Continue from the last stop; a round trip continues before its return.
  const lastDraftStop = draftCoordinates[draftCoordinates.length - (isLoop ? 2 : 1)] ?? null;
  const isEmptyDraft = draftPoiIds.length === 0;
  // An empty tour offers starting points, parking included, around the visible map centre.
  const suggestionAnchor = selectedExternalPlace ?? (isEmptyDraft ? mapCenter : lastDraftStop);
  const nearbyStamps = useMemo(
    () => suggestionAnchor
      ? nearestStops(
          allMapItems.filter((item) =>
            (item.kind === 'open-stamp' || (isEmptyDraft && item.kind === 'parking')) &&
            parseActiveNotices(item.activeNotices).length === 0),
          suggestionAnchor,
          draftPoiIds
        )
      : [],
    [allMapItems, draftPoiIds, isEmptyDraft, suggestionAnchor]
  );
  const selectedInsertion = useMemo(
    () => selectedMapItem ? planTourInsertion(draftPoiIds, draftCoordinates, selectedMapItem) : null,
    [draftCoordinates, draftPoiIds, selectedMapItem]
  );

  const resetDraftToPersistedState = useCallback(() => {
    queuedPoiIdsRef.current = null;
    isAutoSaveRunningRef.current = false;
    if (poiAutosaveDebounceTimeoutRef.current) {
      clearTimeout(poiAutosaveDebounceTimeoutRef.current);
      poiAutosaveDebounceTimeoutRef.current = null;
    }
    setDraftPoiIds(lastPersistedPoiIds);
    setUndoStack([]);
    setLastSaveErrorCode(null);
    setRouteSaveError(null);
    setSaveStatus('idle');

    if (data?.tour) {
      setLivePathEntries(data.path ?? []);
      setLiveTourMetrics(createLiveTourMetrics(data.tour));
    }
  }, [data?.path, data?.tour, lastPersistedPoiIds]);
  const handleEnterEditMode = useCallback(() => {
    if (!canEnterEditMode || isEditMode) {
      return;
    }

    if (!canPerformWrites) {
      showMessage('Offline', 'Touren können nur online bearbeitet werden.');
      return;
    }

    setDraftPoiIds(lastPersistedPoiIds);
    setTourNameDraft(editableTourName(data?.tour.name));
    setLastSaveErrorCode(null);
    setRouteSaveError(null);
    setSaveStatus('idle');
    offeredParkingStartsRef.current.clear();
    setIsEditMode(true);
  }, [canEnterEditMode, canPerformWrites, data?.tour.name, isEditMode, lastPersistedPoiIds]);
  useEffect(() => {
    if (hasAppliedAutoStartEditModeRef.current) {
      return;
    }

    if (!shouldStartInEditMode) {
      hasAppliedAutoStartEditModeRef.current = true;
      return;
    }

    if (!hasInitialized) {
      return;
    }

    if (!canEnterEditMode) {
      // Without a known owner nobody may edit, so only wait for the signed-in user.
      if (normalizedCurrentUserId) {
        hasAppliedAutoStartEditModeRef.current = true;
        router.setParams({ edit: '0' });
      }
      return;
    }

    handleEnterEditMode();
    hasAppliedAutoStartEditModeRef.current = true;
    if (!canPerformWrites && !isUnfinishedNewTour) router.setParams({ edit: '0' });
  }, [canEnterEditMode, canPerformWrites, handleEnterEditMode, hasInitialized, isUnfinishedNewTour, normalizedCurrentUserId, router, shouldStartInEditMode]);
  const exitEditMode = useCallback(() => {
    router.setParams({ edit: '0' });
    clearNewTourDraft(tourId);
    setIsUnfinishedNewTour(false);
    setTourNameDraft(editableTourName(data?.tour.name));
    setRouteSaveError(null);
    setLastSaveErrorCode(null);
    setIsEditMode(false);
  }, [data?.tour.name, router, tourId]);
  useEffect(() => {
    const wasEditMode = wasEditModeRef.current;
    wasEditModeRef.current = isEditMode;
    if (!wasEditMode || isEditMode) {
      return;
    }

    void refetch();
  }, [isEditMode, refetch]);
  const disableLeaveGuard = usePreventRemove(isUnfinishedNewTour || (isEditMode && hasPendingChanges && !updateTourMutation.isPending), ({ repeat }) => {
    if (isUnfinishedNewTour) {
      requestDiscardNewTour(repeat);
      return;
    }

    confirmAction({
      title: 'Ungespeicherte Änderungen',
      message: 'Du hast ungespeicherte Änderungen an der Tour. Ohne Speichern verwerfen?',
      confirmText: 'Verwerfen',
      cancelText: 'Weiter bearbeiten',
      destructive: true,
      onConfirm: repeat,
    });
  });
  const navigateBackToTours = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace('/(tabs)/tours' as never);
  }, [router]);
  const isDiscardingNewTourRef = useRef(false);
  const queuedDiscardLeaveRef = useRef<(() => void) | null>(null);
  const [isDiscardQueued, setIsDiscardQueued] = useState(false);
  const isTourSavePending = updateTourMutation.isPending || updateTourNameMutation.isPending;
  const newTourHasContent =
    draftPoiIds.length > 0 ||
    lastPersistedPoiIds.length > 0 ||
    !['', NEW_TOUR_DEFAULT_NAME].includes(tourNameDraft.trim());
  const requestDiscardNewTour = useCallback(
    (leave: () => void) => {
      // "Fertig" is already queued behind a running save; it wins over a later cancel.
      if (isDiscardingNewTourRef.current || deleteTourMutation.isPending || finishRequested) {
        return;
      }

      // Tapping cancel blurs the name field and starts its autosave; discard once it settles.
      if (isTourSavePending) {
        queuedDiscardLeaveRef.current = leave;
        setIsDiscardQueued(true);
        return;
      }

      const leaveWithoutSaving = () => {
        isDiscardingNewTourRef.current = true;
        clearNewTourDraft(tourId);
        resetDraftToPersistedState();
        if (renameDebounceTimeoutRef.current) {
          clearTimeout(renameDebounceTimeoutRef.current);
          renameDebounceTimeoutRef.current = null;
        }
        disableLeaveGuard();
        leave();
      };

      if (!canPerformWrites) {
        confirmAction({
          title: 'Offline',
          message: 'Die neue Tour kann nur online verworfen werden. Sie bleibt in deinen Touren, bis du sie dort löschst.',
          confirmText: 'Trotzdem verlassen',
          cancelText: 'Weiter bearbeiten',
          onConfirm: leaveWithoutSaving,
        });
        return;
      }

      const discard = () => {
        leaveWithoutSaving();

        void deleteTourMutation.mutateAsync().catch((nextError) => {
          if (nextError instanceof HttpStatusError && nextError.status === 404) {
            return;
          }

          void triggerHaptic('error');
          showMessage(
            'Tour konnte nicht verworfen werden',
            nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
          );
        });
      };

      if (!newTourHasContent) {
        discard();
        return;
      }

      confirmAction({
        title: 'Neue Tour verwerfen?',
        message: 'Die Tour ist noch nicht fertig und wird mit allen Orten gelöscht.',
        confirmText: 'Verwerfen',
        cancelText: 'Weiter bearbeiten',
        destructive: true,
        onConfirm: discard,
      });
    },
    [
      canPerformWrites,
      deleteTourMutation,
      disableLeaveGuard,
      finishRequested,
      isTourSavePending,
      newTourHasContent,
      resetDraftToPersistedState,
      tourId,
    ]
  );
  useEffect(() => {
    if (!isDiscardQueued || isTourSavePending) {
      return;
    }

    setIsDiscardQueued(false);
    const leave = queuedDiscardLeaveRef.current;
    queuedDiscardLeaveRef.current = null;
    if (leave) {
      requestDiscardNewTour(leave);
    }
  }, [isDiscardQueued, isTourSavePending, requestDiscardNewTour]);
  const handleBackPress = useCallback(() => {
    // Also while the tour is still loading, before the editor has opened.
    if (isUnfinishedNewTour) {
      requestDiscardNewTour(navigateBackToTours);
      return;
    }

    if (updateTourMutation.isPending || updateTourNameMutation.isPending) {
      return;
    }

    if (!isEditMode) {
      navigateBackToTours();
      return;
    }

    if (!hasPendingChanges) {
      navigateBackToTours();
      return;
    }

    confirmAction({
      title: 'Ungespeicherte Änderungen',
      message: 'Du hast ungespeicherte Änderungen an der Tour. Ohne Speichern verwerfen?',
      confirmText: 'Verwerfen',
      cancelText: 'Weiter bearbeiten',
      destructive: true,
      onConfirm: () => {
        resetDraftToPersistedState();
        exitEditMode();
        disableLeaveGuard();
        navigateBackToTours();
      },
    });
  }, [
    disableLeaveGuard,
    exitEditMode,
    hasPendingChanges,
    isEditMode,
    isUnfinishedNewTour,
    navigateBackToTours,
    requestDiscardNewTour,
    resetDraftToPersistedState,
    updateTourMutation.isPending,
    updateTourNameMutation.isPending,
  ]);
  useEffect(() => {
    if (!isEditMode || canEnterEditMode) {
      return;
    }

    resetDraftToPersistedState();
    setIsEditMode(false);
  }, [canEnterEditMode, isEditMode, resetDraftToPersistedState]);
  const localSearchResults = useMemo<SearchCandidate[]>(() => {
    if (!isSearchFocused || allMapItems.length === 0) {
      return [];
    }

    const normalizedQuery = normalizeSearchValue(poiSearchQuery);
    if (!normalizedQuery) {
      return [];
    }

    return allMapItems
      .map((item, originalIndex) => {
        const rank = rankSearchItem(item, normalizedQuery);
        if (!rank) {
          return null;
        }

        return {
          item,
          originalIndex,
          rank,
          distanceKm: straightLineKm(mapCenter, {
            latitude: item.latitude,
            longitude: item.longitude,
          }),
        };
      })
      .filter(
        (
          entry
        ): entry is { item: TourMapItem; originalIndex: number; rank: SearchResultRank; distanceKm: number } =>
          entry !== null
      )
      .sort((left, right) => {
        if (left.rank.matchTier !== right.rank.matchTier) {
          return left.rank.matchTier - right.rank.matchTier;
        }

        if (left.rank.matchIndex !== right.rank.matchIndex) {
          return left.rank.matchIndex - right.rank.matchIndex;
        }

        if (left.rank.numberDelta !== right.rank.numberDelta) {
          return left.rank.numberDelta - right.rank.numberDelta;
        }

        if (left.rank.nameLength !== right.rank.nameLength) {
          return left.rank.nameLength - right.rank.nameLength;
        }

        if (left.distanceKm !== right.distanceKm) {
          return left.distanceKm - right.distanceKm;
        }

        if (left.originalIndex !== right.originalIndex) {
          return left.originalIndex - right.originalIndex;
        }

        return left.item.name.localeCompare(right.item.name, 'de');
      })
      .slice(0, SEARCH_RESULT_LIMIT)
      .map((entry) => ({
        ...entry.item,
        distanceKm: entry.distanceKm,
      }));
  }, [allMapItems, isSearchFocused, mapCenter, poiSearchQuery]);
  const normalizedSearchQuery = useMemo(
    () => normalizeSearchValue(poiSearchQuery),
    [poiSearchQuery]
  );

  useEffect(() => {
    if (!isSearchFocused) {
      setRemoteSearchResults([]);
      setRemoteSearchError(null);
      setIsRemoteSearchLoading(false);
      return;
    }

    if (normalizedSearchQuery.length < 3 || !accessToken || isOffline) {
      setRemoteSearchResults([]);
      setRemoteSearchError(null);
      setIsRemoteSearchLoading(false);
      return;
    }

    let isCancelled = false;
    setIsRemoteSearchLoading(true);
    setRemoteSearchError(null);

    const timeoutId = setTimeout(() => {
      void (async () => {
        try {
          const places = await searchPlacesByName(accessToken, {
            query: poiSearchQuery,
            latitude: mapCenter.latitude,
            longitude: mapCenter.longitude,
            limit: SEARCH_RESULT_LIMIT,
          });
          if (isCancelled) {
            return;
          }

          const withDistance = places.map((place) => ({
            ...place,
            distanceKm: straightLineKm(mapCenter, {
              latitude: place.latitude,
              longitude: place.longitude,
            }),
          }));
          setRemoteSearchResults(withDistance);
          setRemoteSearchError(null);
        } catch (nextError) {
          if (isCancelled) {
            return;
          }

          if (isOffline || isNetworkUnavailableError(nextError) || nextError instanceof TypeError) {
            setRemoteSearchResults([]);
            setRemoteSearchError(null);
            return;
          }

          if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
            await logout();
            return;
          }

          setRemoteSearchResults([]);
          setRemoteSearchError('Orte konnten nicht geladen werden.');
        } finally {
          if (!isCancelled) {
            setIsRemoteSearchLoading(false);
          }
        }
      })();
    }, REMOTE_SEARCH_DEBOUNCE_MS);

    return () => {
      isCancelled = true;
      clearTimeout(timeoutId);
    };
  }, [accessToken, isOffline, isSearchFocused, logout, mapCenter, normalizedSearchQuery, poiSearchQuery]);

  useEffect(() => {
    // Fit once; later changes preserve the user's map position.
    if (!isMapReady || !routeMapHeight || !hasInitialized || !allMapItems.length || didInitialFitRef.current) return;

    const coordinatesToFit =
      routeCoordinates.length > 0 || stopCoordinates.length > 0
        ? [...routeCoordinates, ...stopCoordinates]
        : allMapItems
            .slice(0, 16)
            .map((item) => ({ latitude: item.latitude, longitude: item.longitude }));

    if (coordinatesToFit.length === 0 || !mapRef.current) {
      return;
    }

    didInitialFitRef.current = true;
    if (coordinatesToFit.length === 1) {
      const coordinate = coordinatesToFit[0];
      const nextRegion: Region = {
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        latitudeDelta: Math.min(regionRef.current.latitudeDelta, FOCUS_TARGET_DELTA),
        longitudeDelta: Math.min(regionRef.current.longitudeDelta, FOCUS_TARGET_DELTA),
      };
      regionRef.current = nextRegion;
      setMapCenter({ latitude: nextRegion.latitude, longitude: nextRegion.longitude });
      mapRef.current.animateToRegion(nextRegion, 240);
      return;
    }

    mapRef.current.fitToCoordinates(coordinatesToFit, {
      // Native maps add the padding to their permanent mapPadding.
      edgePadding: { ...MAP_EDGE_PADDING, bottom: Platform.OS === 'web' ? Math.min(350, Math.round(routeMapHeight * 0.52)) + 24 : 24 },
      animated: true,
    });
  }, [allMapItems, hasInitialized, isMapReady, routeCoordinates, routeMapHeight, stopCoordinates]);

  useEffect(() => {
    if (!isMapReady || !isSearchFocused || !poiSearchQuery.trim() || mapItemsForRendering.length < 2) {
      searchFitSignatureRef.current = '';
      return;
    }
    const coordinates = mapItemsForRendering.map(({ latitude, longitude }) => ({ latitude, longitude }));
    // A long result list would leave no room and zoom far out, so it may cover some matches.
    // Google Maps rejects padding without room.
    const paddingRoom = Platform.OS === 'web' ? Infinity : Math.max(0, routeMapHeight - 200);
    const signature = `${poiSearchQuery}:${keyboardHeight}:${paddingRoom}:${coordinates.map((point) => `${point.latitude},${point.longitude}`).join('|')}`;
    if (searchFitSignatureRef.current === signature) return;

    const timeout = setTimeout(() => {
      if (!mapRef.current) return;
      searchFitSignatureRef.current = signature;
      // The keyboard covers the map, so keep the matches above it.
      const bottom = Math.min(keyboardHeight + 64, paddingRoom);
      const top = Math.min(SEARCH_RESULTS_TOP + 56, paddingRoom - bottom);
      mapRef.current.fitToCoordinates(coordinates, {
        edgePadding: { top, right: 80, bottom, left: 48 },
        animated: true,
      });
    }, 180);
    return () => clearTimeout(timeout);
  }, [isMapReady, isSearchFocused, keyboardHeight, mapItemsForRendering, poiSearchQuery, routeMapHeight]);

  const showWholeRoute = useCallback(() => {
    const coordinates = [...routeCoordinates, ...stopCoordinates];
    if (coordinates.length < 2) return;
    mapRef.current?.fitToCoordinates(coordinates, {
      // Native maps add the padding to their permanent mapPadding.
      edgePadding: {
        top: SEARCH_RESULTS_TOP + 56, right: 72, left: 40,
        bottom: Platform.OS === 'web' ? Math.min(350, Math.round(routeMapHeight * 0.52)) + 24 : 24,
      },
      animated: true,
    });
  }, [routeCoordinates, routeMapHeight, stopCoordinates]);

  const handleZoomBy = useCallback((factor: number) => {
    void triggerHaptic('mapControl');
    const map = mapRef.current;
    if (!map) {
      return;
    }

    void (async () => {
      try {
        const camera = await map.getCamera();
        if (typeof camera.zoom === 'number' && Number.isFinite(camera.zoom)) {
          const zoomDelta = -Math.log2(Math.max(0.000001, factor));
          const nextZoom = Math.max(CAMERA_MIN_ZOOM, Math.min(CAMERA_MAX_ZOOM, camera.zoom + zoomDelta));
          map.animateCamera(
            {
              center: camera.center,
              zoom: nextZoom,
            },
            { duration: 180 }
          );
          return;
        }
      } catch {
        // Fall back to region animation when camera zoom is unavailable.
      }

      const nextRegion: Region = {
        ...regionRef.current,
        latitudeDelta: clampDelta(regionRef.current.latitudeDelta * factor),
        longitudeDelta: clampDelta(regionRef.current.longitudeDelta * factor),
      };

      regionRef.current = nextRegion;
      setMapCenter({ latitude: nextRegion.latitude, longitude: nextRegion.longitude });
      map.animateToRegion(nextRegion, 180);
    })();
  }, []);

  const moveMapTo = useCallback((coordinate: Coordinate, zoomIn: boolean) => {
    const latitudeDelta = zoomIn ? Math.min(regionRef.current.latitudeDelta, FOCUS_TARGET_DELTA) : regionRef.current.latitudeDelta;
    // Native maps centre above their mapPadding; the web map needs the sheet's share.
    const sheetShare = Platform.OS === 'web' && routeMapHeight ? Math.min(350, routeMapHeight * 0.52) / routeMapHeight : 0;
    const nextRegion: Region = {
      latitude: coordinate.latitude - latitudeDelta * sheetShare / 2,
      longitude: coordinate.longitude,
      latitudeDelta,
      longitudeDelta: zoomIn ? Math.min(regionRef.current.longitudeDelta, FOCUS_TARGET_DELTA) : regionRef.current.longitudeDelta,
    };
    regionRef.current = nextRegion;
    setMapCenter({ latitude: coordinate.latitude, longitude: coordinate.longitude });
    mapRef.current?.animateToRegion(nextRegion, 220);
  }, [routeMapHeight]);

  const focusMapItemOnMap = useCallback((item: TourMapItem, options?: { fromMap?: boolean }) => {
    setSelectedMapItemId(item.ID);
    setSelectedExternalPlace(null);
    setPoiSearchQuery('');
    leaveSearch();
    if (options?.fromMap) {
      const { latitude, latitudeDelta } = regionRef.current;
      const share = (latitude + latitudeDelta / 2 - item.latitude) / latitudeDelta;
      // Keep the surroundings in place unless the selection card would cover the marker.
      if (latitudeDelta <= OVERVIEW_DELTA) {
        if (share > SELECTION_CARD_SHARE) moveMapTo(item, false);
        return;
      }
    }
    moveMapTo(item, true);
  }, [leaveSearch, moveMapTo]);

  const focusExternalPlaceOnMap = useCallback((place: ExternalPlaceSearchCandidate) => {
    setSelectedMapItemId(null);
    setSelectedExternalPlace(place);
    setPoiSearchQuery('');
    leaveSearch();
    moveMapTo(place, true);
  }, [leaveSearch, moveMapTo]);

  const openExternalPlaceInGoogleMaps = useCallback(async () => {
    if (!selectedExternalPlace) {
      return;
    }

    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${selectedExternalPlace.latitude},${selectedExternalPlace.longitude}`
    )}`;

    try {
      await Linking.openURL(url);
    } catch (nextError) {
      showMessage(
        'Google Maps konnte nicht geöffnet werden',
        nextError instanceof Error ? nextError.message : 'Unknown error'
      );
    }
  }, [selectedExternalPlace]);

  const performSave = useCallback(
    async function saveDraft(poiIds: string[], options?: { manual?: boolean }) {
      if (editingBlocked) {
        return false;
      }

      if (poiIds.length < 2) {
        if (options?.manual) {
          showMessage(
            'Zu wenige Punkte',
            'Mindestens zwei Punkte benötigt (Start und Ziel), bevor gespeichert werden kann.'
          );
        }
        return false;
      }

      setSaveStatus('saving');
      setLastSaveErrorCode(null);

      try {
        requireOnlineForWrite(canPerformWrites, 'Tour kann nur online gespeichert werden.');
        const response = await updateTourMutateAsync({ poiIds });
        setRouteSaveError(null);
        const draftChangedSinceRequest = !arraysEqual(latestDraftPoiIdsRef.current, poiIds);
        if (!draftChangedSinceRequest) {
          setLivePathEntries(response.path ?? []);
        }
        setLiveTourMetrics((current) =>
          updateMetricsFromResponse(
            current || createEmptyLiveTourMetrics(),
            response
          )
        );
        setLastPersistedPoiIds(poiIds);
        if (draftChangedSinceRequest) {
          setSaveStatus('pending');
        } else {
          setSaveStatus('saved');
        }
        setLastSaveErrorCode(null);
        const refreshed = await refetch();
        if (refreshed.data?.tour) {
          setLiveTourMetrics(createLiveTourMetrics(refreshed.data.tour));
          if (arraysEqual(latestDraftPoiIdsRef.current, poiIds)) {
            setLivePathEntries(refreshed.data.path ?? []);
          }
          if (!isEditMode) {
            const refreshedPoiIds = derivePoiSequence(refreshed.data.path ?? []);
            setDraftPoiIds(refreshedPoiIds);
            setLastPersistedPoiIds(refreshedPoiIds);
          }
        }
        return true;
      } catch (nextError) {
        setSaveStatus('error');
        const failRouteSave = (message: string) => {
          setRouteSaveError({ poiIds, message });
          return false;
        };

        if (isNetworkUnavailableError(nextError)) {
          return failRouteSave(nextError.message);
        }

        if (nextError instanceof HttpStatusError) {
          if (nextError.status === 403) {
            setBlockingErrorCode(403);
            setLastSaveErrorCode(403);
            return failRouteSave('Bearbeitung gesperrt');
          }

          if (nextError.status === 404) {
            setBlockingErrorCode(404);
            setLastSaveErrorCode(404);
            return failRouteSave('Tour nicht mehr vorhanden');
          }

          if (nextError.status === 422) {
            // The stops are fine when only the start cannot be reached, so say what to change.
            const isStartUnreachable = isStartPin(poiIds[0]) && nextError.body.includes('TOUR_START_UNREACHABLE');
            if (isStartUnreachable) return failRouteSave(START_UNREACHABLE);
            setLastSaveErrorCode(422);
            return failRouteSave('Route unvollständig berechenbar');
          }

          if (nextError.status >= 500 && isStartPin(poiIds[0])) {
            return failRouteSave('Der Weg von deiner Stecknadel lässt sich gerade nicht berechnen. Versuche es später noch einmal.');
          }

          return failRouteSave(getReadableHttpErrorMessage(nextError) || 'Speichern fehlgeschlagen');
        }

        return failRouteSave('Speichern fehlgeschlagen');
      }
    },
    [canPerformWrites, editingBlocked, isEditMode, refetch, updateTourMutateAsync]
  );

  const triggerAutoSave = useCallback(
    async (nextPoiIds: string[]) => {
      if (isAutoSaveRunningRef.current) {
        queuedPoiIdsRef.current = nextPoiIds;
        setSaveStatus((current) => (current === 'saving' ? current : 'pending'));
        return;
      }

      isAutoSaveRunningRef.current = true;
      let poiIdsToSave = nextPoiIds;
      let saveFailed = false;

      try {
        while (true) {
          activeSaveRequestIdRef.current += 1;
          const requestId = activeSaveRequestIdRef.current;
          const didSave = await performSave(poiIdsToSave);
          if (activeSaveRequestIdRef.current !== requestId) {
            saveFailed = !didSave;
            break;
          }

          if (!didSave) {
            // Changes made while the failed request ran would otherwise stay
            // unsaved, because the debounce already handed them to this loop.
            const latestPoiIds = latestDraftPoiIdsRef.current;
            queuedPoiIdsRef.current = null;
            if (
              latestPoiIds.length >= 2 &&
              !arraysEqual(latestPoiIds, poiIdsToSave) &&
              !arraysEqual(latestPoiIds, lastPersistedPoiIdsRef.current)
            ) {
              poiIdsToSave = latestPoiIds;
              continue;
            }

            saveFailed = true;
            break;
          }

          const queuedPoiIds = queuedPoiIdsRef.current;
          queuedPoiIdsRef.current = null;

          if (!queuedPoiIds || arraysEqual(queuedPoiIds, poiIdsToSave)) {
            break;
          }

          poiIdsToSave = queuedPoiIds;
          setSaveStatus('pending');
        }
      } finally {
        isAutoSaveRunningRef.current = false;
        if (!saveFailed) {
          queuedPoiIdsRef.current = null;
        }
      }
    },
    [performSave]
  );

  useEffect(() => {
    if (!isEditMode) {
      queuedPoiIdsRef.current = null;
      if (poiAutosaveDebounceTimeoutRef.current) {
        clearTimeout(poiAutosaveDebounceTimeoutRef.current);
        poiAutosaveDebounceTimeoutRef.current = null;
      }
      return;
    }

    if (!hasInitialized || editingBlocked) {
      return;
    }

    if (!hasPendingChanges) {
      if (poiAutosaveDebounceTimeoutRef.current) {
        clearTimeout(poiAutosaveDebounceTimeoutRef.current);
        poiAutosaveDebounceTimeoutRef.current = null;
      }
      return;
    }

    if (draftPoiIds.length < 2) {
      setLastSaveErrorCode(null);
      if (poiAutosaveDebounceTimeoutRef.current) {
        clearTimeout(poiAutosaveDebounceTimeoutRef.current);
        poiAutosaveDebounceTimeoutRef.current = null;
      }
      return;
    }

    if (poiAutosaveDebounceTimeoutRef.current) {
      clearTimeout(poiAutosaveDebounceTimeoutRef.current);
      poiAutosaveDebounceTimeoutRef.current = null;
    }

    // A failed list is only saved again after a new change or via "Fertig".
    if (didRouteSaveFailForDraft) {
      return;
    }

    poiAutosaveDebounceTimeoutRef.current = setTimeout(() => {
      poiAutosaveDebounceTimeoutRef.current = null;
      void triggerAutoSave(draftPoiIds);
    }, POI_AUTOSAVE_DEBOUNCE_MS);

    return () => {
      if (poiAutosaveDebounceTimeoutRef.current) {
        clearTimeout(poiAutosaveDebounceTimeoutRef.current);
        poiAutosaveDebounceTimeoutRef.current = null;
      }
    };
  }, [
    didRouteSaveFailForDraft,
    draftPoiIds,
    isEditMode,
    editingBlocked,
    hasInitialized,
    hasPendingChanges,
    triggerAutoSave,
  ]);

  const handleFinishEditMode = useCallback(async () => {
    if (!isEditMode || !data) return;

    if (hasPendingChanges) {
      if (!canPerformWrites) {
        showMessage('Offline', 'Tour kann nur online gespeichert werden.');
        return;
      }

      if (poiAutosaveDebounceTimeoutRef.current) {
        clearTimeout(poiAutosaveDebounceTimeoutRef.current);
        poiAutosaveDebounceTimeoutRef.current = null;
      }
      const didSave = await performSave(draftPoiIds, { manual: true });
      if (!didSave) {
        void triggerHaptic('error');
        return;
      }
    }

    // Finishing does not blur the name field, so its autosave may still be waiting.
    if (renameDebounceTimeoutRef.current) {
      clearTimeout(renameDebounceTimeoutRef.current);
      renameDebounceTimeoutRef.current = null;
    }
    const typedName = tourNameDraft.trim();
    const isUnnamed = isUnfinishedNewTour && !typedName && data.tour.name === NEW_TOUR_DEFAULT_NAME;
    const name = isUnnamed ? suggestedTourName : typedName;
    if (name && name !== data.tour.name) {
      try {
        await updateTourNameMutateAsync({ name });
      } catch (nextError) {
        // The route is saved; a failed suggestion only keeps the default name.
        if (!isUnnamed) {
          void triggerHaptic('error');
          showMessage('Name konnte nicht gespeichert werden', nextError instanceof Error ? nextError.message : 'Unbekannter Fehler');
          return;
        }
      }
    }

    if (isUnfinishedNewTour) void triggerHaptic('success');
    exitEditMode();
  }, [
    canPerformWrites,
    data,
    draftPoiIds,
    exitEditMode,
    hasPendingChanges,
    isEditMode,
    isUnfinishedNewTour,
    performSave,
    suggestedTourName,
    tourNameDraft,
    updateTourNameMutateAsync,
  ]);

  // Wait for a running save, then finish. The request stays set until everything is stored,
  // so the tour cannot be cancelled, and with it deleted, halfway.
  const isFinishingRef = useRef(false);
  useEffect(() => {
    if (!finishRequested || isFinishingRef.current || updateTourMutation.isPending || updateTourNameMutation.isPending) return;
    isFinishingRef.current = true;
    void handleFinishEditMode().finally(() => {
      isFinishingRef.current = false;
      setFinishRequested(false);
    });
  }, [finishRequested, handleFinishEditMode, updateTourMutation.isPending, updateTourNameMutation.isPending]);

  const changeStops = useCallback((nextPoiIds: string[], label: string) => {
    if (editingBlocked) return;
    setUndoStack((current) => [...current, { poiIds: draftPoiIds, label }]);
    setDraftPoiIds(nextPoiIds);
  }, [draftPoiIds, editingBlocked]);

  const undoLastChange = useCallback(() => {
    if (editingBlocked || !lastChange) return;
    setDraftPoiIds(lastChange.poiIds);
    setUndoStack((current) => current.slice(0, -1));
  }, [editingBlocked, lastChange]);

  const addStop = useCallback((item: TourMapItem, index?: number) => {
    if (editingBlocked) return;
    const target = index ?? planTourInsertion(draftPoiIds, draftCoordinates, item).index;
    const nextPoiIds = insertStop(draftPoiIds, target, item.ID);
    changeStops(nextPoiIds, `${item.name} hinzugefügt`);
    setSelectedMapItemId(null);
    setSelectedExternalPlace(null);
    void triggerHaptic('poiAdded').catch(() => {
      // Ignore non-critical haptic errors to keep add-flow robust.
    });

    const offeredParkingStarts = offeredParkingStartsRef.current;
    if (!canOfferParkingAsStart(draftCoordinates, item, target) || offeredParkingStarts.has(item.ID)) return;
    offeredParkingStarts.add(item.ID);
    confirmAction({
      title: 'Auch hier starten?',
      message: `Deine Tour endet jetzt hier: ${item.name}. Soll sie dort auch beginnen?`,
      confirmText: 'Ja',
      cancelText: 'Nein',
      onConfirm: () => {
        // Its own step, so undoing it keeps the parking spot at the end.
        setUndoStack((current) => [...current, { poiIds: nextPoiIds, label: `${item.name} als Start gesetzt` }]);
        setDraftPoiIds([item.ID, ...nextPoiIds]);
      },
    });
  }, [changeStops, draftCoordinates, draftPoiIds, editingBlocked]);

  // Suggestions and search results can lie outside the visible map.
  const addStopAndShow = useCallback((item: TourMapItem) => {
    setPoiSearchQuery('');
    leaveSearch();
    addStop(item);
    moveMapTo(item, regionRef.current.latitudeDelta > OVERVIEW_DELTA);
  }, [addStop, leaveSearch, moveMapTo]);

  const chooseStart = useCallback((id: string, name: string) => {
    setIsChoosingStart(false);
    const next = replaceStart(draftPoiIds, id, (stopId) => mapItemById.get(stopId.toLowerCase())?.kind === 'parking');
    if (arraysEqual(next, draftPoiIds)) return;
    changeStops(next, `${name} als Start gesetzt`);
    const item = startPinCoordinate(id) ?? mapItemById.get(id.toLowerCase());
    if (item) moveMapTo(item, regionRef.current.latitudeDelta > OVERVIEW_DELTA);
    void triggerHaptic('poiAdded').catch(() => {});
  }, [changeStops, draftPoiIds, mapItemById, moveMapTo]);
  const openStartPicker = useCallback(() => {
    if (editingBlocked) return;
    Keyboard.dismiss();
    setSelectedMapItemId(null);
    setSelectedExternalPlace(null);
    leaveSearch();
    setIsChoosingStart(true);
  }, [editingBlocked, leaveSearch]);

  const closeLoop = useCallback(() => {
    if (draftPoiIds.length < 2) return;
    changeStops([...draftPoiIds, draftPoiIds[0]], 'Rückweg zum Start hinzugefügt');
  }, [changeStops, draftPoiIds]);

  const closeRemoveVisitDialog = useCallback(() => {
    setIsRemoveVisitDialogOpen(false);
  }, []);

  const removePoiAtIndex = useCallback((index: number) => {
    const name = mapItemById.get(draftPoiIds[index]?.toLowerCase() ?? '')?.name ?? 'Station';
    changeStops(removeStopAt(draftPoiIds, index), `${name} entfernt`);
  }, [changeStops, draftPoiIds, mapItemById]);

  const removeSelectedPoiVisitAtIndex = useCallback(
    (draftIndex: number) => {
      removePoiAtIndex(draftIndex);
      closeRemoveVisitDialog();
    },
    [closeRemoveVisitDialog, removePoiAtIndex]
  );

  const handleRemoveSelectedPoi = useCallback(() => {
    if (editingBlocked || selectedItemVisitOptions.length === 0) {
      return;
    }

    if (selectedItemVisitOptions.length === 1) {
      removeSelectedPoiVisitAtIndex(selectedItemVisitOptions[0].draftIndex);
      return;
    }

    setIsRemoveVisitDialogOpen(true);
  }, [editingBlocked, removeSelectedPoiVisitAtIndex, selectedItemVisitOptions]);

  const openMapItemDetailPage = useCallback(
    (item: TourMapItem) => {
      if (item.kind === 'parking') {
        router.push({
          pathname: '/parking/[id]',
          params: {
            id: item.ID,
          },
        } as never);
        return;
      }

      const stampNumber = getStampNumber(item);
      if (
        item.kind === 'visited-stamp' ||
        item.kind === 'open-stamp' ||
        stampNumber
      ) {
        router.push({
          pathname: '/stamps/[id]',
          params: {
            id: item.ID,
          },
        } as never);
        return;
      }

      showMessage(
        'Keine Detailseite verfügbar',
        'Für diesen Punkt ist aktuell keine separate Detailseite vorhanden.'
      );
    },
    [router]
  );

  const openSelectedItemDetailPage = useCallback(() => {
    if (!selectedMapItem) {
      return;
    }

    openMapItemDetailPage(selectedMapItem);
  }, [openMapItemDetailPage, selectedMapItem]);

  async function handleStartNavigation(item: TourMapItem) {
    if (!item.latitude || !item.longitude) {
      showMessage('Navigation nicht möglich', 'Diese Stempelstelle hat keine Koordinaten.');
      return;
    }

    const url = buildGoogleMapsDirectionsUrl([`${item.latitude},${item.longitude}`]);
    if (!url) {
      showMessage('Navigation nicht möglich', 'Diese Stempelstelle hat keine gültige Route.');
      return;
    }

    await Linking.openURL(url);
  }

  const movePoi = useCallback((index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (!canSwapStops(draftPoiIds, index, targetIndex)) return;
    const next = [...draftPoiIds];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    changeStops(next, 'Reihenfolge geändert');
  }, [changeStops, draftPoiIds]);

  const clearRenameDebounce = useCallback(() => {
    if (!renameDebounceTimeoutRef.current) {
      return;
    }

    clearTimeout(renameDebounceTimeoutRef.current);
    renameDebounceTimeoutRef.current = null;
  }, []);

  const handleSubmitRename = useCallback(async (options?: { silent?: boolean; name?: string }) => {
    clearRenameDebounce();

    if (editingBlocked || updateTourNameMutation.isPending || !data) {
      return;
    }

    const normalizedName = (options?.name ?? tourNameDraft).trim();
    if (!normalizedName) {
      if (options?.silent) {
        setTourNameDraft(editableTourName(data.tour.name));
        return;
      }
      // Without a name so far, the suggestion simply stays.
      if (data.tour.name === NEW_TOUR_DEFAULT_NAME) return;
      showMessage('Name fehlt', 'Bitte gib einen Namen für die Tour ein.');
      return;
    }

    if (normalizedName === data.tour.name) {
      if (tourNameDraft !== normalizedName) {
        setTourNameDraft(normalizedName);
      }
      return;
    }

    try {
      requireOnlineForWrite(canPerformWrites, 'Tourname kann nur online gespeichert werden.');
      setTourNameDraft(normalizedName);
      await updateTourNameMutation.mutateAsync({ name: normalizedName });
      setSaveStatus((current) => {
        if (current === 'saving') return current;
        const routeSyncState = routeSyncStateRef.current;
        return routeSyncState === 'clean' ? 'saved' : routeSyncState;
      });
      await refetch();
    } catch (nextError) {
      if (isNetworkUnavailableError(nextError)) {
        showMessage('Offline', nextError.message);
        return;
      }

      showMessage(
        'Name konnte nicht gespeichert werden',
        nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
      );
    }
  }, [canPerformWrites, clearRenameDebounce, data, editingBlocked, refetch, tourNameDraft, updateTourNameMutation]);

  const handleTourNameChange = useCallback(
    (nextValue: string) => {
      setTourNameDraft(nextValue);

      if (!isEditMode || !data) {
        return;
      }

      if ([data.tour.name, editableTourName(data.tour.name)].includes(nextValue.trim())) {
        setSaveStatus((current) => {
          if (current !== 'pending') return current;
          const routeSyncState = routeSyncStateRef.current;
          return routeSyncState === 'clean' ? 'idle' : routeSyncState;
        });
        return;
      }

      setSaveStatus((current) => (current === 'saving' || current === 'error' ? current : 'pending'));
    },
    [data, isEditMode]
  );

  useEffect(() => {
    if (!isEditMode || editingBlocked || !data) {
      clearRenameDebounce();
      return;
    }

    const normalizedDraft = tourNameDraft.trim();
    if (!normalizedDraft || normalizedDraft === data.tour.name) {
      clearRenameDebounce();
      return;
    }

    clearRenameDebounce();
    renameDebounceTimeoutRef.current = setTimeout(() => {
      void handleSubmitRename({ silent: true });
    }, TOUR_NAME_AUTOSAVE_DEBOUNCE_MS);

    return () => {
      clearRenameDebounce();
    };
  }, [clearRenameDebounce, data, editingBlocked, handleSubmitRename, isEditMode, tourNameDraft]);

  const tourMetrics = liveTourMetrics ?? (data ? createLiveTourMetrics(data.tour) : null);
  const isLoading = Boolean(tourId) && ((isPending && !data) || (Boolean(data) && (!tourMetrics || (!hasInitialized && isFetching))));

  if (!tourId || !data || !tourMetrics || error || isLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.column}>
          <TourHeader title="Tour planen" backLabel="Zurück" onBack={handleBackPress} />
          {isLoading ? (
            <View accessibilityLabel="Tour wird geladen" style={[styles.loading, styles.mapColumn]}>
              <SkeletonBlock height={280} radius={24} width="100%" />
              <SkeletonBlock height={26} radius={12} tone="strong" width="62%" />
              <SkeletonBlock height={16} radius={8} width="44%" />
              <SkeletonBlock height={48} radius={16} width="100%" />
              <SkeletonBlock height={48} radius={16} width="100%" />
            </View>
          ) : (
            <View style={styles.centered}>
              <Text style={styles.errorTitle}>{tourId ? 'Tour konnte nicht geladen werden' : 'Tour-ID fehlt'}</Text>
              {tourId ? <Text style={styles.errorBody}>{error?.message || 'Keine Daten verfügbar.'}</Text> : null}
            </View>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const clearMapSelection = () => {
    setSelectedMapItemId(null);
    setSelectedExternalPlace(null);
  };

  const showSearchPopover =
    isSearchFocused &&
    (localSearchResults.length > 0 ||
      remoteSearchResults.length > 0 ||
      isRemoteSearchLoading ||
      remoteSearchError !== null ||
      (isOffline && normalizedSearchQuery.length > 0));
  const cancelNewTourDisabled = deleteTourMutation.isPending || finishRequested;
  const finishDisabled =
    !canPerformWrites || updateTourMutation.isPending || deleteTourMutation.isPending || finishRequested || isDiscardQueued;
  const hasRoute = draftPoiIds.length >= 2;
  const stampLabel = (item: Pick<TourMapItem, 'name'> & Partial<TourMapItem>) => {
    const stampNumber = item.kind ? getStampNumber(item as TourMapItem) : null;
    return `${stampNumber && /\d/.test(stampNumber) ? `#${stampNumber} · ` : ''}${item.name}`;
  };
  const saveLabel = isRouteUpdating || saveStatus === 'saving' || saveStatus === 'pending'
    ? 'Wird gespeichert …'
    : routeSaveError ? 'Nicht gespeichert' : saveStatus === 'saved' ? 'Gespeichert' : undefined;
  const warning = blockingErrorCode === 403
    ? { title: 'Bearbeitung gesperrt', body: 'Diese Tour gehört nicht zum aktuellen Benutzer.' }
    : blockingErrorCode === 404
      ? { title: 'Tour nicht mehr vorhanden', body: 'Die Tour wurde entfernt oder ist nicht mehr verfügbar.' }
      : lastSaveErrorCode === 422
        ? { title: 'Route unvollständig', body: 'Die Route kann mit dieser Reihenfolge nicht vollständig berechnet werden. Bitte Reihenfolge oder Punkte anpassen.' }
        : routeSaveError && !updateTourMutation.isPending
          ? { title: 'Speichern fehlgeschlagen', body: routeSaveError.message || 'Die Tour konnte nicht gespeichert werden. Bitte später erneut versuchen.' }
          : !hasPendingChanges && livePathEntries.some((entry) => !entry.travelTime)
            ? { title: 'Route lückenhaft', body: 'Für mindestens einen Abschnitt fehlen die Wegdaten. Bitte prüfe die Punkte. Mit der nächsten Änderung wird die Route neu berechnet.' }
            : null;

  const renderNearbyStamps = (title: string) => nearbyStamps.length > 0 && !editingBlocked ? (
    <View style={styles.nearby}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.nearbyList}>
        {nearbyStamps.map((item) => (
          <View key={item.ID} style={styles.nearbyCard}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${stampLabel(item)} auf der Karte zeigen`}
              onPress={() => focusMapItemOnMap(item)}
              style={({ pressed }) => [styles.nearbyCopy, pressed && styles.pressed]}>
              <Text numberOfLines={1} style={styles.nearbyTitle}>{stampLabel(item)}</Text>
              <Text style={styles.nearbyMeta}>{formatStraightLineDistance(item.distanceKm)}</Text>
            </Pressable>
            <AddStopButton name={item.name} onPress={() => addStopAndShow(item)} />
          </View>
        ))}
      </ScrollView>
    </View>
  ) : null;

  const pressMarker = (item: TourMapItem) => {
    if (item.kind === 'pin') openStartPicker();
    else focusMapItemOnMap(item, { fromMap: true });
  };

  const renderMap = (sheetHeight: number) => (
    <View
      testID="tour-map-card"
      onLayout={(event) => setRouteMapHeight(event.nativeEvent.layout.height)}
      style={styles.map}>
      <MapView
        controlsAtTop
        paddingFromScreenEdge
        mapPadding={{ top: 0, right: 0, bottom: sheetHeight, left: 0 }}
        ref={mapRef}
        initialRegion={routeRegion}
        onMapReady={() => setIsMapReady(true)}
        onPress={(event) => {
          if ('action' in event.nativeEvent && event.nativeEvent.action === 'marker-press') {
            return;
          }

          clearMapSelection();
          leaveSearch();
        }}
        onRegionChangeComplete={(nextRegion) => {
          regionRef.current = nextRegion;
          setRouteRegion(nextRegion);
          setArrowLatitudeDelta(fullMapLatitudeDelta(nextRegion.latitudeDelta, routeMapHeight, sheetHeight));
          setMapCenter({
            latitude: nextRegion.latitude,
            longitude: nextRegion.longitude,
          });
        }}
        style={StyleSheet.absoluteFill}
        toolbarEnabled={false}>
        <AppendOnlyMapChildren>
        {routeSegments.map((segment, index) => (
          <Polyline key={`route-${index}`} coordinates={segment.coordinates}
            strokeColor={routeColors[segment.mode]} strokeWidth={5} />
        ))}
        {routeDirectionArrows}

        {markerRenderStates.map((state) => (
          <Marker
            accessibilityState={{ selected: normalizedSelectedMapItemId === state.id.toLowerCase() }}
            anchor={{ x: 0.5, y: 1 }}
            coordinate={state.coordinate}
            noticeBadge={parseActiveNotices(state.item.activeNotices).length > 0}
            image={state.kind === 'pin' ? undefined : state.baseImage}
            pinType={state.item.kind === 'parking' ? 'parking' : state.item.stampType}
            {...(state.kind === 'pin' ? {
              pinColor: START_PIN_COLOR,
              children: Platform.OS === 'web' ? <Text>{state.routeOrderLabel}</Text> : undefined,
            } : Platform.OS === 'web' ? {
              selected: normalizedSelectedMapItemId === state.id.toLowerCase(),
              // The web map draws no overlay badges, so stops of the tour carry their order in the pin.
              pinColor: state.overlayKind === 'badge' ? colors.buddy.titleText : geometry.colors[state.baseImageKind],
              children: <Text>{state.overlayKind === 'badge' ? state.routeOrderLabel : state.baseImageLabel}</Text>,
            } : {})}
            accessibilityLabel={`${[state.item.markerLabel, state.item.name].filter(Boolean).join(' • ')}${parseActiveNotices(state.item.activeNotices).length ? ". Aktuelle Sperrung oder Meldung" : ""}`}
            key={state.baseKey}
            onPress={() => pressMarker(state.item)}
            tracksViewChanges={false}
            appendOnly
            zIndex={markerBaseZIndex(state.kind)}
          />
        ))}

        {markerRenderStates.map((state) => {
          const isSelected = normalizedSelectedMapItemId === state.id.toLowerCase();
          if (!isSelected || Platform.OS === 'web') {
            return null;
          }

          return (
            <Marker
              anchor={{ x: 0.5, y: 1 }}
              coordinate={state.coordinate}
              key={`${state.overlayKey}:halo`}
              accessibilityState={{ selected: true }}
              selectionOverlay
              appendOnly={styles.markerOverlayWrap.height}
              tracksViewChanges={tracksOverlayViewChanges}
              zIndex={markerHaloZIndex(state.kind)}>
              <View collapsable={false} pointerEvents="none" style={styles.markerOverlayWrap}>
                <View style={styles.selectedMarkerHalo} />
              </View>
            </Marker>
          );
        })}

        {markerRenderStates.map((state) => {
          if (state.overlayKind !== 'badge' || Platform.OS === 'web') {
            return null;
          }

          const isSelected = normalizedSelectedMapItemId === state.id.toLowerCase();

          return (
            <Marker
              anchor={{ x: 0.5, y: 1 }}
              coordinate={state.coordinate}
              key={`${state.overlayKey}:badge:${state.routeOrderLabel ?? '--'}`}
              onPress={() => pressMarker(state.item)}
              tracksViewChanges={tracksOverlayViewChanges}
              accessibilityState={{ selected: isSelected }}
              selectionOverlay
              appendOnly={styles.markerOverlayWrap.height}
              zIndex={markerBadgeZIndex(state.kind, isSelected)}>
              <View collapsable={false} pointerEvents="none" style={styles.markerOverlayWrap}>
                <View style={styles.poiInTourMarkerBadge}>
                  <Feather color={OnImage} name="map-pin" size={9} />
                  <Text style={styles.poiInTourMarkerBadgeLabel}>{state.routeOrderLabel ?? '--'}</Text>
                </View>
              </View>
            </Marker>
          );
        })}
        {selectedExternalPlace ? (
          <Marker
            anchor={{ x: 0.5, y: 1 }}
            coordinate={{ latitude: selectedExternalPlace.latitude, longitude: selectedExternalPlace.longitude }}
            key={`external:${selectedExternalPlace.placeId}`}
            pinColor="#8d5f34"
            appendOnly
            zIndex={70}
          />
        ) : null}
        </AppendOnlyMapChildren>
      </MapView>

      <View pointerEvents="box-none" style={styles.mapOverlay}>
        <View style={[styles.search, styles.mapColumn]}>
          <Feather color={colors.buddy.placeholder} name="search" size={18} />
          <ClearableSearchInput
            onBlur={() => {
              if (searchBlurTimeoutRef.current) {
                clearTimeout(searchBlurTimeoutRef.current);
              }

              searchBlurTimeoutRef.current = setTimeout(() => {
                setIsSearchFocused(false);
                searchBlurTimeoutRef.current = null;
              }, 140);
            }}
            onChangeText={setPoiSearchQuery}
            onFocus={() => {
              if (searchBlurTimeoutRef.current) {
                clearTimeout(searchBlurTimeoutRef.current);
                searchBlurTimeoutRef.current = null;
              }

              setIsSearchFocused(true);
              clearMapSelection();
            }}
            onSubmitEditing={() => {
              if (localSearchResults[0]) focusMapItemOnMap(localSearchResults[0]);
            }}
            accessibilityLabel="Tourpunkte suchen"
            placeholder="Stempel, Parkplatz oder Ort suchen"
            placeholderTextColor={colors.buddy.placeholder}
            returnKeyType="search"
            style={styles.searchInput}
            value={poiSearchQuery}
          />
        </View>

        {showSearchPopover ? (
          <View style={[styles.searchResults, styles.mapColumn, {
            maxHeight: Math.max(120, routeMapHeight - Math.max(keyboardHeight, insets.bottom) - SEARCH_RESULTS_TOP - 12),
          }]}>
            <MapSearchResults>
            {isOffline ? (
              <Text style={styles.searchStatusText}>Offline: nur lokale Treffer werden angezeigt.</Text>
            ) : null}
            {localSearchResults.length > 0 ? <Text style={styles.searchSectionTitle}>Kartenpunkte</Text> : null}
            {localSearchResults.map((item) => (
              <View key={item.ID} style={styles.searchResultRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => focusMapItemOnMap(item)}
                  style={({ pressed }) => [styles.searchResultCopy, pressed && styles.pressed]}>
                  <Text numberOfLines={1} style={styles.searchResultTitle}>{stampLabel(item)}</Text>
                  <StampNoticeBadge value={item.activeNotices} />
                  <SearchResultMeta label={item.typeLabel} distanceKm={item.distanceKm} />
                </Pressable>
                {editingBlocked ? null : <AddStopButton name={item.name} onPress={() => addStopAndShow(item)} />}
              </View>
            ))}
            {remoteSearchResults.length > 0 ? <Text style={styles.searchSectionTitle}>Orte</Text> : null}
            {remoteSearchResults.map((place) => (
              <Pressable
                accessibilityRole="button"
                key={`external:${place.placeId}`}
                onPress={() => focusExternalPlaceOnMap(place)}
                style={({ pressed }) => [styles.searchResultRow, styles.searchResultCopy, pressed && styles.pressed]}>
                <Text numberOfLines={1} style={styles.searchResultTitle}>
                  {place.name}
                </Text>
                <SearchResultMeta label={place.formattedAddress || 'Ort'} distanceKm={place.distanceKm} />
              </Pressable>
            ))}
            {isRemoteSearchLoading ? (
              <Text style={styles.searchStatusText}>Suche Orte...</Text>
            ) : null}
            {!isRemoteSearchLoading && remoteSearchError ? (
              <Text style={styles.searchStatusText}>{remoteSearchError}</Text>
            ) : null}
            </MapSearchResults>
          </View>
        ) : (
          <View pointerEvents="box-none" style={styles.mapControls}>
            <View pointerEvents="none" style={styles.mapHints}>
              {isRouteUpdating ? (
                <View
                  testID="tour-route-updating"
                  accessibilityLiveRegion="polite"
                  accessibilityRole="progressbar"
                  accessibilityLabel="Route wird aktualisiert"
                  style={[styles.mapHint, mapScheme === 'dark' && styles.mapHintDark, styles.mapHintRow]}>
                  <ActivityIndicator color={Themes[mapScheme].buddy.primary} size="small" />
                  <Text style={[styles.mapHintLabel, mapScheme === 'dark' && styles.mapHintLabelDark]}>Route wird aktualisiert …</Text>
                </View>
              ) : null}
              {routeSegments.length > 0 ? (
                <View style={[styles.mapHint, mapScheme === 'dark' && styles.mapHintDark]}>
                  {(['walk', 'drive'] as const).filter((mode) => routeSegments.some((segment) => segment.mode === mode)).map((mode) => (
                    <View key={mode} style={styles.mapHintRow}>
                      <Feather name="arrow-right" color={routeColors[mode]} size={16} />
                      <Text style={[styles.mapHintLabel, mapScheme === 'dark' && styles.mapHintLabelDark]}>{TOUR_ROUTE_STYLES[mode].label}</Text>
                    </View>
                  ))}
                  {hasSharedSections ? (
                    <View style={styles.mapHintRow}>
                      <Feather name="repeat" color={Themes[mapScheme].buddy.body} size={14} />
                      <Text style={[styles.mapHintLabel, mapScheme === 'dark' && styles.mapHintLabelDark]}>Hin und zurück</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
            <View style={styles.zoomControls}>
              <Pressable accessibilityRole="button" accessibilityLabel="Tourkarte vergrößern" onPress={() => handleZoomBy(0.65)} style={({ pressed }) => [styles.zoomButton, pressed && styles.pressed]}>
                <Feather color={colors.buddy.icon} name="plus" size={20} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Tourkarte verkleinern" onPress={() => handleZoomBy(1.55)} style={({ pressed }) => [styles.zoomButton, pressed && styles.pressed]}>
                <Feather color={colors.buddy.icon} name="minus" size={20} />
              </Pressable>
              {hasRoute ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Ganze Route anzeigen" onPress={showWholeRoute} style={({ pressed }) => [styles.zoomButton, pressed && styles.pressed]}>
                  <Feather color={colors.buddy.icon} name="maximize" size={18} />
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
      </View>
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BuddyBackdrop />
      <View style={styles.column}>
        <TourHeader
          title={isUnfinishedNewTour ? 'Neue Tour' : 'Tour bearbeiten'}
          backLabel="Zurück zu den Touren"
          onBack={handleBackPress}>
          <GroupSelector />
        </TourHeader>
        <TourSheet
          ref={sheetRef}
          hidden={isSearchFocused || Boolean(selectedMapItem || selectedExternalPlace)}
          label={Platform.OS === 'web' ? saveLabel : ['Tour & Stationen', saveLabel].filter(Boolean).join(' · ')}
          // The search uses the whole map, its own padding already keeps matches above the keyboard.
          map={({ sheetHeight }) => renderMap(isSearchFocused ? 0 : sheetHeight)}
          summary={() => (
            <View style={styles.summary}>
              <View style={styles.nameField}>
                <TextInput
                  editable={!editingBlocked}
                  maxLength={120}
                  onBlur={() => {
                    sheetRef.current?.moveTo('middle');
                    void handleSubmitRename({ silent: true });
                  }}
                  onChangeText={handleTourNameChange}
                  // The keyboard would cover the field in the lower half of the screen.
                  onFocus={() => sheetRef.current?.moveTo('full')}
                  onSubmitEditing={() => void handleSubmitRename()}
                  accessibilityLabel="Tourname"
                  placeholder={suggestedTourName ?? 'Tourname'}
                  placeholderTextColor={colors.buddy.placeholder}
                  returnKeyType="done"
                  style={styles.nameInput}
                  value={tourNameDraft}
                />
                {suggestedTourName && !tourNameDraft && !editingBlocked ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Namensvorschlag „${suggestedTourName}“ übernehmen`}
                    onPress={() => {
                      handleTourNameChange(suggestedTourName);
                      // The field may not be focused, so leaving would not save it by blurring.
                      void handleSubmitRename({ name: suggestedTourName });
                    }}
                    // Leaving a cleared field restores its name, which would remove this button before the click.
                    {...(Platform.OS === 'web' ? { onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() } : {})}
                    style={({ pressed }) => [styles.takeName, pressed && styles.pressed]}>
                    <Feather color={colors.buddy.icon} name="check" size={18} />
                  </Pressable>
                ) : (
                  <Feather color={colors.buddy.hint} name="edit-2" size={15} />
                )}
              </View>
              {hasRoute ? (
                <View style={styles.metricsRow}>
                  <PopMetricValue numericValue={tourMetrics.duration} value={formatDuration(tourMetrics.duration)} />
                  <Text style={styles.metrics}> · </Text>
                  <PopMetricValue numericValue={tourMetrics.distance} value={formatDistance(tourMetrics.distance)} />
                  <Text style={styles.metrics}> · {tourMetrics.stampCount ?? 0} Stempel</Text>
                </View>
              ) : (
                <Text testID="tour-map-instruction" style={styles.body}>
                  {draftPoiIds.length === 0
                    ? 'Tippe auf der Karte auf deinen Startpunkt, suche ihn oben oder setze eine Stecknadel.'
                    : 'Startpunkt gewählt. Wähle jetzt dein nächstes Ziel.'}
                </Text>
              )}
              <RouteSourceNote sources={(hasRoute ? livePathEntries : []).map((entry) => entry.travelTime?.source)} />
              {warning ? (
                <View accessibilityRole="alert" style={styles.warning}>
                  <Text style={styles.warningTitle}>{warning.title}</Text>
                  <Text style={styles.warningBody}>{warning.body}</Text>
                </View>
              ) : null}
              {lastChange && !editingBlocked ? (
                <View style={styles.changeRow}>
                  <Text accessibilityLiveRegion="polite" numberOfLines={1} style={styles.changeLabel}>{lastChange.label}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Letzte Änderung rückgängig machen"
                    onPress={undoLastChange}
                    style={({ pressed }) => [styles.undoButton, pressed && styles.pressed]}>
                    <Feather color={colors.buddy.link} name="rotate-ccw" size={14} />
                    <Text style={styles.undoLabel}>Rückgängig</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          )}
          footer={() => (
            <View style={styles.footer}>
              {isUnfinishedNewTour ? (
                <PageButton
                  accessibilityLabel="Neue Tour abbrechen"
                  disabled={cancelNewTourDisabled}
                  label="Abbrechen"
                  onPress={handleBackPress}
                  style={styles.footerButton}
                  variant="secondary"
                />
              ) : null}
              <PageButton
                accessibilityLabel="Fertig"
                disabled={finishDisabled}
                label={finishRequested ? 'Wird gespeichert …' : 'Fertig'}
                onPress={() => setFinishRequested(true)}
                style={styles.footerButton}
              />
            </View>
          )}>
          {!startPinItem && !editingBlocked ? (
            <PageButton
              icon="map-pin"
              label={isEmptyDraft ? 'Stecknadel setzen' : 'Start mit Stecknadel setzen'}
              onPress={openStartPicker}
              style={styles.startPin}
              variant="secondary"
            />
          ) : null}
          {renderNearbyStamps(isEmptyDraft ? 'Startpunkte in der Kartenmitte' : 'Als Nächstes in der Nähe')}
          {draftPoiIds.length > 0 ? <Text accessibilityRole="header" style={styles.sectionTitle}>Stationen</Text> : null}
          {draftPoiIds.map((poiId, index) => {
            const item = mapItemById.get(poiId.toLowerCase());
            const title = item?.name || poiId;
            return (
              <TourStopRow
                key={`${poiId}-${index}`}
                order={formatRouteOrder(index + 1)}
                title={item ? stampLabel(item) : title}
                notices={item?.activeNotices}
                status={item?.typeLabel || 'Unbekannt'}
                leg={index > 0 ? formatRouteLeg(routeLegMetricsByArrivalIndex[index] ?? null) : 'Startpunkt'}
                onPress={!item || (item.kind === 'pin' && editingBlocked) ? undefined : () => item.kind === 'pin' ? openStartPicker() : focusMapItemOnMap(item)}
                actions={editingBlocked ? null : (
                  <View style={styles.stopActions}>
                    {item?.kind === 'pin' ? (
                      <StopAction icon="move" label="Stecknadel auf der Karte verschieben" onPress={openStartPicker} />
                    ) : (
                      <>
                        <StopAction icon="arrow-up" label={`${title} nach oben verschieben`} disabled={!canSwapStops(draftPoiIds, index, index - 1)} onPress={() => movePoi(index, -1)} />
                        <StopAction icon="arrow-down" label={`${title} nach unten verschieben`} disabled={!canSwapStops(draftPoiIds, index, index + 1)} onPress={() => movePoi(index, 1)} />
                      </>
                    )}
                    <StopAction icon="trash-2" label={`${title} entfernen`} danger onPress={() => removePoiAtIndex(index)} />
                  </View>
                )}
              />
            );
          })}
          {hasRoute && !editingBlocked && draftPoiIds[0].toLowerCase() !== draftPoiIds[draftPoiIds.length - 1].toLowerCase() ? (
            <PageButton icon="corner-up-left" label="Zurück zum Start" onPress={closeLoop} style={styles.closeLoop} variant="secondary" />
          ) : null}
          {startPinItem ? <Text style={styles.details}>{START_PIN_PRIVACY}</Text> : null}
          {hasRoute ? (
            <Text style={styles.details}>
              {[formatTourElevation(tourMetrics, ' · '), `${tourMetrics.newStampCountForUser ?? 0} neue Stempel für dich`]
                .filter(Boolean).join(' · ')}
              {selectedFriendIds.length > 0
                ? ` · Ø Gruppenfortschritt: ${tourMetrics.averageGroupStampings ?? 0} von ${tourMetrics.stampCount ?? 0} Stempeln`
                : ''}
            </Text>
          ) : null}
        </TourSheet>

        {selectedMapItem && !isSearchFocused ? (
          <View pointerEvents="box-none" style={[styles.selectionArea, { bottom: Math.max(12, insets.bottom) }]}>
          <View style={styles.selectionCard}>
            <View style={styles.selectionHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${selectedMapItem.name} öffnen`}
                onPress={openSelectedItemDetailPage}
                style={({ pressed }) => [styles.selectionInfo, pressed && styles.pressed]}>
                {selectedMapItemImageSource ? (
                  <StampImage cachePolicy="disk" source={selectedMapItemImageSource} style={styles.selectionArtwork} />
                ) : (
                  <LinearGradient colors={getMapItemGradientColors(selectedMapItem.kind)} style={styles.selectionArtwork} />
                )}
                <View style={styles.selectionCopy}>
                  <Text numberOfLines={2} style={styles.selectionTitle}>{stampLabel(selectedMapItem)}</Text>
                  <StampNoticeBadge value={selectedMapItem.activeNotices} />
                  <Text numberOfLines={2} style={styles.body}>
                    {[
                      selectedMapItem.typeLabel,
                      selectedRouteOrderLabel ? `Station ${selectedRouteOrderLabel}` : null,
                      isLoop && !selectedRouteOrderLabel && selectedInsertion
                        ? `kommt zwischen ${formatRouteOrder(selectedInsertion.index)} und ${formatRouteOrder(selectedInsertion.index + 1)}`
                        : null,
                    ].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </Pressable>
              <StopAction icon="navigation" label="Navigation starten" onPress={() => void handleStartNavigation(selectedMapItem)} />
              <StopAction icon="x" label="Auswahl schließen" onPress={clearMapSelection} />
            </View>
            {selectedItemInTourCount > 0 ? (
              <View style={styles.footer}>
                <PageButton
                  disabled={editingBlocked}
                  icon="trash-2"
                  label="Aus Tour entfernen"
                  accessibilityLabel="Aus Tour entfernen"
                  onPress={handleRemoveSelectedPoi}
                  style={styles.footerButton}
                  variant="secondary"
                />
                <PageButton
                  disabled={editingBlocked}
                  label="Nochmals hinzufügen"
                  accessibilityLabel="Nochmals hinzufügen"
                  onPress={() => addStop(selectedMapItem)}
                  style={styles.footerButton}
                  variant="secondary"
                />
              </View>
            ) : (
              <>
                <PageButton
                  disabled={editingBlocked}
                  icon="plus"
                  label="Zur Tour hinzufügen"
                  accessibilityLabel="Zur Tour hinzufügen"
                  onPress={() => addStop(selectedMapItem)}
                />
                {selectedInsertion?.betweenIndex != null ? (
                  <PageButton
                    disabled={editingBlocked}
                    label={`Kürzer: zwischen ${formatRouteOrder(selectedInsertion.betweenIndex)} und ${formatRouteOrder(selectedInsertion.betweenIndex + 1)} einfügen`}
                    onPress={() => addStop(selectedMapItem, selectedInsertion.betweenIndex ?? undefined)}
                    variant="secondary"
                  />
                ) : null}
              </>
            )}
          </View>
          </View>
        ) : null}

        {!selectedMapItem && selectedExternalPlace && !isSearchFocused ? (
          <View pointerEvents="box-none" style={[styles.selectionArea, { bottom: Math.max(12, insets.bottom) }]}>
          <View style={styles.selectionCard}>
            <View style={styles.selectionHeader}>
              <View style={styles.selectionCopy}>
                <Text numberOfLines={2} style={styles.selectionTitle}>{selectedExternalPlace.name}</Text>
                <Text numberOfLines={2} style={styles.body}>
                  {selectedExternalPlace.formattedAddress || 'Externer Ort'}
                </Text>
              </View>
              <StopAction icon="external-link" label="In Google Maps öffnen" onPress={() => void openExternalPlaceInGoogleMaps()} />
              <StopAction icon="x" label="Auswahl schließen" onPress={clearMapSelection} />
            </View>
            {nearbyStamps.length > 0
              ? renderNearbyStamps('In der Nähe')
              : <Text style={styles.body}>Dieser Ort dient zur Orientierung. In der Nähe gibt es keine passenden Stempel.</Text>}
          </View>
          </View>
        ) : null}
      </View>

      {isChoosingStart ? (
        <StartPinPicker
          isOffline={isOffline}
          note={START_PIN_PRIVACY}
          onChoosePin={(coordinate) => chooseStart(startPinId(coordinate), START_PIN_NAME)}
          onChoosePlace={(point) => chooseStart(point.ID, point.name)}
          onClose={() => setIsChoosingStart(false)}
          pin={startPinItem}
          region={routeRegion}
        />
      ) : null}
      <Modal
        animationType="fade"
        onRequestClose={closeRemoveVisitDialog}
        transparent
        visible={isRemoveVisitDialogOpen}>
        <View style={styles.dialogBackdrop}>
          <DialogBackdrop />
          <Pressable accessibilityLabel="Schließen" accessibilityRole="button" onPress={closeRemoveVisitDialog} style={StyleSheet.absoluteFill} />
          <View style={styles.dialog}>
            <Text style={styles.selectionTitle}>Welchen Besuch entfernen?</Text>
            <Text style={styles.body}>Wähle den Besuch aus, der aus der Tour entfernt werden soll.</Text>
            {selectedItemVisitOptions.map((visit) => (
              <PageButton
                icon="map-pin"
                key={visit.draftIndex}
                label={`Besuch ${visit.orderLabel}`}
                onPress={() => removeSelectedPoiVisitAtIndex(visit.draftIndex)}
                variant="secondary"
              />
            ))}
            <Pressable accessibilityRole="button" onPress={closeRemoveVisitDialog} style={({ pressed }) => [styles.dialogCancel, pressed && styles.pressed]}>
              <Text style={styles.undoLabel}>Abbrechen</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function AddStopButton({ name, onPress }: { name: string; onPress: () => void }) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name} direkt hinzufügen`}
      onPress={onPress}
      style={({ pressed }) => [styles.addStop, pressed && styles.pressed]}>
      <Feather color={colors.buddy.icon} name="plus" size={20} />
    </Pressable>
  );
}

function StopAction({ icon, label, danger, disabled, onPress }: {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.stopAction, disabled && styles.disabled, pressed && styles.pressed]}>
      <Feather color={danger ? colors.buddy.error : colors.buddy.icon} name={icon} size={18} />
    </Pressable>
  );
}

const floating = (colors: Theme) => ({
  backgroundColor: colors.fill('#ffffff'),
  shadowColor: BuddyColors.titleText,
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.12,
  shadowRadius: 12,
  elevation: 4,
} as const);

const useStyles = themedStyles((colors) => ({
  safeArea: { flex: 1, backgroundColor: colors.fill('#f5f3ee') },
  column: { flex: 1, width: '100%', maxWidth: TOUR_PAGE_MAX_WIDTH, alignSelf: 'center' },
  mapColumn: { width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center' },
  loading: { flex: 1, paddingHorizontal: 16, paddingTop: 12, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 10 },
  errorTitle: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 22, lineHeight: 28, textAlign: 'center' },
  errorBody: { color: colors.buddy.body, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.3 },

  map: { flex: 1, backgroundColor: colors.fill('#e7ebde') },
  mapOverlay: { position: 'absolute', top: SEARCH_BAR_TOP, left: 12, right: 12, gap: 8 },
  search: {
    ...floating(colors), minHeight: Layout.touchTarget, borderRadius: 24, paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  searchInput: { flex: 1, color: colors.buddy.titleText, fontSize: 16, paddingVertical: 12 },
  searchResults: {
    ...floating(colors), borderRadius: 20, paddingVertical: 6,
    ...(Platform.OS === 'web' ? { overflow: 'scroll' } : null),
  },
  searchSectionTitle: {
    color: colors.buddy.eyebrow, fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 1,
    textTransform: 'uppercase', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4,
  },
  searchResultRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  searchResultCopy: { flex: 1, minWidth: 0, flexDirection: 'column', alignItems: 'flex-start', gap: 2, paddingVertical: 10 },
  searchResultTitle: { color: colors.buddy.titleText, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  searchResultMetaRow: { flexDirection: 'row', gap: 4 },
  searchResultMetaLabel: { flexShrink: 1 },
  searchResultMetaDistance: { flexShrink: 0 },
  searchResultMeta: { color: colors.buddy.body, fontSize: 12, lineHeight: 17 },
  searchStatusText: { color: colors.buddy.body, fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingVertical: 10 },
  mapControls: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  // The web attribution sits below the search field.
  mapHints: { flexShrink: 1, alignItems: 'flex-start', gap: 6, marginTop: Platform.OS === 'web' ? 44 : 0 },
  // Follows the map like the route colors it explains; the map can stay light in the dark design.
  mapHint: { ...floating(Themes.light), borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, gap: 4 },
  mapHintDark: { backgroundColor: Themes.dark.fill('#ffffff') },
  mapHintRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mapHintLabel: { color: BuddyColors.body, fontSize: 12, fontWeight: '600' },
  mapHintLabelDark: { color: Themes.dark.buddy.body },
  zoomControls: { ...floating(colors), borderRadius: 24 },
  zoomButton: { width: Layout.touchTarget, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },

  markerOverlayWrap: { width: 58, height: 62, alignItems: 'center', justifyContent: 'flex-end' },
  selectedMarkerHalo: {
    position: 'absolute', top: 5, width: 51, height: 51, borderRadius: 999, backgroundColor: 'rgba(0, 0, 0, 0.15)',
  },
  poiInTourMarkerBadge: {
    position: 'absolute', top: 2, right: 1, minWidth: 22, borderRadius: 999, backgroundColor: colors.buddy.routeOrder,
    paddingHorizontal: 5, paddingVertical: 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  poiInTourMarkerBadgeLabel: { color: OnImage, fontSize: 8, lineHeight: 10, fontWeight: '700' },

  summary: { gap: 6, paddingBottom: 8 },
  nameField: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: Layout.touchTarget, paddingHorizontal: 14,
    borderRadius: 16, backgroundColor: colors.buddy.input, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong,
  },
  nameInput: {
    flex: 1, minWidth: 0, color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 20, paddingVertical: 8,
    ...(Platform.OS === 'web' ? { textOverflow: 'ellipsis' } : null),
  },
  takeName: {
    width: 44, height: 44, marginRight: -8, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.buddy.selected,
  },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  metrics: { color: colors.buddy.body, fontSize: 16, lineHeight: 22 },
  metricValueText: { fontWeight: '700', color: colors.buddy.titleText },
  body: { color: colors.buddy.body, fontSize: 13, lineHeight: 18 },
  details: { color: colors.buddy.hint, fontSize: 13, lineHeight: 20, marginTop: 14 },
  warning: { borderRadius: 16, backgroundColor: colors.fill('#fff6ea'), borderWidth: 1, borderColor: colors.line('#efd9b7'), padding: 12, gap: 4 },
  warningTitle: { color: colors.ink('#6b4d14'), fontSize: 14, lineHeight: 18, fontWeight: '700' },
  warningBody: { color: colors.ink('#6b5a35'), fontSize: 13, lineHeight: 18 },
  changeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  changeLabel: { flex: 1, minWidth: 0, color: colors.buddy.link, fontSize: 13, lineHeight: 18 },
  undoButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8 },
  undoLabel: { color: colors.buddy.link, fontSize: 13, fontWeight: '700' },
  sectionTitle: { color: colors.buddy.titleText, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  nearby: { gap: 8, marginBottom: 14 },
  nearbyList: { gap: 8 },
  nearbyCard: {
    maxWidth: 240, flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 14, paddingRight: 4,
    borderRadius: 18, backgroundColor: colors.buddy.selected,
  },
  nearbyCopy: { flexShrink: 1, minHeight: 52, justifyContent: 'center' },
  nearbyTitle: { color: colors.buddy.titleText, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  nearbyMeta: { color: colors.buddy.body, fontSize: 12, lineHeight: 16 },
  addStop: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.buddy.selected,
  },
  stopActions: { flexDirection: 'row' },
  stopAction: { width: 40, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  closeLoop: { marginTop: 14 },
  startPin: { marginBottom: 14 },
  footer: { flexDirection: 'row', gap: 10 },
  footerButton: { flex: 1 },

  selectionArea: { position: 'absolute', width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center', paddingHorizontal: 12, elevation: 12 },
  selectionCard: { ...floating(colors), borderRadius: 24, padding: 14, gap: 10, elevation: 12 },
  selectionHeader: { flexDirection: 'row', alignItems: 'center' },
  selectionInfo: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  selectionArtwork: { width: 56, height: 56, borderRadius: 16 },
  selectionCopy: { flex: 1, minWidth: 0, gap: 2 },
  selectionTitle: { color: colors.buddy.titleText, fontSize: 16, lineHeight: 20, fontWeight: '700' },

  dialogBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 350, borderRadius: 22, ...dialogSurface(colors), padding: 20, gap: 12 },
  dialogCancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
}));

export default function TourDetailScreen() {
  return <TourScreen Editor={TourEditor} />;
}

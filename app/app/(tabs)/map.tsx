import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { useControlGlass } from '@/components/control-glass';
import { MapSearchResults, useKeyboardHeight } from '@/components/keyboard-viewport';
import Svg, { Path } from 'react-native-svg';
import { checkableKeyboardProps } from '@/lib/checkable-keyboard';
import { Design } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { StampCatalogFilters, StampFilterScroll } from '@/components/stamp-catalog-filters';
import {
  badgeGoalOptions, badgeGoalStampIds, initialBadgeGoalFit, isBadgeGoalFitPending, isBadgeGoalFitReady, matchesBadgeGoal, requestBadgeGoalFit,
  settleBadgeGoalFit, shouldApplyRequestedBadgeGoal, shouldFitInitialViewport, visitFilterForBadgeGoal,
} from '@/lib/badge-goal';
import { useBadgeAlbum } from '@/lib/badges';
import { useAppendOnlyMarkers } from '@/lib/append-only-markers';
import { filtersForRequestedStamp, MAP_DETAIL_LONGITUDE_DELTA, isMapStampVisible, matchesMapVisitFilter, type VisitFilter } from '@/lib/map-stamp-visibility';
import { isSpecialStamp, stampThemes, type StampTypeFilter } from '@/lib/stamp-catalog';
import { specialMarkerVisualKind } from '@/lib/group-marker';
import { publishStampingSuccess } from '@/lib/stamping-feedback';
import { parseActiveNotices } from '@/lib/stamp-notices';
import { useBookletChoice } from '@/lib/booklet-choice';
import { useOfflineVisits } from '@/lib/offline-visits';
import { invalidateVisitQueries } from '@/lib/query-invalidation';
import Feather from '@expo/vector-icons/Feather';
import { isStaticWebsite, openStaticStampArticle } from '@/lib/static-website';
import { useFocusEffect } from 'expo-router/react-navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from '@/components/safe-area';

import { ClearableSearchInput } from '@/components/clearable-search-input';
import { MapSelectionSheet } from '@/components/map-selection-sheet';
import { getStampLandingDelay } from '@/components/stamp-press-stage';
import { GroupSelector } from '@/components/group-selector';
import { GroupStampDialog } from '@/components/group-stamp-dialog';
import MapView, { Marker, type MapViewRef, type Region } from '@/components/maps/map-primitives';
import { useDuoTabs } from '@/hooks/use-duo-tabs';
import { MapStatusBarScrim } from '@/components/maps/map-status-bar-scrim';
import { MapViewPicker } from '@/components/maps/map-view-picker';
import { StampingSuccessToast } from '@/components/stamping-success-toast';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useMapLocation } from '@/hooks/use-map-location';
import {
  createStamping,
  fetchRouteMetrics,
  fetchStampDetail,
  searchPlacesByName,
  type LatestVisitedStamp,
  type MapData,
  type MapParkingSpot,
  type MapStamp,
  type PlaceSearchResult,
  type ProfileOverviewData,
  type RouteMetrics,
  type Stampbox,
  type StampDetailData,
  type VisitStamping,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useRequireSignInAction } from '@/lib/auth-actions';
import { useConnectivity } from '@/lib/connectivity';
import {
  resolveStampMarkerVisualKind,
  type StampMarkerVisualKind,
} from '@/lib/group-marker';
import { useHikingGroup } from '@/lib/hiking-group';
import { getPreGeneratedMapMarkerFallbackImageSource, getPreGeneratedMapMarkerImageSource } from '@/lib/map-marker-images';
import { selectMapMarker } from '@/lib/map-marker-selection';
import { geometry, resolveMapMarkerLabelStyle } from '@/lib/map-marker-style';
import { getLastMapRegion, rememberMapRegion } from '@/lib/map-resume';
import { useMapViewPreference } from '@/lib/map-view-preference';
import { centeredPointRegion, isCoordinateInPaddedRegion, isMapViewportEmpty, markerWindowRegion, markersInWindow, nearestMarkerTargets, planNearestMarkerView, withMarkerMargin } from '@/lib/map-viewport';
import { canCreateMapVisit, getMapPrimaryActionLabel } from '@/lib/map-stamp-action';
import {
  isNetworkUnavailableError,
  requireOnlineForWrite,
} from '@/lib/offline-write';
import { replaceTimelineEntry, upsertTimelineEntry } from '@/lib/profile-timeline';
import { queryKeys, useGuestMapDataQuery, useMapDataQuery, useStampDetailQuery } from '@/lib/queries';
import { cancelStampListQueries, shiftCachedVisitCount } from '@/lib/visit-count-cache';
import { FLOATING_BAR_MAX_WIDTH, getAppleLogoMapPadding, getDuoMapColumn, getMapSheetBottomOffset, getPadMapColumn, webCenteredBar } from '@/lib/tab-bar-layout';

type MarkerKind = MapStamp['kind'] | MapParkingSpot['kind'];

type Coordinate = {
  latitude: number;
  longitude: number;
};

type SelectionSheetMode = 'expanded' | 'compact';
type AuthClaims = {
  sub?: string;
};

type StampsOverviewData = {
  stamps: Stampbox[];
  lastVisited: LatestVisitedStamp | null;
};
type StampOverviewFilter = 'validToday' | 'all' | 'visited' | 'open' | 'relocated';

type BaseMarkerItem = {
  id: string;
  kind: MarkerKind;
  coordinate: Coordinate;
  title: string;
  description?: string;
  activeNotices?: string;
  imageUrl?: string;
};

type StampMarkerItem = BaseMarkerItem & {
  kind: MapStamp['kind'];
  number?: string;
  stampId: string;
  special: boolean;
  themes: string[];
  visitedAt?: string;
  groupSize?: number;
  totalGroupStampings?: number;
  stampedUserIds?: Stampbox['stampedUserIds'];
};

type ParkingMarkerItem = BaseMarkerItem & {
  kind: 'parking';
  parkingId: string;
};

type MarkerItem = StampMarkerItem | ParkingMarkerItem;

type NearestCounterpart = {
  kind: 'parking' | 'stamp';
  title: string;
  fromPoiId: string;
  toPoiId: string;
  distanceKm: number;
};

const HARZ_REGION: Region = {
  latitude: 51.7544,
  longitude: 10.6182,
  latitudeDelta: 0.42,
  longitudeDelta: 0.42,
};

const PARKING_HIDE_LONGITUDE_DELTA = MAP_DETAIL_LONGITUDE_DELTA;
const WEB_MARKER_DIAGNOSTIC_INTERVAL_MS = 4000;
const WEB_MARKER_BUILD_WARN_MS = 14;
const WEB_LONG_TASK_WARN_MS = 100;
/** Horizontal padding of the map filter popover; the chip rows bleed into it so they scroll to the dialog edge. */
const FILTER_POPOVER_INSET = 16;
/** Gap between the map filter popover and the system navigation. */
const FILTER_POPOVER_BOTTOM_GAP = 12;
const MIN_ZOOM_DELTA = 0.0018;
const MAX_ZOOM_DELTA = 1.2;
const CAMERA_MIN_ZOOM = 2;
const CAMERA_MAX_ZOOM = 19;
const MAP_EDGE_PADDING = { top: 180, right: 80, bottom: 128, left: 48 };
const MAP_TOP_CONTROLS_TOP = 12;
const SEARCH_RESULTS_TOP = 52;
// Two rows of touch targets and their gap; the measured height replaces it after layout.
const MAP_TOP_CONTROLS_HEIGHT = 2 * Design.touch + 10;
const MAP_TOP_CONTROLS_CLEARANCE = 12;
const ZOOM_CONTROLS_GAP = 16;
const SEARCH_RESULT_LIMIT = 6;
const REMOTE_SEARCH_DEBOUNCE_MS = 350;
const REMOTE_PLACE_SEARCH_MIN_QUERY_LENGTH = 4;
const SEARCH_TARGET_DELTA = 0.02;
const SELECTION_TARGET_DELTA = 0.08;
const NEAREST_MARKER_COUNT = 3;
const LOCATE_ME_TARGET_DELTA = 0.05;
const SELECTION_TARGET_VERTICAL_RATIO = 0.35;
const SINGLE_POINT_FOCUS_OFFSET_RATIO = 0.15;
const NORTH_HEADING_EPSILON = 2;
const FLAT_PITCH_EPSILON = 2;
const PROGRAMMATIC_SELECTION_MOVE_SUPPRESS_MS = 420;
const PROGRAMMATIC_AUTOZOOM_SUPPRESS_MS = 900;
/** Longest wait for a camera move to settle. Moves that change nothing may never report an end. */
const PROGRAMMATIC_MOVE_MAX_MS = 3000;
const SHEET_COMPACT_CENTER_SHIFT_RATIO = 0.035;
const SHEET_COMPACT_MIN_CENTER_SHIFT_DEGREES = 0.00012;
const MARKER_ANCHOR = { x: 0.5, y: 1 };
const MARKER_Z_INDEX_PARKING = 10;
const MARKER_Z_INDEX_STAMP = 20;
const DIGITS_ONLY_PATTERN = /^\d+$/;
const STAMP_MARKER_TOKEN_PATTERN = /\b(?:[A-Za-z]{1,3}\d{1,4}|\d{1,4}[A-Za-z]{1,3}|\d{1,4}|[A-Za-z]{1,3})\b/g;

const VISIT_FILTERS: { key: VisitFilter; label: string }[] = [
  { key: 'all', label: 'Alle' },
  { key: 'visited', label: 'Besucht' },
  { key: 'open', label: 'Unbesucht' },
];
const STAMP_OVERVIEW_FILTERS_TO_SYNC_AFTER_VISIT: StampOverviewFilter[] = [
  'validToday',
  'all',
  'visited',
  'open',
];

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

function formatVisitDate(value?: string) {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function getProfileTimelineEntries(profile: ProfileOverviewData) {
  const profileWithTimeline = profile as ProfileOverviewData & { stampings?: ProfileOverviewData['latestVisits'] };
  return Array.isArray(profileWithTimeline.stampings)
    ? profileWithTimeline.stampings
    : profile.latestVisits;
}

function preventCancelableDefault(event: Event) {
  if (event.cancelable) {
    event.preventDefault();
  }
}

function markerZIndex(kind: MarkerKind) {
  return kind === 'parking' ? MARKER_Z_INDEX_PARKING : MARKER_Z_INDEX_STAMP;
}

function clampDelta(value: number) {
  return Math.min(MAX_ZOOM_DELTA, Math.max(MIN_ZOOM_DELTA, value));
}

function normalizeHeading(value: number) {
  const normalized = ((value % 360) + 360) % 360;
  return normalized > 180 ? normalized - 360 : normalized;
}

function createSinglePointRegion(coordinate: Coordinate, longitudeDelta: number): Region {
  const clampedLongitudeDelta = clampDelta(longitudeDelta);
  const latitudeDelta = clampDelta(clampedLongitudeDelta);

  return {
    latitude: coordinate.latitude - latitudeDelta * SINGLE_POINT_FOCUS_OFFSET_RATIO,
    longitude: coordinate.longitude,
    latitudeDelta,
    longitudeDelta: clampedLongitudeDelta,
  };
}

function createPointRegionAtVerticalRatio(
  coordinate: Coordinate,
  longitudeDelta: number,
  verticalRatio: number,
  latitudeDelta = longitudeDelta
): Region {
  const clampedLongitudeDelta = clampDelta(longitudeDelta);
  const clampedLatitudeDelta = clampDelta(latitudeDelta);
  const centerOffsetRatio = verticalRatio - 0.5;

  return {
    latitude: coordinate.latitude + clampedLatitudeDelta * centerOffsetRatio,
    longitude: coordinate.longitude,
    latitudeDelta: clampedLatitudeDelta,
    longitudeDelta: clampedLongitudeDelta,
  };
}

function scaleLatitudeDeltaForRegion(region: Region, longitudeDelta: number) {
  const longitudeToLatitudeRatio =
    region.longitudeDelta > 0 ? region.latitudeDelta / region.longitudeDelta : 1;

  return clampDelta(longitudeDelta * longitudeToLatitudeRatio);
}

function haversineDistanceKm(from: Coordinate, to: Coordinate) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const deltaLat = toRad(to.latitude - from.latitude);
  const deltaLng = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(toRad(from.latitude)) *
      Math.cos(toRad(to.latitude)) *
      Math.sin(deltaLng / 2) *
      Math.sin(deltaLng / 2);

  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(distanceKm: number, isStraightLine = false) {
  return `${distanceKm.toFixed(1).replace('.', ',')} km${isStraightLine ? ' Luftlinie' : ''}`;
}

function formatDuration(durationMinutes: number | null) {
  if (durationMinutes === null) {
    return '';
  }

  return `${durationMinutes} Min`;
}

function formatElevationSummary(elevationGainMeters: number | null, elevationLossMeters: number | null) {
  const parts: string[] = [];

  if (typeof elevationGainMeters === 'number' && Number.isFinite(elevationGainMeters)) {
    parts.push(`↑${Math.round(Math.abs(elevationGainMeters))} m`);
  }

  if (typeof elevationLossMeters === 'number' && Number.isFinite(elevationLossMeters)) {
    parts.push(`↓${Math.round(Math.abs(elevationLossMeters))} m`);
  }

  return parts.length > 0 ? ` • ${parts.join(' ')}` : '';
}

function markStampVisitedInStampsOverview(
  currentStampsOverview: StampsOverviewData | undefined,
  stampId: string,
  lastVisited: LatestVisitedStamp,
  filter?: StampOverviewFilter
) {
  if (!currentStampsOverview) {
    return currentStampsOverview;
  }

  const nextStamps = currentStampsOverview.stamps
    .map((stamp) => {
      if (stamp.ID !== stampId) {
        return stamp;
      }

      return {
        ...stamp,
        hasVisited: true,
      };
    })
    .filter((stamp) => !(filter === 'open' && stamp.ID === stampId));

  return {
    ...currentStampsOverview,
    stamps: nextStamps,
    lastVisited,
  };
}

function zoomRegion(region: Region, factor: number) {
  return {
    ...region,
    latitudeDelta: clampDelta(region.latitudeDelta * factor),
    longitudeDelta: clampDelta(region.longitudeDelta * factor),
  };
}

function normalizeSearchValue(value: string) {
  return value.trim().toLowerCase();
}

function getNowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }

  return Date.now();
}

function isLocalhostMapPerfEnabled() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return false;
  }

  const hostName = window.location.hostname;
  return hostName === 'localhost' || hostName === '127.0.0.1';
}

function shouldSkipRemotePlaceSearch(normalizedQuery: string) {
  return /^\d{1,3}$/.test(normalizedQuery);
}

function normalizeStampMarkerToken(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  const upper = trimmed.toUpperCase();
  if (upper === '--' || upper === 'P' || upper === 'POI') {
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

  const matches = upper.match(STAMP_MARKER_TOKEN_PATTERN);
  if (!matches || matches.length === 0) {
    return null;
  }

  for (const token of matches) {
    const normalized = normalizeStampMarkerToken(token);
    if (normalized) {
      return normalized;
    }
  }

  return null;
}

function stampMarkerAccessibilityLabel(
  item: StampMarkerItem,
  visualKind: StampMarkerVisualKind,
  groupActive: boolean
) {
  const number = normalizeStampMarkerToken(item.number) ?? '--';

  if (!groupActive) {
    return `${item.special ? 'Sonderstempel' : 'Stempel'} ${number}: ${item.title}, ${
      item.kind === 'visited-stamp' ? 'besucht' : 'unbesucht'
    }`;
  }

  const groupSize = Math.max(1, item.groupSize ?? 1);
  const visitedCount = Math.max(0, Math.min(groupSize, item.totalGroupStampings ?? 0));
  const groupStatus =
    (visualKind === 'visited-stamp' || visualKind === 'special-visited-stamp')
      ? 'vollständig besucht'
      : (visualKind === 'group-partial-stamp' || visualKind === 'special-group-partial-stamp')
        ? 'teilweise besucht'
        : 'unbesucht';

  return `${item.special ? 'Sonderstempel' : 'Stempel'} ${number}: ${item.title}, Wandergruppe ${groupStatus}, ${visitedCount} von ${groupSize} besucht`;
}

type SearchResultRank = {
  matchTier: number;
  matchIndex: number;
  numberDelta: number;
  titleLength: number;
};

function rankSearchResult(item: MarkerItem, normalizedQuery: string): SearchResultRank | null {
  const normalizedTitle = normalizeSearchValue(item.title);
  const normalizedDescription = normalizeSearchValue(item.description || '');
  const titleIndex = normalizedTitle.indexOf(normalizedQuery);
  const descriptionIndex = normalizedDescription.indexOf(normalizedQuery);

  if (titleIndex < 0 && descriptionIndex < 0) {
    return null;
  }

  const normalizedNumber =
    item.kind === 'parking' ? '' : normalizeSearchValue(item.number || '');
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
    return { matchTier: 0, matchIndex: 0, numberDelta, titleLength: normalizedTitle.length };
  }

  if (normalizedTitle === normalizedQuery) {
    return { matchTier: 1, matchIndex: 0, numberDelta, titleLength: normalizedTitle.length };
  }

  if (normalizedNumber && normalizedNumber.startsWith(normalizedQuery)) {
    return { matchTier: 2, matchIndex: 0, numberDelta, titleLength: normalizedTitle.length };
  }

  if (titleIndex === 0) {
    return { matchTier: 3, matchIndex: 0, numberDelta, titleLength: normalizedTitle.length };
  }

  if (titleIndex > 0) {
    // reject weak substring hits far inside the title
    if (normalizedQuery.length < 3) {
      return null;
    }

    return {
      matchTier: 4,
      matchIndex: titleIndex,
      numberDelta,
      titleLength: normalizedTitle.length,
    };
  }

  // optionally reject description-only matches completely
  return null;
}

function stampMarkerAppearance(item: StampMarkerItem, isGroupActive: boolean, groupSize: number) {
  const baseKind = resolveStampMarkerVisualKind({
    groupActive: isGroupActive,
    groupSize: item.groupSize ?? groupSize,
    personalKind: item.kind,
    totalGroupStampings: item.totalGroupStampings ?? 0,
  });
  return {
    baseKind,
    hasNotice: parseActiveNotices(item.activeNotices).length > 0,
    visualKind: item.special ? specialMarkerVisualKind(baseKind) : baseKind,
  };
}

// A new key recreates the native marker, so it belongs on the list element, see useAppendOnlyMarkers.
function stampMarkerKey(item: StampMarkerItem, isGroupActive: boolean, groupSize: number) {
  const { hasNotice, visualKind } = stampMarkerAppearance(item, isGroupActive, groupSize);
  return `${item.id}:${hasNotice}:${visualKind}`;
}

const StampMarker = React.memo(function StampMarker({
  stampItem, identifier, isGroupActive, groupSize, onSelect, selected,
}: {
  stampItem: StampMarkerItem;
  identifier: string;
  isGroupActive: boolean;
  groupSize: number;
  onSelect: (item: MarkerItem) => void;
  selected?: boolean;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const label = normalizeStampMarkerToken(stampItem.number) || '--';
  const { baseKind, hasNotice, visualKind } = stampMarkerAppearance(stampItem, isGroupActive, groupSize);
  const image = getPreGeneratedMapMarkerImageSource({ kind: visualKind, label });
  const stampType = stampItem.special ? 'special' : 'regular';
  const fill = geometry.colors[baseKind];
  const accessibilityLabel = (hasNotice ? 'Aktuelle Sperrung oder Meldung. ' : '') + stampMarkerAccessibilityLabel(
    stampItem,
    visualKind,
    isGroupActive
  );
  const groupBackground = baseKind === 'group-open-stamp' || baseKind === 'group-partial-stamp';
  const showLabel = !image || groupBackground;
  const badge = resolveMapMarkerLabelStyle(label);
  // Android draws the marker into a bitmap once. An image child loads later and would be missing from it.
  const drawsPin = Platform.OS === 'android' || (!image && Platform.OS !== 'web');
  return (
    <Marker
      accessibilityLabel={accessibilityLabel}
      noticeBadge={hasNotice}
      offlinePin={{ image: image ?? getPreGeneratedMapMarkerFallbackImageSource(visualKind), label: showLabel ? label : undefined }}
      anchor={MARKER_ANCHOR}
      coordinate={stampItem.coordinate}
      identifier={identifier}
      image={showLabel ? undefined : image}
      onPress={() => onSelect(stampItem)}
      selected={selected}
      pinType={stampType}
      pinColor={Platform.OS === 'web' ? fill : undefined}
      tracksViewChanges={false}
      appendOnly
      zIndex={markerZIndex(stampItem.kind)}>
      {showLabel && (
        <View collapsable={false} style={styles.generatedGroupMarker}>
          {drawsPin && (
            <Svg width={geometry.outputWidth} height={geometry.outputHeight} style={StyleSheet.absoluteFill} viewBox={`0 0 ${geometry.width} ${geometry.height}`}>
              <Path d={geometry.pinPath} fill={fill} stroke="#fff" strokeWidth={2} />
              {stampItem.special && <Path d={geometry.starPath} fill="#fff" />}
            </Svg>
          )}
          {image && !drawsPin && <Image resizeMode="stretch" source={image} style={styles.generatedGroupMarkerBackground} />}
          <Text allowFontScaling={false} numberOfLines={1} style={[styles.generatedGroupMarkerLabel, {
            width: badge.badgeWidth * geometry.outputWidth / geometry.width,
            fontSize: badge.fontSize * geometry.outputWidth / geometry.width,
          }]}>{label}</Text>
        </View>
      )}
    </Marker>
  );
});

const ParkingMarker = React.memo(function ParkingMarker({ item, onSelect, selected }: {
  item: ParkingMarkerItem;
  onSelect: (item: MarkerItem) => void;
  selected: boolean;
}) {
  const markerImage = getPreGeneratedMapMarkerImageSource({ kind: 'parking', label: 'P' });
  return (
    <Marker
      accessibilityLabel={`Parkplatz: ${item.title}`}
      anchor={MARKER_ANCHOR}
      coordinate={item.coordinate}
      identifier={item.id}
      image={markerImage}
      pinType="parking"
      pinColor={Platform.OS === 'web' ? geometry.colors.parking : undefined}
      onPress={() => onSelect(item)}
      selected={selected}
      tracksViewChanges={false}
      appendOnly
      zIndex={markerZIndex(item.kind)}>
      {!markerImage && <Text>P</Text>}
    </Marker>
  );
});

export default function MapScreen() {
  const glass = useControlGlass();
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const requireSignIn = useRequireSignInAction();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    stampId?: string | string[];
    parkingId?: string | string[];
    badgeGoal?: string | string[];
    goalRequest?: string | string[];
    mapRequest?: string | string[];
  }>();
  const { accessToken, canPerformWrites, currentUserProfile, isAuthenticated, isOffline, logout } = useAuth();
  const offlineVisits = useOfflineVisits();
  const bookletChoice = useBookletChoice();
  const canRecordVisit = offlineVisits.isNative ? offlineVisits.canRecord : canPerformWrites || offlineVisits.canRecord;
  const { groupUserIds, selectedFriendIds, selectedMembers } = useHikingGroup();
  const isGroupActive = selectedFriendIds.length > 0;
  const { isOnline } = useConnectivity();
  const claims = useIdTokenClaims<AuthClaims>();
  const duoTabs = useDuoTabs();
  const insets = useSafeAreaInsets();
  const appleLogoPadding = useMemo(
    () => Platform.OS === 'ios' ? getAppleLogoMapPadding(insets.bottom, duoTabs) : undefined,
    [duoTabs, insets.bottom]
  );
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // On Android the window height leaves out system bars that the map covers.
  const [screenHeight, setScreenHeight] = useState(windowHeight);
  const [searchBarWidth, setSearchBarWidth] = useState(0);
  const mapRef = useRef<MapViewRef | null>(null);
  const searchInputRef = useRef<TextInputInstance | null>(null);
  const requestedStampId = Array.isArray(params.stampId) ? params.stampId[0] : params.stampId;
  const requestedParkingId = Array.isArray(params.parkingId) ? params.parkingId[0] : params.parkingId;
  // The map stays open, so the same place can be requested again.
  const mapRequest = Array.isArray(params.mapRequest) ? params.mapRequest[0] : params.mapRequest;
  const stampRequest = `${requestedStampId}|${mapRequest}`;
  const parkingRequest = `${requestedParkingId}|${mapRequest}`;
  const [initialRegion] = useState(() => getLastMapRegion() ?? HARZ_REGION);
  const regionRef = useRef<Region>(initialRegion);
  const hasFittedInitialRegion = useRef(getLastMapRegion() !== null);
  const lastMarkerPressAtRef = useRef(0);
  const handledStampRequestRef = useRef<string | null>(null);
  const handledParkingRequestRef = useRef<string | null>(null);
  const searchBlurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authenticatedMapQuery = useMapDataQuery({
    enabled: isAuthenticated,
    groupUserIds,
  });
  const guestMapQuery = useGuestMapDataQuery({ enabled: !isAuthenticated });
  const { data, error, isPending, isPlaceholderData } = isAuthenticated
    ? authenticatedMapQuery
    : guestMapQuery;
  const [markerRegion, setMarkerRegion] = useState(initialRegion);
  const lastZoomDelta = useRef(initialRegion.longitudeDelta);
  const [region, setRegion] = useState<Region>(initialRegion);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const selectedItemIdRef = useRef<string | null>(selectedItemId);
  const [selectedExternalPlace, setSelectedExternalPlace] = useState<PlaceSearchResult | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const keyboardHeight = useKeyboardHeight();
  const [remoteSearchResults, setRemoteSearchResults] = useState<PlaceSearchResult[]>([]);
  const [isRemoteSearchLoading, setIsRemoteSearchLoading] = useState(false);
  const [remoteSearchError, setRemoteSearchError] = useState<string | null>(null);
  const { locationState, showsUserLocation, handleUserLocationChange, locateMe } = useMapLocation();
  const [stampType, setStampType] = useState<StampTypeFilter>('auto');
  const [stampTheme, setStampTheme] = useState('');
  const [visitFilter, setVisitFilter] = useState<VisitFilter>('all');
  const [showStamps, setShowStamps] = useState(true);
  const [showParking, setShowParking] = useState(true);
  const [badgeGoalId, setBadgeGoalId] = useState('');
  const activeFilterCount = [
    stampType !== 'auto', stampTheme !== '', visitFilter !== 'all', !showStamps, !showParking, badgeGoalId !== '',
  ].filter(Boolean).length;
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const mapView = useMapViewPreference();
  const [isMapViewPickerOpen, setIsMapViewPickerOpen] = useState(false);
  const requestedBadgeGoal = Array.isArray(params.badgeGoal) ? params.badgeGoal[0] : params.badgeGoal;
  // Changes with every jump from a badge, so the same goal applies again after it was removed here.
  const badgeGoalRequest = Array.isArray(params.goalRequest) ? params.goalRequest[0] : params.goalRequest;
  const goalAlbum = useBadgeAlbum(undefined, Boolean(badgeGoalId || isFilterOpen));
  const badgeGoal = goalAlbum.data?.entries.find(entry => entry.id === badgeGoalId);
  const goalStampIds = useMemo(() => badgeGoal ? badgeGoalStampIds(badgeGoal) : null, [badgeGoal]);
  const badgeGoalChoices = badgeGoalOptions(goalAlbum.data);
  // A ref, so stamp navigation can cancel the zoom before later effects of the same commit run.
  const goalFitRef = useRef(initialBadgeGoalFit);
  // Bumped on every request and cancellation so the zoom effects re-run.
  const [goalFitVersion, setGoalFitVersion] = useState(0);
  // The request whose goal is rendered; the ref runs ahead until that render commits.
  const [committedGoalFitRequest, setCommittedGoalFitRequest] = useState(0);
  const chooseBadgeGoal = useCallback((id: string) => {
    setBadgeGoalId(id);
    goalFitRef.current = id ? requestBadgeGoalFit(goalFitRef.current) : settleBadgeGoalFit(goalFitRef.current);
    setCommittedGoalFitRequest(goalFitRef.current.request);
    setGoalFitVersion(version => version + 1);
    setVisitFilter(current => visitFilterForBadgeGoal(current, id));
    setSelectedExternalPlace(null);
  }, []);
  const [isMapReady, setIsMapReady] = useState(false);
  const [isStamping, setIsStamping] = useState(false);
  const [isStampSuccessToastVisible, setIsStampSuccessToastVisible] = useState(false);
  const [isGroupStampDialogVisible, setIsGroupStampDialogVisible] = useState(false);
  const [selectedSheetHeight, setSelectedSheetHeight] = useState(0);
  const [errorBannerHeight, setErrorBannerHeight] = useState(0);
  const [selectionSheetMode, setSelectionSheetMode] = useState<SelectionSheetMode>('expanded');
  const [mapHeading, setMapHeading] = useState(0);
  const [mapPitch, setMapPitch] = useState(0);
  const [topControlsHeight, setTopControlsHeight] = useState(MAP_TOP_CONTROLS_HEIGHT);
  const [nearestRouteMetrics, setNearestRouteMetrics] = useState<RouteMetrics | null>(null);
  const suppressSheetCompactUntilRef = useRef(0);
  const cameraMoveUntilRef = useRef(0);
  const stampMarkerBuildDurationMsRef = useRef(0);
  const parkingMarkerBuildDurationMsRef = useRef(0);
  const longTaskCountRef = useRef(0);
  const maxLongTaskDurationMsRef = useRef(0);
  const showStartupLoading = (isPending && !data) || isPlaceholderData;
  const isMapOrientationDefault =
    Math.abs(normalizeHeading(mapHeading)) <= NORTH_HEADING_EPSILON && mapPitch <= FLAT_PITCH_EPSILON;
  const localhostPerfEnabled = isLocalhostMapPerfEnabled();

  useEffect(() => {
    selectedItemIdRef.current = selectedItemId;
  }, [selectedItemId]);

  const suppressSelectionSheetCompactionForProgrammaticMove = useCallback(
    (durationMs: number) => {
      suppressSheetCompactUntilRef.current = Date.now() + durationMs;
      // A move across a large map can start late and outlast its duration; it ends when the region settles.
      cameraMoveUntilRef.current = Date.now() + PROGRAMMATIC_MOVE_MAX_MS;
    },
    []
  );
  const suppressSelectionSheetCompactionForSelectionMove = useCallback(() => {
    suppressSelectionSheetCompactionForProgrammaticMove(PROGRAMMATIC_SELECTION_MOVE_SUPPRESS_MS);
  }, [suppressSelectionSheetCompactionForProgrammaticMove]);
  const suppressSelectionSheetCompactionForAutoZoom = useCallback(() => {
    suppressSelectionSheetCompactionForProgrammaticMove(PROGRAMMATIC_AUTOZOOM_SUPPRESS_MS);
  }, [suppressSelectionSheetCompactionForProgrammaticMove]);

  const fitCoordinates = useCallback((coordinates: Coordinate[]) => {
    if (!mapRef.current || coordinates.length === 0) {
      return;
    }

    if (coordinates.length === 1) {
      const [coordinate] = coordinates;
      const nextRegion = createSinglePointRegion(coordinate, 0.08);
      suppressSelectionSheetCompactionForAutoZoom();
      mapRef.current.animateToRegion(nextRegion, 250);
      return;
    }

    suppressSelectionSheetCompactionForAutoZoom();
    mapRef.current.fitToCoordinates(coordinates, {
      // MapKit adds the logo padding on top; subtract it to keep the overview zoom.
      edgePadding: appleLogoPadding ? {
        top: MAP_EDGE_PADDING.top - appleLogoPadding.top,
        right: MAP_EDGE_PADDING.right - appleLogoPadding.right,
        bottom: MAP_EDGE_PADDING.bottom - appleLogoPadding.bottom,
        left: MAP_EDGE_PADDING.left - appleLogoPadding.left,
      } : MAP_EDGE_PADDING,
      animated: true,
    });
  }, [appleLogoPadding, suppressSelectionSheetCompactionForAutoZoom]);

  const catalogStamps = data?.stamps;
  // The map data only holds currently valid stamps, but relocated ones can be opened from the list.
  const missingStampId = requestedStampId && catalogStamps && !isPlaceholderData &&
    !catalogStamps.some((stamp) => stamp.ID === requestedStampId) ? requestedStampId : undefined;
  const missingStampQuery = useStampDetailQuery(missingStampId, { groupUserIds });
  const missingStamp = missingStampQuery.data?.stamp;
  const isMissingStampLoading = Boolean(missingStampId) && missingStampQuery.isLoading;
  const stamps = useMemo<MapStamp[] | undefined>(() => {
    if (!catalogStamps || !missingStampId || missingStamp?.ID !== missingStampId) return catalogStamps;
    return [...catalogStamps, { ...missingStamp, kind: missingStamp.hasVisited ? 'visited-stamp' : 'open-stamp' }];
  }, [catalogStamps, missingStamp, missingStampId]);
  const stampItems = useMemo<StampMarkerItem[]>(() => {
    if (!stamps) {
      return [];
    }

    return stamps
      .map((stamp): StampMarkerItem | null => {
        const coordinate = extractCoordinate(stamp);
        if (!coordinate) {
          return null;
        }

        return {
          id: `stamp:${stamp.ID}`,
          kind: stamp.kind,
          coordinate,
          title: `${stamp.number || '--'} • ${stamp.name}`,
          description: stamp.description?.trim() || undefined,
          activeNotices: stamp.activeNotices,
          imageUrl: stamp.heroImageUrl?.trim() || stamp.image?.trim() || undefined,
          number: stamp.number,
          stampId: stamp.ID,
          special: isSpecialStamp(stamp),
          themes: stampThemes(stamp),
          visitedAt: stamp.visitedAt,
          groupSize: stamp.groupSize,
          totalGroupStampings: stamp.totalGroupStampings,
          stampedUserIds: stamp.stampedUserIds,
        } satisfies StampMarkerItem;
      })
      .filter((item): item is StampMarkerItem => item !== null);
  }, [stamps]);

  const parkingSpots = data?.parkingSpots;
  const parkingItems = useMemo<ParkingMarkerItem[]>(() => {
    if (!parkingSpots) {
      return [];
    }

    return parkingSpots
      .map((parkingSpot): ParkingMarkerItem | null => {
        const coordinate = extractCoordinate(parkingSpot);
        if (!coordinate) {
          return null;
        }

        return {
          id: `parking:${parkingSpot.ID}`,
          kind: 'parking',
          coordinate,
          title: parkingSpot.name?.trim() || 'Parkplatz',
          description: parkingSpot.description?.trim() || undefined,
          parkingId: parkingSpot.ID,
        } satisfies ParkingMarkerItem;
      })
      .filter((item): item is ParkingMarkerItem => item !== null);
  }, [parkingSpots]);

  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const [webParkingItems, setWebParkingItems] = useState<ParkingMarkerItem[]>([]);
  const updateWebParkingItems = useCallback((nextRegion: Region) => {
    const padded = withMarkerMargin(nextRegion, mapSize, geometry.outputWidth, geometry.outputHeight);
    const next = showParking && nextRegion.longitudeDelta < PARKING_HIDE_LONGITUDE_DELTA
      ? parkingItems.filter((item) => isCoordinateInPaddedRegion(item.coordinate, padded, 0))
      : [];
    setWebParkingItems((current) =>
      next.length === current.length && next.every((item, index) => item === current[index]) ? current : next
    );
  }, [mapSize, parkingItems, showParking]);

  useEffect(() => {
    if (Platform.OS === 'web') updateWebParkingItems(regionRef.current);
  }, [updateWebParkingItems]);

  const updateMapRegion = useCallback((nextRegion: Region) => {
    const previousRegion = regionRef.current;
    regionRef.current = nextRegion;
    lastZoomDelta.current = nextRegion.longitudeDelta;
    rememberMapRegion(nextRegion);
    if (Platform.OS === 'web') {
      const wasDetailed = previousRegion.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA;
      const isDetailed = nextRegion.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA;
      if (!wasDetailed && !isDetailed) return;
      startTransition(() => {
        if (wasDetailed !== isDetailed) setRegion(nextRegion);
        updateWebParkingItems(nextRegion);
      });
      return;
    }

    if (nextRegion.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA) {
      setMarkerRegion(current => previousRegion.longitudeDelta >= MAP_DETAIL_LONGITUDE_DELTA
        ? nextRegion : markerWindowRegion(current, nextRegion));
    }
    setRegion(nextRegion);
  }, [updateWebParkingItems]);

  const specialStampsVisible = isMapStampVisible({ special: true, type: stampType, longitudeDelta: region.longitudeDelta,
    explicitFilter: Boolean(stampTheme || searchQuery.trim() || visitFilter !== 'all' || badgeGoalId) });
  const revealedSpecialStampId = stampType === 'auto' && !specialStampsVisible &&
    stampItems.some((item) => item.special && item.id === selectedItemId) ? selectedItemId : null;
  // Stamps that match the active filters at any zoom; automatic special stamps are only
  // shown at detail zoom and are filtered by zoom below.
  const filterMatchingStampItems = useMemo(() => {
    return stampItems.filter((item) => {
      if ((item.special ? stampType === 'regular' : stampType === 'special') ||
        (stampTheme && !item.themes.includes(stampTheme))) return false;
      if (!showStamps) {
        return false;
      }

      if (badgeGoalId && !matchesBadgeGoal({ ID: item.stampId, number: item.number, hasVisited: item.kind === 'visited-stamp' }, badgeGoal, goalStampIds)) {
        return false;
      }

      return matchesMapVisitFilter(item.kind, visitFilter);
    });
  }, [showStamps, stampItems, visitFilter, stampType, stampTheme, badgeGoalId, badgeGoal, goalStampIds]);
  const visibleStampItems = useMemo(() => filterMatchingStampItems.filter(item =>
    !item.special || specialStampsVisible || revealedSpecialStampId === item.id
  ), [filterMatchingStampItems, specialStampsVisible, revealedSpecialStampId]);
  // Automatic special stamps only stay visible at detail zoom without an explicit filter.
  const specialsDetailOnly = !isMapStampVisible({ special: true, type: stampType, longitudeDelta: Infinity,
    explicitFilter: Boolean(stampTheme || searchQuery.trim() || visitFilter !== 'all' || badgeGoalId) });
  const nearestTargets = useMemo(() => nearestMarkerTargets(
    filterMatchingStampItems, showParking ? parkingItems : [], specialsDetailOnly
  ), [filterMatchingStampItems, parkingItems, showParking, specialsDetailOnly]);

  const parkingVisibleAtZoom = region.longitudeDelta < PARKING_HIDE_LONGITUDE_DELTA;
  const nativeDetail = Platform.OS !== 'web' && parkingVisibleAtZoom;
  const markerWindow = nativeDetail ? markerRegion : null;
  const pinnedStampId = markerWindow && selectedItemId && visibleStampItems.some(item =>
    item.id === selectedItemId && item.special && !isCoordinateInPaddedRegion(item.coordinate, markerWindow, 0.5)
  ) ? selectedItemId : null;
  const viewportStampItems = useMemo(
    () => markersInWindow(visibleStampItems, markerWindow, pinnedStampId),
    [visibleStampItems, markerWindow, pinnedStampId]
  );

  const visibleParkingItems = useMemo(
    () => showParking && parkingVisibleAtZoom ? parkingItems : [],
    [parkingItems, parkingVisibleAtZoom, showParking]
  );

  const viewportParkingItems = useMemo(
    () => Platform.OS === 'web' && parkingVisibleAtZoom && showParking
      ? webParkingItems
      : markersInWindow(visibleParkingItems, markerWindow, selectedItemId),
    [markerWindow, parkingVisibleAtZoom, selectedItemId, showParking, visibleParkingItems, webParkingItems]
  );

  const visibleItems = useMemo<MarkerItem[]>(
    () => [...visibleStampItems, ...visibleParkingItems],
    [visibleParkingItems, visibleStampItems]
  );
  const allItems = useMemo<MarkerItem[]>(
    () => [...stampItems, ...parkingItems],
    [parkingItems, stampItems]
  );

  // Web skips region state updates for pans at the same detail level.
  const [emptyViewport, setEmptyViewport] = useState(false);
  const checkViewport = useCallback((bounds: Region) => {
    // After crossing the zoom threshold, wait for the matching marker list.
    const markersMatchZoom = parkingVisibleAtZoom === (bounds.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA);
    setEmptyViewport(hasFittedInitialRegion.current && markersMatchZoom && isMapViewportEmpty(visibleItems, bounds));
  }, [parkingVisibleAtZoom, visibleItems]);

  useEffect(() => {
    checkViewport(regionRef.current);
  }, [checkViewport]);

  const canResetFilters = activeFilterCount > 0 || searchQuery.trim() !== '';

  function resetFilters() {
    setShowStamps(true);
    setShowParking(true);
    setVisitFilter('all');
    setStampTheme('');
    setStampType('auto');
    setSearchQuery('');
    chooseBadgeGoal('');
  }

  // Zoom out only as far as the nearest matching points; reset filters when none match.
  function showNearestMarkers() {
    let targets = nearestTargets;
    // Reset only when no point matches the filters at any zoom.
    if (!targets.length) {
      resetFilters();
      targets = nearestMarkerTargets(stampItems, parkingItems, true);
    }
    const { latitude, longitude } = regionRef.current;
    const plan = planNearestMarkerView(targets, { latitude, longitude }, NEAREST_MARKER_COUNT);
    if (plan.length === 1) {
      suppressSelectionSheetCompactionForAutoZoom();
      mapRef.current?.animateToRegion(centeredPointRegion(plan[0]), 250);
      return;
    }
    fitCoordinates(plan);
  }

  const handleMarkerPress = useCallback(
    (item: MarkerItem) => {
      lastMarkerPressAtRef.current = Date.now();
      // The keyboard would cover the sheet of the pressed marker.
      if (Platform.OS !== 'web') {
        setIsSearchFocused(false);
        Keyboard.dismiss();
      }
      setSelectedExternalPlace(null);
      const isSameSelectedItem = selectedItemIdRef.current === item.id;
      if (!isSameSelectedItem) {
        setSelectionSheetMode('expanded');
      }
      selectedItemIdRef.current = item.id;
      setSelectedItemId(item.id);
      const targetDelta = Math.min(regionRef.current.longitudeDelta, SELECTION_TARGET_DELTA);
      suppressSelectionSheetCompactionForSelectionMove();
      const nextRegion = createPointRegionAtVerticalRatio(
        item.coordinate,
        targetDelta,
        SELECTION_TARGET_VERTICAL_RATIO,
        scaleLatitudeDeltaForRegion(regionRef.current, targetDelta)
      );
      mapRef.current?.animateToRegion(nextRegion, 260);
    },
    [suppressSelectionSheetCompactionForSelectionMove]
  );

  const stampMarkerElements = useMemo(() => {
    const buildStartMs = getNowMs();
    const elements = viewportStampItems.map((item) => (
      <StampMarker
        key={stampMarkerKey(item, isGroupActive, groupUserIds.length)}
        identifier={item.id}
        stampItem={item}
        groupSize={groupUserIds.length}
        isGroupActive={isGroupActive}
        onSelect={handleMarkerPress}
      />
    ));
    stampMarkerBuildDurationMsRef.current = getNowMs() - buildStartMs;
    return elements;
  }, [groupUserIds.length, handleMarkerPress, isGroupActive, viewportStampItems]);

  const selectedStampMarkerElements = useMemo(
    () => selectMapMarker(stampMarkerElements, selectedItemId),
    [stampMarkerElements, selectedItemId]
  );
  const selectedParkingMarkerElements = useMemo(() => {
    const buildStartMs = getNowMs();
    const elements = viewportParkingItems.map((item) => (
      <ParkingMarker
        key={item.id}
        item={item}
        onSelect={handleMarkerPress}
        selected={selectedItemId === item.id}
      />
    ));
    parkingMarkerBuildDurationMsRef.current = getNowMs() - buildStartMs;
    return elements;
  }, [handleMarkerPress, selectedItemId, viewportParkingItems]);
  const mapMarkers = useAppendOnlyMarkers(useMemo(() => [
    ...selectedStampMarkerElements,
    ...selectedParkingMarkerElements,
    ...(selectedExternalPlace ? [
      <Marker
        anchor={MARKER_ANCHOR}
        coordinate={{
          latitude: selectedExternalPlace.latitude,
          longitude: selectedExternalPlace.longitude,
        }}
        key={`external-selected:${selectedExternalPlace.placeId}`}
        pinColor="#8d5f34"
        appendOnly
        zIndex={40}
      />,
    ] : []),
  ], [selectedExternalPlace, selectedParkingMarkerElements, selectedStampMarkerElements]));

  useEffect(() => {
    if (!localhostPerfEnabled || typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
      return;
    }

    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.entryType !== 'longtask') {
          continue;
        }

        longTaskCountRef.current += 1;
        maxLongTaskDurationMsRef.current = Math.max(maxLongTaskDurationMsRef.current, entry.duration);
      }
    });

    try {
      observer.observe({ entryTypes: ['longtask'] });
    } catch {
      observer.disconnect();
      return undefined;
    }

    return () => {
      observer.disconnect();
    };
  }, [localhostPerfEnabled]);

  useEffect(() => {
    if (!localhostPerfEnabled || typeof window === 'undefined') {
      return;
    }

    const intervalId = window.setInterval(() => {
      const performanceWithMemory = performance as Performance & {
        memory?: { usedJSHeapSize?: number };
      };
      const heapUsedBytes = performanceWithMemory.memory?.usedJSHeapSize;
      const heapUsedMb = typeof heapUsedBytes === 'number' ? (heapUsedBytes / (1024 * 1024)).toFixed(1) : 'n/a';
      const queryCount = queryClient.getQueryCache().getAll().length;
      const stampBuildMs = stampMarkerBuildDurationMsRef.current.toFixed(1);
      const parkingBuildMs = parkingMarkerBuildDurationMsRef.current.toFixed(1);
      const longTaskCount = longTaskCountRef.current;
      const maxLongTaskMs = maxLongTaskDurationMsRef.current.toFixed(1);
      const markerBuildSlow =
        stampMarkerBuildDurationMsRef.current >= WEB_MARKER_BUILD_WARN_MS ||
        parkingMarkerBuildDurationMsRef.current >= WEB_MARKER_BUILD_WARN_MS;
      const longTaskSlow = maxLongTaskDurationMsRef.current >= WEB_LONG_TASK_WARN_MS;

      console.debug(
        `[map perf] heap=${heapUsedMb}MB stampsRendered=${viewportStampItems.length}/${visibleStampItems.length}/${stampItems.length} parkingRendered=${viewportParkingItems.length}/${visibleParkingItems.length}/${parkingItems.length} markerBuildMs(stamp=${stampBuildMs},parking=${parkingBuildMs}) longTasks(count=${longTaskCount},maxMs=${maxLongTaskMs}) queries=${queryCount}`
      );

      if (markerBuildSlow || longTaskSlow) {
        console.warn(
          `[map perf][warn] slow-frame markerBuildMs(stamp=${stampBuildMs},parking=${parkingBuildMs}) longTasks(count=${longTaskCount},maxMs=${maxLongTaskMs})`
        );
      }

      longTaskCountRef.current = 0;
      maxLongTaskDurationMsRef.current = 0;
    }, WEB_MARKER_DIAGNOSTIC_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    localhostPerfEnabled,
    parkingItems.length,
    queryClient,
    stampItems.length,
    viewportParkingItems.length,
    viewportStampItems.length,
    visibleParkingItems.length,
    visibleStampItems.length,
  ]);

  const selectedItem = useMemo(
    () => allItems.find((item) => item.id === selectedItemId) ?? null,
    [allItems, selectedItemId]
  );

  useEffect(() => {
    return () => {
      if (searchBlurTimeoutRef.current) {
        clearTimeout(searchBlurTimeoutRef.current);
        searchBlurTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!selectedItemId) {
      return;
    }

    const itemStillExists = allItems.some((item) => item.id === selectedItemId);
    if (!itemStillExists) {
      setSelectedItemId(null);
    }
  }, [allItems, selectedItemId]);

  // Close the sheet when a changed filter hides the selected point. Only filter changes count: a stamp
  // visited while "Unbesucht" is active keeps its sheet, and so does parking hidden by the zoom level.
  const filterKey = JSON.stringify([stampType, stampTheme, visitFilter, showStamps, showParking, badgeGoalId]);
  const checkedFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (checkedFilterKeyRef.current === filterKey) return;
    checkedFilterKeyRef.current = filterKey;
    if (!selectedItem) return;
    const matchesFilters = selectedItem.kind === 'parking'
      ? showParking
      : filterMatchingStampItems.some((item) => item.id === selectedItem.id);
    if (!matchesFilters) setSelectedItemId(null);
  }, [filterKey, filterMatchingStampItems, selectedItem, showParking]);

  useEffect(() => {
    if (!selectedItem) {
      setSelectionSheetMode('expanded');
    }
  }, [selectedItem]);

  useEffect(() => {
    // The web map only knows its width once mounted, so its initial zoom is a guess.
    // Runs before the effects below, so a requested stamp, parking spot or badge goal still wins.
    if (Platform.OS === 'web' && isMapReady && hasFittedInitialRegion.current) {
      mapRef.current?.animateToRegion(initialRegion, 0);
    }
  }, [initialRegion, isMapReady]);

  useEffect(() => {
    // A pending badge goal fits the map to its stamps instead.
    if (!shouldFitInitialViewport({ ready: isMapReady && Boolean(data), fitted: hasFittedInitialRegion.current, goalFit: goalFitRef.current })) {
      return;
    }

    // So does a jump to a requested point: a zoom started during the fit animation gets lost on the web.
    if (
      (requestedStampId && handledStampRequestRef.current !== stampRequest &&
        (isPlaceholderData || isMissingStampLoading || stampItems.some((item) => item.stampId === requestedStampId))) ||
      (requestedParkingId && handledParkingRequestRef.current !== parkingRequest &&
        (isPlaceholderData || parkingItems.some((item) => item.parkingId === requestedParkingId)))
    ) {
      return;
    }

    const coordinates = [...stampItems, ...parkingItems].map((item) => item.coordinate);
    if (coordinates.length > 0) {
      fitCoordinates(coordinates);
      hasFittedInitialRegion.current = true;
    }
  }, [data, fitCoordinates, goalFitVersion, isMapReady, isMissingStampLoading, isPlaceholderData, parkingItems, parkingRequest, requestedParkingId, requestedStampId, stampItems, stampRequest]);

  const localSearchResults = useMemo(() => {
    const normalizedQuery = normalizeSearchValue(searchQuery);
    if (!normalizedQuery) {
      return [];
    }

    return visibleItems
      .map((item, originalIndex) => {
        const rank = rankSearchResult(item, normalizedQuery);
        if (!rank) {
          return null;
        }

        return { item, originalIndex, rank };
      })
      .filter((entry): entry is { item: MarkerItem; originalIndex: number; rank: SearchResultRank } => entry !== null)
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

        if (left.rank.titleLength !== right.rank.titleLength) {
          return left.rank.titleLength - right.rank.titleLength;
        }

        return left.originalIndex - right.originalIndex;
      })
      .slice(0, SEARCH_RESULT_LIMIT)
      .map((entry) => entry.item);
  }, [searchQuery, visibleItems]);

  // Points hidden by the zoom level alone do not count, so the hint only blames filters that cause the empty result.
  const filtersHideSearchMatches = useMemo(() => {
    const normalizedQuery = normalizeSearchValue(searchQuery);
    if (!normalizedQuery || localSearchResults.length > 0) return false;
    const matchingStampIds = new Set(filterMatchingStampItems.map((item) => item.id));
    return stampItems.some((item) => !matchingStampIds.has(item.id) && rankSearchResult(item, normalizedQuery)) ||
      (!showParking && parkingVisibleAtZoom && parkingItems.some((item) => rankSearchResult(item, normalizedQuery)));
  }, [filterMatchingStampItems, localSearchResults, parkingItems, parkingVisibleAtZoom, searchQuery, showParking, stampItems]);

  useEffect(() => {
    if (!isSearchFocused) {
      setRemoteSearchResults([]);
      setIsRemoteSearchLoading(false);
      setRemoteSearchError(null);
      return;
    }

    const normalizedQuery = normalizeSearchValue(searchQuery);
    if (
      !isOnline ||
      normalizedQuery.length < REMOTE_PLACE_SEARCH_MIN_QUERY_LENGTH ||
      !accessToken ||
      shouldSkipRemotePlaceSearch(normalizedQuery)
    ) {
      setRemoteSearchResults([]);
      setIsRemoteSearchLoading(false);
      setRemoteSearchError(null);
      return;
    }

    let isCancelled = false;
    setIsRemoteSearchLoading(true);
    setRemoteSearchError(null);

    const timeoutId = setTimeout(() => {
      void (async () => {
        try {
          const nextResults = await searchPlacesByName(accessToken, {
            query: searchQuery,
            latitude: regionRef.current.latitude,
            longitude: regionRef.current.longitude,
            limit: SEARCH_RESULT_LIMIT,
          });

          if (isCancelled) {
            return;
          }

          setRemoteSearchResults(nextResults);
          setRemoteSearchError(null);
        } catch (nextError) {
          if (isCancelled) {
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
  }, [accessToken, isOnline, isSearchFocused, logout, searchQuery]);

  const nearestCounterpart = useMemo<NearestCounterpart | null>(() => {
    if (!selectedItem) {
      return null;
    }

    if (selectedItem.kind === 'parking') {
      if (stampItems.length === 0) {
        return null;
      }

      let nearestStamp: StampMarkerItem | null = null;
      let nearestDistance = Number.POSITIVE_INFINITY;

      for (const stampItem of stampItems) {
        if (stampItem.stampId === missingStampId) continue;
        const distanceKm = haversineDistanceKm(selectedItem.coordinate, stampItem.coordinate);
        if (distanceKm < nearestDistance) {
          nearestDistance = distanceKm;
          nearestStamp = stampItem;
        }
      }

      if (!nearestStamp || !Number.isFinite(nearestDistance)) {
        return null;
      }

      return {
        kind: 'stamp',
        title: nearestStamp.title,
        fromPoiId: selectedItem.parkingId,
        toPoiId: nearestStamp.stampId,
        distanceKm: nearestDistance,
      };
    }

    if (parkingItems.length === 0) {
      return null;
    }

    let nearestParking: ParkingMarkerItem | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (const parkingItem of parkingItems) {
      const distanceKm = haversineDistanceKm(selectedItem.coordinate, parkingItem.coordinate);
      if (distanceKm < nearestDistance) {
        nearestDistance = distanceKm;
        nearestParking = parkingItem;
      }
    }

    if (!nearestParking || !Number.isFinite(nearestDistance)) {
      return null;
    }

    return {
      kind: 'parking',
      title: nearestParking.title,
      fromPoiId: selectedItem.stampId,
      toPoiId: nearestParking.parkingId,
      distanceKm: nearestDistance,
    };
  }, [missingStampId, parkingItems, selectedItem, stampItems]);

  useEffect(() => {
    let isMounted = true;
    setNearestRouteMetrics(null);

    if (!selectedItem || !nearestCounterpart) {
      return () => {
        isMounted = false;
      };
    }

    if (!isOnline || !accessToken) {
      return () => {
        isMounted = false;
      };
    }

    const authToken: string = accessToken;
    const counterpart: NearestCounterpart = nearestCounterpart;

    async function loadNearestRouteMetrics() {
      try {
        const metrics = await fetchRouteMetrics(
          authToken,
          counterpart.fromPoiId,
          counterpart.toPoiId,
          counterpart.distanceKm
        );

        if (!isMounted) {
          return;
        }

        setNearestRouteMetrics(metrics);
      } catch {
        // Without route metrics the straight-line distance stays visible.
      }
    }

    void loadNearestRouteMetrics();

    return () => {
      isMounted = false;
    };
  }, [accessToken, isOnline, nearestCounterpart, selectedItem]);

  const nearestCounterpartMeta = useMemo(() => {
    if (!nearestCounterpart) {
      return null;
    }

    const distanceText = formatDistance(
      nearestRouteMetrics?.distanceKm ?? nearestCounterpart.distanceKm,
      !nearestRouteMetrics || nearestRouteMetrics.isStraightLine
    );
    const elevationGainMeters = nearestRouteMetrics?.elevationGainMeters ?? null;
    const elevationLossMeters = nearestRouteMetrics?.elevationLossMeters ?? null;
    const durationText =
      nearestRouteMetrics?.durationMinutes !== null && nearestRouteMetrics?.durationMinutes !== undefined
        ? ` • ${formatDuration(nearestRouteMetrics.durationMinutes)}`
        : '';

    if (nearestCounterpart.kind === 'parking') {
      const hmParts: string[] = [];
      if (typeof elevationGainMeters === 'number' && Number.isFinite(elevationGainMeters)) {
        hmParts.push(`↑${Math.round(Math.abs(elevationGainMeters))} m`);
      }
      if (typeof elevationLossMeters === 'number' && Number.isFinite(elevationLossMeters)) {
        hmParts.push(`↓${Math.round(Math.abs(elevationLossMeters))} m`);
      }

      const distanceAndHm =
        hmParts.length > 0 ? `${distanceText} • ${hmParts.join(' ')}` : distanceText;
      return `Parken: ${distanceAndHm} • ${nearestCounterpart.title}`;
    }

    const infoText = `${distanceText}${durationText}${formatElevationSummary(
      elevationGainMeters,
      elevationLossMeters
    )}`;
    return `Stempel: ${nearestCounterpart.title} • ${infoText}`;
  }, [nearestCounterpart, nearestRouteMetrics]);

  const sheetBottomOffset = getMapSheetBottomOffset(insets.bottom, duoTabs);
  // Wide iPad windows center everything in one column, like the tour editor.
  const padColumn = Platform.OS === 'ios' && Platform.isPad
    ? getPadMapColumn(windowWidth, insets.left, insets.right)
    : undefined;
  // Beside a centered sheet the zoom buttons keep their place if they fit.
  const zoomFitsBesideSheet = padColumn != null && padColumn.left >= 16 + Design.touch + ZOOM_CONTROLS_GAP;
  const externalSheetHeight = selectedExternalPlace ? 136 : 0;
  const zoomControlsBottomOffset =
    sheetBottomOffset +
    (zoomFitsBesideSheet
      ? ZOOM_CONTROLS_GAP
      : selectedItem
      ? selectedSheetHeight + ZOOM_CONTROLS_GAP
      : externalSheetHeight > 0
        ? externalSheetHeight + ZOOM_CONTROLS_GAP
        : ZOOM_CONTROLS_GAP);
  // Keep the web map credits visible above whatever covers the map bottom.
  const attributionBottomOffset =
    selectedItem || selectedExternalPlace
      ? zoomControlsBottomOffset
      : error && !data
        ? sheetBottomOffset + errorBannerHeight + ZOOM_CONTROLS_GAP
        : undefined;
  // Elsewhere keep the search, popovers and selection on one side of the fold in a wide window.
  const mapColumn = padColumn ?? (duoTabs
    ? getDuoMapColumn(windowWidth, windowHeight, insets.left, insets.right)
    : undefined);
  const mapColumnLeft = padColumn?.left ?? 16;
  const filterPopoverWidth = Math.min(300, mapColumn?.maxWidth ?? Math.max(windowWidth - 32, 0));
  const filterPopoverRight = mapColumn
    ? windowWidth - insets.left - mapColumnLeft - mapColumn.maxWidth
    : Math.max(insets.right + 16, Platform.OS === 'web' ? (windowWidth - FLOATING_BAR_MAX_WIDTH) / 2 : 0);
  const topOverlayContentOffset =
    insets.top + MAP_TOP_CONTROLS_TOP + topControlsHeight + MAP_TOP_CONTROLS_CLEARANCE;
  const popoverAreaStyle = {
    top: topOverlayContentOffset, right: filterPopoverRight, bottom: insets.bottom + FILTER_POPOVER_BOTTOM_GAP, width: filterPopoverWidth,
  };

  function openOfflineMaps() {
    router.push({
      pathname: '/offline-maps',
      params: { latitude: String(region.latitude), longitude: String(region.longitude) },
    } as never);
  }

  const syncMapOrientation = useCallback(async () => {
    if (!mapRef.current) {
      return;
    }

    try {
      const camera = await mapRef.current.getCamera();
      setMapHeading(camera.heading);
      setMapPitch(camera.pitch);
    } catch {
      // Ignore native map camera read errors.
    }
  }, []);

  const zoomBy = useCallback(
    (zoomDelta: number) => {
      void triggerHaptic('mapControl');
      const map = mapRef.current;
      if (!map) {
        return;
      }

      void (async () => {
        try {
          const camera = await map.getCamera();
          if (typeof camera.zoom === 'number' && Number.isFinite(camera.zoom)) {
            const nextZoom = Math.max(CAMERA_MIN_ZOOM, Math.min(CAMERA_MAX_ZOOM, camera.zoom + zoomDelta));
            suppressSelectionSheetCompactionForAutoZoom();
            map.animateCamera(
              {
                center: camera.center,
                zoom: nextZoom,
              },
              { duration: Platform.OS === 'web' ? 250 : 180 }
            );
            return;
          }
        } catch {
          // Fall back to region animation when camera zoom is unavailable.
        }

        const nextRegion = zoomRegion(regionRef.current, 2 ** -zoomDelta);
        suppressSelectionSheetCompactionForAutoZoom();
        map.animateToRegion(nextRegion, Platform.OS === 'web' ? 250 : 180);
      })();
    },
    [suppressSelectionSheetCompactionForAutoZoom]
  );

  const handleLocateMePress = useCallback(async () => {
    void triggerHaptic('mapControl');
    const coordinate = await locateMe();
    if (!coordinate) {
      Alert.alert('Standort nicht verfügbar', 'Prüfe deine Standortfreigabe in den Systemeinstellungen. Du kannst die Karte auch ohne Standort nutzen.');
      return;
    }

    const targetDelta = Math.min(regionRef.current.longitudeDelta, LOCATE_ME_TARGET_DELTA);
    const nextRegion = createSinglePointRegion(coordinate, targetDelta);
    suppressSelectionSheetCompactionForAutoZoom();
    mapRef.current?.animateToRegion(nextRegion, 260);
  }, [locateMe, suppressSelectionSheetCompactionForAutoZoom]);

  const handleStampVisit = useCallback(async () => {
    if (
      !selectedItem ||
      selectedItem.kind === 'parking' ||
      !canCreateMapVisit(selectedItem.kind) ||
      isStamping
    ) {
      return;
    }

    if (!isAuthenticated) {
      requireSignIn('Melde dich an, um Besuche an Stempelstellen zu speichern.');
      return;
    }

    if (!accessToken) {
      return;
    }

    const chosenStamp = stamps?.find((stamp) => stamp.ID === selectedItem.stampId);
    if (bookletChoice.hasChoice && chosenStamp && await bookletChoice.chooseBooklets([chosenStamp]) !== 'primary') return;

    if (offlineVisits.canRecord) {
      const localStamp = stamps?.find((stamp) => stamp.ID === selectedItem.stampId);
      if (!localStamp) return;
      setIsStamping(true);
      try {
        await offlineVisits.record(localStamp);
        void triggerHaptic('success', getStampLandingDelay());
        setIsStampSuccessToastVisible(isOffline);
      } catch (error) {
        void triggerHaptic('error');
        Alert.alert('Besuch nicht gespeichert', error instanceof Error ? error.message : 'Bitte erneut versuchen.');
      } finally { setIsStamping(false); }
      return;
    }

    const stampId = selectedItem.stampId;
    const nowIsoTimestamp = new Date().toISOString();
    const optimisticVisitId = `optimistic-${stampId}-${Date.now()}`;
    const stampSnapshot =
      stamps?.find((stamp) => stamp.ID === stampId) ?? null;
    const optimisticVisit: VisitStamping = {
      ID: optimisticVisitId,
      stamp_ID: stampId,
      stamp: {
        ID: stampId,
        number: stampSnapshot?.number || '--',
        name: stampSnapshot?.name || selectedItem.title,
      },
      visitedAt: nowIsoTimestamp,
      createdAt: nowIsoTimestamp,
    };
    const mapDataKey = queryKeys.mapData(claims?.sub, groupUserIds);
    const stampsOverviewKey = queryKeys.stampsOverview(claims?.sub, groupUserIds);
    const filteredStampsOverviewKeys = STAMP_OVERVIEW_FILTERS_TO_SYNC_AFTER_VISIT.map((filter) => ({
      filter,
      queryKey: queryKeys.stampsOverviewByFilter(claims?.sub, filter, groupUserIds),
    }));
    const profileOverviewKey = queryKeys.profileOverview(claims?.sub);
    const stampDetailKey = queryKeys.stampDetail(claims?.sub, stampId, groupUserIds);
    const optimisticLastVisited: LatestVisitedStamp = {
      stampId,
      stampNumber: stampSnapshot?.number,
      stampName: stampSnapshot?.name || selectedItem.title,
      visitedAt: nowIsoTimestamp,
    };
    let rollbackOptimisticUpdates = () => undefined;

    try {
      requireOnlineForWrite(canPerformWrites);
      setIsStamping(true);

      await Promise.all([
        queryClient.cancelQueries({ queryKey: mapDataKey }),
        queryClient.cancelQueries({ queryKey: stampsOverviewKey }),
        ...filteredStampsOverviewKeys.map(({ queryKey }) => queryClient.cancelQueries({ queryKey })),
        queryClient.cancelQueries({ queryKey: profileOverviewKey }),
        queryClient.cancelQueries({ queryKey: stampDetailKey }),
        cancelStampListQueries(queryClient, claims?.sub),
      ]);

      const previousMapData = queryClient.getQueryData<MapData>(mapDataKey);
      const previousStampsOverview = queryClient.getQueryData<StampsOverviewData>(stampsOverviewKey);
      const previousFilteredStampsOverviews = filteredStampsOverviewKeys.map(({ queryKey }) => ({
        queryKey,
        value: queryClient.getQueryData<StampsOverviewData>(queryKey),
      }));
      const previousProfileOverview = queryClient.getQueryData<ProfileOverviewData>(profileOverviewKey);
      const previousStampDetail = queryClient.getQueryData<StampDetailData>(stampDetailKey);

      const rollbackQueryData = <T,>(queryKey: readonly unknown[], previousValue: T | undefined) => {
        if (previousValue === undefined) {
          queryClient.removeQueries({ queryKey, exact: true });
          return;
        }

        queryClient.setQueryData<T>(queryKey, previousValue);
      };

      // Also moves the profile progress, so the profile update below sees the stamp as visited.
      const rollbackVisitCount = shiftCachedVisitCount(queryClient, claims?.sub, stampId, 1);
      rollbackOptimisticUpdates = () => {
        rollbackVisitCount();
        rollbackQueryData(mapDataKey, previousMapData);
        rollbackQueryData(stampsOverviewKey, previousStampsOverview);
        previousFilteredStampsOverviews.forEach(({ queryKey, value }) => {
          rollbackQueryData(queryKey, value);
        });
        rollbackQueryData(profileOverviewKey, previousProfileOverview);
        rollbackQueryData(stampDetailKey, previousStampDetail);
        // Snapshots may predate changes that succeeded meanwhile; resync from the server.
        void invalidateVisitQueries(queryClient);
      };

      queryClient.setQueryData<MapData>(mapDataKey, (currentMapData) => {
        if (!currentMapData) {
          return currentMapData;
        }

        let hasUpdatedStamp = false;
        const nextStamps = currentMapData.stamps.map((stamp) => {
          if (stamp.ID !== stampId) {
            return stamp;
          }

          hasUpdatedStamp = true;
          return {
            ...stamp,
            hasVisited: true,
            visitedAt: nowIsoTimestamp,
            kind: 'visited-stamp' as const,
          };
        });

        if (!hasUpdatedStamp) {
          return currentMapData;
        }

        return {
          ...currentMapData,
          stamps: nextStamps,
        };
      });

      queryClient.setQueryData<StampsOverviewData>(stampsOverviewKey, (currentStampsOverview) => {
        return markStampVisitedInStampsOverview(currentStampsOverview, stampId, optimisticLastVisited);
      });
      filteredStampsOverviewKeys.forEach(({ filter, queryKey }) => {
        queryClient.setQueryData<StampsOverviewData>(queryKey, (currentStampsOverview) => {
          return markStampVisitedInStampsOverview(currentStampsOverview, stampId, optimisticLastVisited, filter);
        });
      });

      queryClient.setQueryData<ProfileOverviewData>(profileOverviewKey, (currentProfileOverview) => {
        if (!currentProfileOverview) {
          return currentProfileOverview;
        }

        const stampBeforeUpdate = currentProfileOverview.stamps.find((stamp) => stamp.ID === stampId);
        const wasVisited = Boolean(stampBeforeUpdate?.hasVisited);
        let hasUpdatedStamp = false;
        const nextStamps = currentProfileOverview.stamps.map((stamp) => {
          if (stamp.ID !== stampId) {
            return stamp;
          }

          hasUpdatedStamp = true;
          return {
            ...stamp,
            hasVisited: true,
          };
        });

        const nextVisitedCount = !wasVisited && hasUpdatedStamp
          ? Math.min(currentProfileOverview.totalCount, currentProfileOverview.visitedCount + 1)
          : currentProfileOverview.visitedCount;
        const nextOpenCount = Math.max(0, currentProfileOverview.totalCount - nextVisitedCount);
        const nextCompletionPercent =
          currentProfileOverview.totalCount > 0
            ? Math.round((nextVisitedCount / currentProfileOverview.totalCount) * 100)
            : 0;
        const nextLatestVisit = {
          id: optimisticVisitId,
          stampId,
          stampNumber: stampSnapshot?.number,
          stampName: stampSnapshot?.name || selectedItem.title,
          visitedAt: nowIsoTimestamp,
          heroImageUrl: stampSnapshot?.heroImageUrl || stampSnapshot?.image,
        };
        const nextStampings = upsertTimelineEntry(getProfileTimelineEntries(currentProfileOverview), nextLatestVisit);

        return {
          ...currentProfileOverview,
          visitedCount: nextVisitedCount,
          openCount: nextOpenCount,
          completionPercent: nextCompletionPercent,
          stamps: nextStamps,
          stampings: nextStampings,
          latestVisits: nextStampings.slice(0, 3),
        };
      });

      queryClient.setQueryData<StampDetailData>(stampDetailKey, (currentDetail) => {
        if (currentDetail) {
          const hasVisitAlready = currentDetail.myVisits.some((visit) => visit.ID === optimisticVisit.ID);
          return {
            ...currentDetail,
            stamp: {
              ...currentDetail.stamp,
              hasVisited: true,
              visitedAt: nowIsoTimestamp,
            },
            myVisits: hasVisitAlready ? currentDetail.myVisits : [optimisticVisit, ...currentDetail.myVisits],
          };
        }

        if (!stampSnapshot) {
          return currentDetail;
        }

        return {
          stamp: {
            ...stampSnapshot,
            hasVisited: true,
            visitedAt: nowIsoTimestamp,
          },
          nearbyStamps: [],
          nearbyParking: [],
          friendVisits: [],
          myVisits: [optimisticVisit],
          myNote: null,
        };
      });

      void triggerHaptic('success', getStampLandingDelay());
      const createdStamping = await createStamping(accessToken, stampId);
      if (createdStamping.ID && claims?.sub) publishStampingSuccess({ owner: claims.sub, visitIds: [createdStamping.ID] });
      const persistedVisitTimestamp =
        createdStamping.visitedAt || createdStamping.createdAt || nowIsoTimestamp;
      const persistedVisit: VisitStamping = {
        ...createdStamping,
        stamp_ID: createdStamping.stamp_ID || stampId,
        stamp: createdStamping.stamp || optimisticVisit.stamp,
        visitedAt: createdStamping.visitedAt || persistedVisitTimestamp,
        createdAt: createdStamping.createdAt || persistedVisitTimestamp,
      };
      const persistedLastVisited: LatestVisitedStamp = {
        ...optimisticLastVisited,
        visitedAt: persistedVisit.visitedAt,
      };

      queryClient.setQueryData<MapData>(mapDataKey, (currentMapData) => {
        if (!currentMapData) {
          return currentMapData;
        }

        return {
          ...currentMapData,
          stamps: currentMapData.stamps.map((stamp) => {
            if (stamp.ID !== stampId) {
              return stamp;
            }

            return {
              ...stamp,
              hasVisited: true,
              visitedAt: persistedVisit.visitedAt,
              kind: 'visited-stamp' as const,
            };
          }),
        };
      });

      queryClient.setQueryData<StampsOverviewData>(stampsOverviewKey, (currentStampsOverview) => {
        if (!currentStampsOverview) {
          return currentStampsOverview;
        }

        return {
          ...currentStampsOverview,
          lastVisited: persistedLastVisited,
        };
      });
      filteredStampsOverviewKeys.forEach(({ filter, queryKey }) => {
        queryClient.setQueryData<StampsOverviewData>(queryKey, (currentStampsOverview) => {
          return markStampVisitedInStampsOverview(currentStampsOverview, stampId, persistedLastVisited, filter);
        });
      });

      queryClient.setQueryData<ProfileOverviewData>(profileOverviewKey, (currentProfileOverview) => {
        if (!currentProfileOverview) {
          return currentProfileOverview;
        }

        const nextStampings = replaceTimelineEntry(
          getProfileTimelineEntries(currentProfileOverview),
          optimisticVisitId,
          {
            id: persistedVisit.ID,
            stampId,
            stampNumber: stampSnapshot?.number,
            stampName: stampSnapshot?.name || selectedItem.title,
            visitedAt: persistedVisit.visitedAt,
            heroImageUrl: stampSnapshot?.heroImageUrl || stampSnapshot?.image,
          }
        );

        return {
          ...currentProfileOverview,
          stampings: nextStampings,
          latestVisits: nextStampings.slice(0, 3),
        };
      });

      queryClient.setQueryData<StampDetailData>(stampDetailKey, (currentDetail) => {
        if (currentDetail) {
          const visitsWithoutOptimistic = currentDetail.myVisits.filter(
            (visit) => visit.ID !== optimisticVisitId
          );
          const hasPersistedVisitAlready = visitsWithoutOptimistic.some(
            (visit) => visit.ID === persistedVisit.ID
          );
          const nextVisits = hasPersistedVisitAlready
            ? visitsWithoutOptimistic
            : [persistedVisit, ...visitsWithoutOptimistic];

          return {
            ...currentDetail,
            stamp: {
              ...currentDetail.stamp,
              hasVisited: true,
              visitedAt: persistedVisit.visitedAt,
            },
            myVisits: nextVisits,
          };
        }

        if (!stampSnapshot) {
          return currentDetail;
        }

        return {
          stamp: {
            ...stampSnapshot,
            hasVisited: true,
            visitedAt: persistedVisit.visitedAt,
          },
          nearbyStamps: [],
          nearbyParking: [],
          friendVisits: [],
          myVisits: [persistedVisit],
          myNote: null,
        };
      });

      await invalidateVisitQueries(queryClient);
      void queryClient
        .prefetchQuery({
          queryKey: stampDetailKey,
          queryFn: () => fetchStampDetail(accessToken, stampId, claims?.sub, groupUserIds),
        })
        .catch(() => undefined);

    } catch (nextError) {
      rollbackOptimisticUpdates();
      void triggerHaptic('error');
      if (isNetworkUnavailableError(nextError)) {
        Alert.alert('Offline', nextError.message);
        return;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return;
      }

      Alert.alert(
        'Stempeln fehlgeschlagen',
        nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
      );
    } finally {
      setIsStamping(false);
    }
  }, [
    accessToken,
    bookletChoice,
    canPerformWrites,
    offlineVisits,
    isOffline,
    claims?.sub,
    groupUserIds,
    isAuthenticated,
    isStamping,
    logout,
    queryClient,
    requireSignIn,
    selectedItem,
    stamps,
  ]);

  const focusItemOnMap = useCallback((item: MarkerItem) => {
    if (searchBlurTimeoutRef.current) {
      clearTimeout(searchBlurTimeoutRef.current);
      searchBlurTimeoutRef.current = null;
    }
    lastMarkerPressAtRef.current = Date.now();
    setSelectedExternalPlace(null);
    if (selectedItemId !== item.id) {
      setSelectionSheetMode('expanded');
    }
    setSelectedItemId(item.id);
    setSearchQuery('');
    setIsSearchFocused(false);
    searchInputRef.current?.blur();
    const targetDelta = Math.min(regionRef.current.longitudeDelta, SEARCH_TARGET_DELTA);
    const nextRegion = createPointRegionAtVerticalRatio(
      item.coordinate,
      targetDelta,
      SELECTION_TARGET_VERTICAL_RATIO,
      scaleLatitudeDeltaForRegion(regionRef.current, targetDelta)
    );

    suppressSelectionSheetCompactionForSelectionMove();
    mapRef.current?.animateToRegion(nextRegion, 260);
  }, [selectedItemId, suppressSelectionSheetCompactionForSelectionMove]);

  const focusExternalPlaceOnMap = useCallback((place: PlaceSearchResult) => {
    if (searchBlurTimeoutRef.current) {
      clearTimeout(searchBlurTimeoutRef.current);
      searchBlurTimeoutRef.current = null;
    }
    lastMarkerPressAtRef.current = Date.now();
    setSelectedItemId(null);
    setSelectedExternalPlace(place);
    setIsSearchFocused(false);
    setSearchQuery(place.name);
    searchInputRef.current?.blur();
    const targetDelta = Math.min(regionRef.current.longitudeDelta, SEARCH_TARGET_DELTA);
    const nextRegion = createPointRegionAtVerticalRatio(
      { latitude: place.latitude, longitude: place.longitude },
      targetDelta,
      SELECTION_TARGET_VERTICAL_RATIO,
      scaleLatitudeDeltaForRegion(regionRef.current, targetDelta)
    );
    mapRef.current?.animateToRegion(nextRegion, 260);
  }, []);

  const handleOpenExternalPlaceInGoogleMaps = useCallback(async () => {
    if (!selectedExternalPlace) {
      return;
    }

    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${selectedExternalPlace.latitude},${selectedExternalPlace.longitude}`
    )}`;

    try {
      await Linking.openURL(url);
    } catch (nextError) {
      Alert.alert(
        'Google Maps konnte nicht geöffnet werden',
        nextError instanceof Error ? nextError.message : 'Unknown error'
      );
    }
  }, [selectedExternalPlace]);

  const handleStartSelectedParkingNavigation = useCallback(async () => {
    if (!selectedItem || selectedItem.kind !== 'parking') {
      return;
    }

    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${selectedItem.coordinate.latitude},${selectedItem.coordinate.longitude}`
    )}`;

    try {
      await Linking.openURL(url);
    } catch (nextError) {
      Alert.alert(
        'Google Maps konnte nicht geöffnet werden',
        nextError instanceof Error ? nextError.message : 'Unknown error'
      );
    }
  }, [selectedItem]);

  useEffect(() => {
    if (!requestedStampId) {
      handledStampRequestRef.current = null;
      return;
    }

    if (!isMapReady || handledStampRequestRef.current === stampRequest) {
      return;
    }

    const requestedItem = stampItems.find((item) => item.stampId === requestedStampId);
    if (!requestedItem) {
      return;
    }

    const filters = filtersForRequestedStamp(requestedItem, stampType, stampTheme);
    setStampType(filters.type);
    setStampTheme(filters.theme);
    setShowStamps(true);
    setVisitFilter(current => matchesMapVisitFilter(requestedItem.kind, current) ? current : 'all');
    // A badge goal could hide the requested stamp.
    chooseBadgeGoal('');
    hasFittedInitialRegion.current = true;
    focusItemOnMap(requestedItem);
    setSelectionSheetMode('expanded');
    handledStampRequestRef.current = stampRequest;
  }, [chooseBadgeGoal, focusItemOnMap, isMapReady, requestedStampId, stampItems, stampRequest, stampTheme, stampType]);

  useEffect(() => {
    if (!shouldApplyRequestedBadgeGoal(requestedBadgeGoal, requestedStampId, isAuthenticated) || !requestedBadgeGoal) return;
    // Start from a clean filter set so only the badge goal narrows the map, as in the list.
    chooseBadgeGoal(requestedBadgeGoal);
    setStampType('auto');
    setStampTheme('');
    setVisitFilter('all');
    setShowStamps(true);
    setSearchQuery('');
    setSelectedItemId(null);
  }, [badgeGoalRequest, chooseBadgeGoal, isAuthenticated, requestedBadgeGoal, requestedStampId]);

  useEffect(() => {
    // Guests have no badge album, so a goal would hide every stamp.
    if (!isAuthenticated && (badgeGoalId || isBadgeGoalFitPending(goalFitRef.current))) chooseBadgeGoal('');
  }, [badgeGoalId, chooseBadgeGoal, isAuthenticated]);

  useEffect(() => {
    if (!isBadgeGoalFitReady(goalFitRef.current, committedGoalFitRequest) || !isMapReady || !badgeGoal || !stampItems.length) return;
    goalFitRef.current = settleBadgeGoalFit(goalFitRef.current);
    hasFittedInitialRegion.current = true;
    // Bring the goal stamps that the current filters show into view.
    fitCoordinates(visibleStampItems.map(item => item.coordinate));
  }, [badgeGoal, committedGoalFitRequest, fitCoordinates, goalFitVersion, isMapReady, stampItems, visibleStampItems]);

  useEffect(() => {
    if (!requestedParkingId) {
      handledParkingRequestRef.current = null;
      return;
    }

    if (!isMapReady || handledParkingRequestRef.current === parkingRequest) {
      return;
    }

    const requestedItem = parkingItems.find((item) => item.parkingId === requestedParkingId);
    if (!requestedItem) {
      return;
    }

    setShowParking(true);
    hasFittedInitialRegion.current = true;
    focusItemOnMap(requestedItem);
    setSelectionSheetMode('expanded');
    handledParkingRequestRef.current = parkingRequest;
  }, [focusItemOnMap, isMapReady, parkingItems, parkingRequest, requestedParkingId]);

  const handleRegionChangeComplete = useCallback((nextRegion: Region) => {
    cameraMoveUntilRef.current = 0;
    updateMapRegion(nextRegion);
    checkViewport(nextRegion);
    void syncMapOrientation();
  }, [checkViewport, syncMapOrientation, updateMapRegion]);

  const handleRegionChange = useCallback((nextRegion: Region) => {
    if (nativeDetail && nextRegion.longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA) {
      // Skip transient mounts during rapid zoom-out. Slow pinches and pans
      // still preload, and the settled callback always reconciles the window.
      const previousDelta = lastZoomDelta.current;
      lastZoomDelta.current = nextRegion.longitudeDelta;
      if (nextRegion.longitudeDelta <= previousDelta * 1.03) {
        setMarkerRegion(current => markerWindowRegion(current, nextRegion));
      }
    }
    // Keep the last settled camera as the reference for sheet gestures and empty-state checks.
    if (Platform.OS === 'web' && parkingVisibleAtZoom) updateWebParkingItems(nextRegion);
    if (!selectedItem || selectionSheetMode === 'compact') {
      return;
    }

    if (Date.now() < Math.max(suppressSheetCompactUntilRef.current, cameraMoveUntilRef.current)) {
      return;
    }

    // Zooming in around a point beside the center moves the center too. As long as the new view stays
    // inside the settled one, nobody panned the map away.
    const latitudeThreshold = Math.max(
      SHEET_COMPACT_MIN_CENTER_SHIFT_DEGREES,
      nextRegion.latitudeDelta * SHEET_COMPACT_CENTER_SHIFT_RATIO
    ) + Math.max(0, regionRef.current.latitudeDelta - nextRegion.latitudeDelta) / 2;
    const longitudeThreshold = Math.max(
      SHEET_COMPACT_MIN_CENTER_SHIFT_DEGREES,
      nextRegion.longitudeDelta * SHEET_COMPACT_CENTER_SHIFT_RATIO
    ) + Math.max(0, regionRef.current.longitudeDelta - nextRegion.longitudeDelta) / 2;
    const hasMeaningfulCenterShift =
      Math.abs(nextRegion.latitude - regionRef.current.latitude) > latitudeThreshold ||
      Math.abs(nextRegion.longitude - regionRef.current.longitude) > longitudeThreshold;

    if (!hasMeaningfulCenterShift) {
      return;
    }

    setSelectionSheetMode('compact');
  }, [nativeDetail, parkingVisibleAtZoom, selectedItem, selectionSheetMode, updateWebParkingItems]);

  const handleSelectionSheetToggleExpand = useCallback(() => {
    setSelectionSheetMode('expanded');
  }, []);

  const handleResetOrientationPress = useCallback(() => {
    suppressSelectionSheetCompactionForAutoZoom();
    mapRef.current?.animateCamera(
      {
        heading: 0,
        pitch: 0,
      },
      { duration: 220 }
    );
    setMapHeading(0);
    setMapPitch(0);
  }, [suppressSelectionSheetCompactionForAutoZoom]);

  const selectionPrimaryActionLabel = useMemo(() => {
    if (!selectedItem) {
      return undefined;
    }

    return getMapPrimaryActionLabel({
      isAuthenticated,
      isStamping,
      kind: selectedItem.kind,
    });
  }, [isAuthenticated, isStamping, selectedItem]);

  const selectionPrimaryActionDisabled = useMemo(() => {
    if (!selectedItem) {
      return true;
    }

    if (selectedItem.kind === 'parking') {
      return false;
    }

    return (
      isStamping ||
      (isAuthenticated && (!accessToken || !canRecordVisit))
    );
  }, [accessToken, canRecordVisit, isAuthenticated, isStamping, selectedItem]);

  const showGroupStampAction =
    isAuthenticated &&
    isGroupActive &&
    Boolean(selectedItem && selectedItem.kind !== 'parking');

  const selectionPrimaryActionPress = useCallback(() => {
    if (!selectedItem) {
      return;
    }

    if (selectedItem.kind === 'parking') {
      handleStartSelectedParkingNavigation();
      return;
    }

    if (!isAuthenticated) {
      router.push('/login' as never);
      return;
    }

    void handleStampVisit();
  }, [handleStampVisit, handleStartSelectedParkingNavigation, isAuthenticated, router, selectedItem]);

  const selectionMetadata = useMemo(() => {
    if (!selectedItem) {
      return undefined;
    }

    const visitMetadata =
      selectedItem.kind === 'parking'
        ? selectedItem.description?.trim()
        : formatVisitDate(selectedItem.visitedAt)
          ? `Besucht am ${formatVisitDate(selectedItem.visitedAt)}`
          : 'Noch kein Besuchsdatum vorhanden.';
    return nearestCounterpartMeta || visitMetadata;
  }, [nearestCounterpartMeta, selectedItem]);

  const handleGroupStampPress = useCallback(() => {
    if (!selectedItem || selectedItem.kind === 'parking') {
      return;
    }

    setIsGroupStampDialogVisible(true);
  }, [selectedItem]);

  const showEmptyViewport = isMapReady && data && !isPlaceholderData &&
    !selectedItem && !selectedExternalPlace && !isSearchFocused && !isFilterOpen &&
    emptyViewport && allItems.length > 0;

  const showOfflineSearchHint =
    isSearchFocused &&
    !isOnline &&
    normalizeSearchValue(searchQuery).length >= REMOTE_PLACE_SEARCH_MIN_QUERY_LENGTH &&
    !shouldSkipRemotePlaceSearch(normalizeSearchValue(searchQuery));

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'web' || typeof document === 'undefined') {
        return undefined;
      }

      const preventPagePinch = (event: TouchEvent) => {
        if (event.touches.length >= 2) {
          preventCancelableDefault(event);
        }
      };
      const listenerOptions = { capture: true, passive: false } as const;

      document.addEventListener('touchmove', preventPagePinch, listenerOptions);
      document.addEventListener('gesturestart', preventCancelableDefault, listenerOptions);
      document.addEventListener('gesturechange', preventCancelableDefault, listenerOptions);
      document.addEventListener('gestureend', preventCancelableDefault, listenerOptions);

      return () => {
        document.removeEventListener('touchmove', preventPagePinch, listenerOptions);
        document.removeEventListener('gesturestart', preventCancelableDefault, listenerOptions);
        document.removeEventListener('gesturechange', preventCancelableDefault, listenerOptions);
        document.removeEventListener('gestureend', preventCancelableDefault, listenerOptions);
      };
    }, [])
  );

  const searchResults = isSearchFocused &&
  (localSearchResults.length > 0 ||
    remoteSearchResults.length > 0 ||
    isRemoteSearchLoading ||
    remoteSearchError ||
    showOfflineSearchHint || searchQuery.trim().length > 0) ? (
    <View style={[styles.searchResultsPopover, Platform.OS !== 'web' && {
      // Android only scrolls inside the parent's bounds, so the list sits on the full-size overlay.
      top: insets.top + MAP_TOP_CONTROLS_TOP + SEARCH_RESULTS_TOP, left: mapColumnLeft, right: undefined, width: searchBarWidth, zIndex: 1,
      maxHeight: Math.max(120, screenHeight - Math.max(sheetBottomOffset, keyboardHeight + 12) - insets.top - MAP_TOP_CONTROLS_TOP - SEARCH_RESULTS_TOP),
    }]}>
      <MapSearchResults>
      {filtersHideSearchMatches ? (
        <Text accessibilityLiveRegion="polite" style={styles.searchStatusText}>Aktive Filter blenden passende Kartenpunkte aus. Ändere die Filter, um sie zu finden.</Text>
      ) : searchQuery.trim().length > 0 && localSearchResults.length === 0 && remoteSearchResults.length === 0 && !isRemoteSearchLoading && !remoteSearchError && !showOfflineSearchHint ? (
        <Text accessibilityLiveRegion="polite" style={styles.searchStatusText}>Keine Treffer. Versuche eine andere Nummer oder einen Ortsnamen.</Text>
      ) : null}
      {localSearchResults.length > 0 ? <Text style={styles.searchSectionTitle}>Kartenpunkte</Text> : null}
      {localSearchResults.map((item) => (
        <Pressable
          key={item.id}
          onPress={() => focusItemOnMap(item)}
          style={({ pressed }) => [styles.searchResultRow, pressed && styles.pressed]}>
          <Text numberOfLines={1} style={styles.searchResultTitle}>
            {item.title}
          </Text>
          <Text numberOfLines={1} style={styles.searchResultMeta}>
            {item.kind === 'parking' ? 'Parkplatz' : item.kind === 'visited-stamp' ? 'Besucht' : 'Unbesucht'}
          </Text>
        </Pressable>
      ))}
      {remoteSearchResults.length > 0 ? <Text style={styles.searchSectionTitle}>Orte</Text> : null}
      {remoteSearchResults.map((place) => (
        <Pressable
          key={`external:${place.placeId}`}
          onPress={() => focusExternalPlaceOnMap(place)}
          style={({ pressed }) => [styles.searchResultRow, pressed && styles.pressed]}>
          <Text numberOfLines={1} style={styles.searchResultTitle}>
            {place.name}
          </Text>
          <Text numberOfLines={1} style={styles.searchResultMeta}>
            {place.formattedAddress || 'Ort'}
          </Text>
        </Pressable>
      ))}
      {isRemoteSearchLoading ? (
        <Text style={styles.searchStatusText}>Suche Orte...</Text>
      ) : null}
      {showOfflineSearchHint ? (
        <Text style={styles.searchStatusText}>Offline: nur lokale Treffer werden angezeigt.</Text>
      ) : null}
      {!isRemoteSearchLoading && remoteSearchError ? (
        <Text style={styles.searchStatusText}>{remoteSearchError}</Text>
      ) : null}
      </MapSearchResults>
    </View>
  ) : null;

  return (
    <View style={styles.screen} onLayout={({ nativeEvent: { layout } }) => {
      if (Platform.OS === 'web') setMapSize({ width: layout.width, height: layout.height });
      else setScreenHeight(layout.height);
    }}>
      {showStartupLoading ? (
        <View style={[styles.refreshBadge, { top: topOverlayContentOffset }]}>
          <Text style={styles.refreshBadgeText}>
            Lade Kartenpunkte...
          </Text>
        </View>
      ) : null}
      <StampingSuccessToast
        message="Besuch auf diesem Gerät gespeichert."
        onHide={() => setIsStampSuccessToastVisible(false)}
        topOffset={topOverlayContentOffset}
        visible={isStampSuccessToastVisible}
      />
      <MapView
        attributionPlacement="below-zoom"
        attributionBottomOffset={attributionBottomOffset}
        ref={mapRef}
        initialRegion={initialRegion}
        mapView={mapView}
        mapPadding={appleLogoPadding}
        onMapReady={() => {
          setIsMapReady(true);
          void syncMapOrientation();
        }}
        onUserLocationChange={handleUserLocationChange}
        onPress={() => {
          if (Date.now() - lastMarkerPressAtRef.current < 250) {
            return;
          }

          setSelectedItemId(null);
          setSelectedExternalPlace(null);
          setIsSearchFocused(false);
          if (Platform.OS !== 'web') Keyboard.dismiss();
        }}
        onRegionChangeComplete={handleRegionChangeComplete}
        onRegionChange={nativeDetail || (Platform.OS === 'web' && showParking && parkingVisibleAtZoom) ||
          (selectedItem && selectionSheetMode === 'expanded') ? handleRegionChange : undefined}
        showsCompass={false}
        showsUserLocation={showsUserLocation}
        showsMyLocationButton={false}
        style={StyleSheet.absoluteFill}
        toolbarEnabled={false}>
        {mapMarkers}
      </MapView>
      <MapStatusBarScrim mapView={mapView} />

      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.overlayUiLayer, (duoTabs || padColumn) && { left: insets.left, right: insets.right }]}>
        <View
          pointerEvents="box-none"
          onLayout={({ nativeEvent }) => setTopControlsHeight(nativeEvent.layout.height)}
          style={[styles.topControls, mapColumn, padColumn && styles.topControlsSingleRow, { top: insets.top + MAP_TOP_CONTROLS_TOP }]}
          testID="map-top-controls">
          <View style={[styles.primaryControlsRow, padColumn && styles.primaryControlsSingleRow]} testID="map-primary-controls-row">
            <View style={styles.searchBarWrap} onLayout={({ nativeEvent }) => setSearchBarWidth(nativeEvent.layout.width)}>
              <View style={[styles.searchBar, glass.style]}>
                {glass.background(styles.searchBar.borderRadius)}
                <ClearableSearchInput standalone
                  ref={searchInputRef}
                  onBlur={() => {
                    if (searchBlurTimeoutRef.current) {
                      clearTimeout(searchBlurTimeoutRef.current);
                    }

                    searchBlurTimeoutRef.current = setTimeout(() => {
                      setIsSearchFocused(false);
                      searchBlurTimeoutRef.current = null;
                    }, 140);
                  }}
                  onChangeText={setSearchQuery}
                  onFocus={() => {
                    if (searchBlurTimeoutRef.current) {
                      clearTimeout(searchBlurTimeoutRef.current);
                      searchBlurTimeoutRef.current = null;
                    }

                    // A new search starts without the previous selection and its sheet.
                    setSelectedItemId(null);
                    setSelectedExternalPlace(null);
                    setIsSearchFocused(true);
                  }}
                  accessibilityLabel="Stempelstellen und Parkplätze suchen"
                  returnKeyType="search"
                  placeholder={isAuthenticated ? "Stempel oder Ort" : "Stempel oder Parkplatz suchen"}
                  // Glass lets the map through, which is too bright for the muted color in the dark design.
                  placeholderTextColor={glass.enabled && colors.scheme === 'dark' ? colors.app.textSecondary : colors.app.textMuted}
                  style={styles.searchInput}
                  value={searchQuery}
                />
              </View>

              {Platform.OS === 'web' ? searchResults : null}
            </View>
            {isAuthenticated ? <GroupSelector glassBackground cornerRadius={padColumn && styles.filterButton.borderRadius} testID="map-header-group-selector" /> : null}
          </View>

          <View style={[styles.secondaryControlsRow, padColumn && styles.secondaryControlsSingleRow]} testID="map-secondary-controls-row">
            {badgeGoalId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={badgeGoal ? `Abzeichenziel ${badgeGoal.name} entfernen` : 'Abzeichenziel entfernen'}
                onPress={() => chooseBadgeGoal('')}
                style={({ pressed }) => [styles.goalChip, glass.style, pressed && styles.pressed]}
                testID="map-badge-goal-chip">
                {glass.background(styles.goalChip.borderRadius)}
                <Feather color={colors.app.primary} name="award" size={14} />
                <Text numberOfLines={1} style={styles.goalChipLabel}>
                  {badgeGoal ? `Ziel: ${badgeGoal.name}` : goalAlbum.error ? 'Ziel nicht geladen' : 'Ziel wird geladen …'}
                </Text>
                <Feather color={colors.app.textMuted} name="x" size={14} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kartenansicht wählen"
              accessibilityState={{ expanded: isMapViewPickerOpen }}
              onPress={() => setIsMapViewPickerOpen(true)}
              style={({ pressed }) => [styles.mapViewButton, glass.style, pressed && styles.pressed]}
              testID="map-view-button">
              {glass.background(styles.mapViewButton.borderRadius)}
              <Feather color={colors.app.text} name="layers" size={16} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={activeFilterCount ? `Kartenfilter öffnen, ${activeFilterCount} Filter aktiv` : 'Kartenfilter öffnen'}
              accessibilityState={{ expanded: isFilterOpen }}
              onPress={() => setIsFilterOpen(true)}
              style={({ pressed }) => [styles.filterButton, padColumn && styles.filterButtonSingleRow, glass.style, pressed && styles.pressed]}>
              {glass.background(styles.filterButton.borderRadius)}
              <Feather color={colors.app.text} name="sliders" size={14} />
              <Text style={styles.filterButtonLabel}>Filter</Text>
              {activeFilterCount > 0 && <Text style={styles.filterBadge}>{activeFilterCount}</Text>}
            </Pressable>
          </View>
        </View>

        {Platform.OS !== 'web' ? searchResults : null}

        {!isMapOrientationDefault ? (
          <View style={[styles.compassControl, { top: topOverlayContentOffset }]} testID="map-orientation-reset">
            <Pressable accessibilityRole="button" accessibilityLabel="Kartenausrichtung zurücksetzen" onPress={handleResetOrientationPress} style={({ pressed }) => [styles.zoomButton, glass.style, pressed && styles.pressed]}>
              {glass.background(styles.zoomButton.borderRadius)}
              <Feather color={colors.ink('#2e3a2e')} name="compass" size={18} />
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.zoomControls, { bottom: zoomControlsBottomOffset }]}>
          {Platform.OS !== 'web' && !selectedItem && !selectedExternalPlace ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Offline-Karten öffnen"
              onPress={openOfflineMaps}
              style={({ pressed }) => [styles.zoomButton, glass.style, pressed && styles.pressed]}>
              {glass.background(styles.zoomButton.borderRadius)}
              <Feather color={colors.app.text} name="download-cloud" size={19} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityLabel="Standort freigeben und anzeigen"
            accessibilityState={{ busy: locationState === 'loading', disabled: locationState === 'loading' }}
            accessibilityRole="button"
            disabled={locationState === 'loading'}
            onPress={handleLocateMePress}
            style={({ pressed }) => [
              styles.zoomButton, glass.style,
              locationState === 'loading' && styles.disabledControl,
              pressed && styles.pressed,
            ]}>
            {glass.background(styles.zoomButton.borderRadius)}
            <Feather color={colors.app.primary} name="crosshair" size={19} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Karte vergrößern" onPress={() => zoomBy(1)} style={({ pressed }) => [styles.zoomButton, glass.style, pressed && styles.pressed]}>
            {glass.background(styles.zoomButton.borderRadius)}
            <Text style={styles.zoomButtonLabel}>+</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Karte verkleinern" onPress={() => zoomBy(-1)} style={({ pressed }) => [styles.zoomButton, glass.style, pressed && styles.pressed]}>
            {glass.background(styles.zoomButton.borderRadius)}
            <Text style={styles.zoomButtonLabel}>−</Text>
          </Pressable>
        </View>

        {selectedItem ? (
          <MapSelectionSheet
            column={mapColumn}
            bottomOffset={sheetBottomOffset}
            mode={selectionSheetMode}
            item={{
              kind: selectedItem.kind,
              title: selectedItem.title,
              activeNotices: selectedItem.activeNotices,
              description:
                selectedItem.kind === 'parking' ? undefined : selectedItem.description,
              imageUrl: selectedItem.imageUrl,
            }}
            groupStatus={isGroupActive && selectedItem.kind !== 'parking' ? {
              item: {
                hasVisited: selectedItem.kind === 'visited-stamp',
                stampedUserIds: selectedItem.stampedUserIds,
                totalGroupStampings: selectedItem.totalGroupStampings,
              },
              groupMembers: selectedMembers,
              currentUser: currentUserProfile ?? undefined,
              groupSize: selectedItem.groupSize ?? groupUserIds.length,
            } : undefined}
            metadata={selectionMetadata}
            onPrimaryActionPress={
              showGroupStampAction ? undefined : selectionPrimaryActionPress
            }
            primaryActionDisabled={
              showGroupStampAction ? undefined : selectionPrimaryActionDisabled
            }
            primaryActionLabel={
              showGroupStampAction ? undefined : selectionPrimaryActionLabel
            }
            enablePrimaryStampAnimation={
              !showGroupStampAction &&
              isAuthenticated &&
              selectedItem.kind !== 'parking'
            }
            groupActionDisabled={
              showGroupStampAction ? !accessToken || !canPerformWrites : undefined
            }
            groupActionLabel={showGroupStampAction ? 'Gruppe stempeln' : undefined}
            onGroupActionPress={
              showGroupStampAction ? handleGroupStampPress : undefined
            }
            onDetailsPress={() =>
              selectedItem.kind === 'parking'
                ? router.push(`/parking/${selectedItem.parkingId}` as never)
                : isStaticWebsite
                  ? void openStaticStampArticle(selectedItem.stampId)
                  : router.push(`/stamps/${selectedItem.stampId}` as never)
            }
            onHeightChange={setSelectedSheetHeight}
            onToggleExpand={handleSelectionSheetToggleExpand}
          />
        ) : null}
        {!selectedItem && selectedExternalPlace ? (
          <View style={[styles.externalPlaceSheet, mapColumn, { bottom: sheetBottomOffset }]}>
            <Text numberOfLines={1} style={styles.externalPlaceTitle}>
              {selectedExternalPlace.name}
            </Text>
            <Text numberOfLines={2} style={styles.externalPlaceMeta}>
              {selectedExternalPlace.formattedAddress || 'Externer Ort'}
            </Text>
            <Pressable
              onPress={() => void handleOpenExternalPlaceInGoogleMaps()}
              style={({ pressed }) => [styles.externalPlaceButton, pressed && styles.pressed]}>
              <Text style={styles.externalPlaceButtonLabel}>In Google Maps öffnen</Text>
            </Pressable>
          </View>
        ) : null}

        {showEmptyViewport ? (
          <View style={[styles.emptyBanner, padColumn, padColumn && styles.emptyBannerCentered, { bottom: zoomControlsBottomOffset }]}>
            <Text accessibilityLiveRegion="polite" style={styles.emptyBannerText}>
              Keine Kartenpunkte in diesem Ausschnitt
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={nearestTargets.length ? 'Nächste Kartenpunkte anzeigen' : 'Filter entfernen und nächste Kartenpunkte anzeigen'}
              hitSlop={8}
              onPress={showNearestMarkers}
              style={({ pressed }) => [styles.emptyBannerButton, pressed && styles.pressed]}>
              <Text style={styles.resetLabel}>{nearestTargets.length ? 'Nächste zeigen' : 'Filter entfernen'}</Text>
            </Pressable>
          </View>
        ) : null}

        {error && !data ? (
          <View
            onLayout={(event) => setErrorBannerHeight(event.nativeEvent.layout.height)}
            style={[styles.mapBanner, padColumn, { bottom: sheetBottomOffset }]}>
            <Text style={styles.mapBannerTitle}>Karte konnte nicht geladen werden</Text>
            <Text style={styles.errorBannerBody}>{error.message}</Text>
          </View>
        ) : null}
      </View>

      {selectedItem && selectedItem.kind !== 'parking' ? (
        <GroupStampDialog
          currentUserAlreadyStamped={selectedItem.kind === 'visited-stamp'}
          includeCurrentUser={selectedItem.kind === 'open-stamp'}
          onClose={() => setIsGroupStampDialogVisible(false)}
          onSuccess={() => setIsGroupStampDialogVisible(false)}
          stampId={selectedItem.stampId}
          stampName={selectedItem.title}
          visible={isGroupStampDialogVisible}
        />
      ) : null}

      <MapViewPicker
        areaStyle={popoverAreaStyle}
        onClose={() => setIsMapViewPickerOpen(false)}
        onOpenOfflineMaps={openOfflineMaps}
        visible={isMapViewPickerOpen}
      />

      <Modal accessibilityLabel="Kartenfilter" animationType="fade" onRequestClose={() => setIsFilterOpen(false)} transparent visible={isFilterOpen}>
        <View style={styles.modalBackdrop}>
          <DialogBackdrop popover />
          <Pressable accessibilityLabel="Schließen" accessibilityRole="button" onPress={() => setIsFilterOpen(false)} style={StyleSheet.absoluteFill} />
          <View testID="map-filter-area" pointerEvents="box-none" style={[styles.filterPopoverArea, popoverAreaStyle]}>
            <View style={styles.filterPopover}>
              <Text accessibilityRole="header" style={styles.filterTitle}>Kartenfilter</Text>
              <ScrollView testID="map-filter-options" persistentScrollbar style={styles.filterBody} contentContainerStyle={styles.filterBodyContent}>
                {searchQuery.trim() ? (
                  <Text style={styles.toggleHint}>
                    Suche „{searchQuery.trim()}“ ist noch aktiv. Die Filter gelten auch für Kartenpunkte in der Suche, nicht für Orte.
                  </Text>
                ) : null}
                <StampCatalogFilters automatic bleed={FILTER_POPOVER_INSET} type={stampType} theme={stampTheme}
                  themes={[...new Set(stampItems.flatMap(item => item.themes))].sort()}
                  onTypeChange={setStampType} onThemeChange={setStampTheme} />
                <Text style={styles.filterSectionLabel}>Status</Text>
                <View style={styles.filterChipRow}>
                  {(isAuthenticated ? VISIT_FILTERS : VISIT_FILTERS.filter((filter) => filter.key === 'all')).map((filter) => {
                    const disabled = !showStamps;
                    const isActive = visitFilter === filter.key;

                    return (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: isActive, disabled }}
                        aria-pressed={isActive}
                        disabled={disabled}
                        key={filter.key}
                        onPress={() => setVisitFilter(filter.key)}
                        style={({ pressed }) => [
                          styles.filterChip,
                          isActive && styles.filterChipActive,
                          disabled && styles.filterChipDisabled,
                          pressed && !disabled && styles.pressed,
                        ]}>
                        <Text
                          style={[
                            styles.filterChipLabel,
                            isActive && styles.filterChipLabelActive,
                            disabled && styles.filterChipLabelDisabled,
                          ]}>
                          {filter.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {isAuthenticated ? (
                  <>
                    <Text style={styles.filterSectionLabel}>Abzeichenziel</Text>
                    {goalAlbum.data ? (
                      <StampFilterScroll surface={colors.app.surface} bleed={FILTER_POPOVER_INSET}>
                        {[{ id: '', name: 'Kein Ziel' }, ...badgeGoalChoices].map((entry) => {
                          const isActive = badgeGoalId === entry.id;
                          return (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ selected: isActive }}
                              aria-pressed={isActive}
                              key={entry.id || 'none'}
                              onPress={() => {
                                chooseBadgeGoal(entry.id);
                                if (entry.id) setShowStamps(true);
                              }}
                              style={({ pressed }) => [styles.filterChip, isActive && styles.filterChipActive, pressed && styles.pressed]}>
                              <Text style={[styles.filterChipLabel, isActive && styles.filterChipLabelActive]}>{entry.name}</Text>
                            </Pressable>
                          );
                        })}
                      </StampFilterScroll>
                    ) : (
                      <Text style={styles.toggleHint}>
                        {goalAlbum.error ? 'Abzeichen konnten nicht geladen werden.' : 'Abzeichen werden geladen …'}
                      </Text>
                    )}
                    {badgeGoalId ? <Text style={styles.toggleHint}>Zeigt nur unbesuchte Stempelstellen, die zum Abzeichen fehlen.</Text> : null}
                  </>
                ) : null}

                <Text style={styles.filterSectionLabel}>Inhalt</Text>
                <View style={styles.toggleList}>
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel="Stempelstellen anzeigen"
                    accessibilityState={{ checked: showStamps }}
                    aria-checked={showStamps}
                    {...checkableKeyboardProps(() => setShowStamps((current) => !current))}
                    onPress={() => setShowStamps((current) => !current)}
                    style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}>
                    <Text style={styles.toggleLabel}>Stempel</Text>
                    <View style={[styles.togglePill, showStamps && styles.togglePillActive]}>
                      <View style={[styles.toggleThumb, showStamps && styles.toggleThumbActive]} />
                    </View>
                  </Pressable>

                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel="Parkplätze anzeigen"
                    accessibilityState={{ checked: showParking }}
                    aria-checked={showParking}
                    {...checkableKeyboardProps(() => setShowParking((current) => !current))}
                    onPress={() => setShowParking((current) => !current)}
                    style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}>
                    <Text style={styles.toggleLabel}>Parkplätze</Text>
                    <View style={[styles.togglePill, showParking && styles.togglePillActive]}>
                      <View style={[styles.toggleThumb, showParking && styles.toggleThumbActive]} />
                    </View>
                  </Pressable>

                </View>
                <Text style={styles.toggleHint}>Nummer: Stempelstelle · P: Parkplatz</Text>
              </ScrollView>
              <View style={styles.filterActions}>
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: !canResetFilters }} disabled={!canResetFilters} onPress={resetFilters}
                  style={({ pressed }) => [styles.resetButton, !canResetFilters && styles.filterChipDisabled, pressed && styles.pressed]}>
                  <Text style={styles.resetLabel}>{searchQuery.trim() ? 'Alles zurücksetzen' : 'Alle Filter entfernen'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Kartenfilter schließen" onPress={() => setIsFilterOpen(false)}
                  style={({ pressed }) => [styles.filterDoneButton, pressed && styles.pressed]}>
                  <Text style={styles.filterDoneLabel}>Fertig</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  screen: {
    flex: 1,
    backgroundColor: colors.fill('#e7ebde'),
  },
  refreshBadge: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.fill('rgba(245, 243, 238, 0.96)'),
    shadowColor: '#141e14',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  refreshBadgeText: {
    color: colors.app.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  overlayUiLayer: {
    zIndex: 1000,
    elevation: 1000,
  },
  emptyBanner: {
    position: 'absolute',
    left: 20,
    right: 76,
    maxWidth: 360,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    paddingLeft: 14,
    paddingRight: 4,
    paddingVertical: 4,
    backgroundColor: colors.fill('rgba(255, 250, 240, 0.94)'),
    shadowColor: '#141e14',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  emptyBannerCentered: {
    // Centers the compact banner inside the 696-point column.
    marginLeft: 168,
    maxWidth: 360,
  },
  emptyBannerText: {
    flex: 1,
    color: colors.app.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  emptyBannerButton: {
    minHeight: Design.touch,
    justifyContent: 'center',
    paddingHorizontal: 12,
    backgroundColor: colors.buddy.secondary,
    borderRadius: 999,
  },
  filterDoneButton: {
    minHeight: Design.touch,
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 8,
    backgroundColor: colors.buddy.primary,
    borderRadius: 14,
  },
  filterDoneLabel: {
    textAlign: 'center',
    color: colors.buddy.onPrimary,
    fontWeight: '600',
  },
  filterActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  resetButton: {
    minHeight: Design.touch,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: colors.buddy.secondary,
    borderRadius: 14,
  },
  resetLabel: {
    textAlign: 'center',
    color: colors.buddy.onSecondary,
    fontWeight: '600',
  },
  mapBanner: {
    position: 'absolute',
    left: 20,
    right: 20,
    ...webCenteredBar,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: colors.fill('rgba(255, 250, 240, 0.97)'),
    shadowColor: '#141e14',
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  mapBannerTitle: {
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  errorBannerBody: {
    color: colors.app.textMuted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  topControls: {
    maxWidth: FLOATING_BAR_MAX_WIDTH,
    position: 'absolute',
    left: 16,
    right: 16,
    ...webCenteredBar,
    gap: 10,
  },
  // A badge goal can wrap to a second row; the search then takes the full first row.
  topControlsSingleRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  primaryControlsSingleRow: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 420,
  },
  // There is room for the whole label with large text.
  filterButtonSingleRow: {
    width: 'auto',
    minWidth: 92,
  },
  secondaryControlsSingleRow: {
    alignSelf: 'center',
    maxWidth: '100%',
  },
  primaryControlsRow: {
    // Search results open over the map view and filter buttons below.
    zIndex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  secondaryControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 10,
  },
  searchBarWrap: {
    flex: 1,
    minWidth: 0,
    position: 'relative',
    zIndex: 2,
  },
  filterButton: {
    width: 92,
    flexShrink: 0,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.app.surface,
    borderRadius: 16,
    minHeight: Design.touch,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
  filterBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 20,
    lineHeight: 18,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.app.surface,
    backgroundColor: colors.app.primary,
    color: colors.app.onPrimary,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  mapViewButton: {
    width: Design.touch,
    height: Design.touch,
    flexShrink: 0,
    backgroundColor: colors.app.surface,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
  searchBar: {
    minHeight: Design.touch,
    justifyContent: 'center',    width: '100%',
    backgroundColor: colors.app.surface,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 10,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
  searchInput: {
    width: '100%',
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 22,
    padding: 0,
  },
  searchResultsPopover: {
    position: 'absolute',
    top: SEARCH_RESULTS_TOP,
    left: 0,
    right: 0,
    backgroundColor: colors.app.surface,
    borderRadius: 18,
    paddingVertical: 6,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 4,
  },
  searchSectionTitle: {
    color: colors.ink('#5f6f5f'),
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
  },
  searchResultRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 2,
  },
  searchResultTitle: {
    color: colors.app.text,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  searchResultMeta: {
    color: colors.app.textMuted,
    fontSize: 11,
    lineHeight: 14,
  },
  searchStatusText: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  externalPlaceSheet: {
    position: 'absolute',
    left: 16,
    right: 16,
    ...webCenteredBar,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.fill('rgba(255, 250, 240, 0.97)'),
    shadowColor: '#141e14',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
    gap: 8,
  },
  externalPlaceTitle: {
    color: colors.app.text,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  externalPlaceMeta: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  externalPlaceButton: {
    borderRadius: 12,
    backgroundColor: colors.fill('#f2e6d8'),
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  externalPlaceButtonLabel: {
    color: colors.ink('#6b4d31'),
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
  },
  filterButtonLabel: {
    color: colors.app.text,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  zoomControls: {
    position: 'absolute',
    right: 16,
    gap: 10,
  },
  compassControl: {
    position: 'absolute',
    right: 16,
  },
  zoomButton: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.app.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
  disabledControl: {
    opacity: 0.6,
  },
  zoomButtonLabel: {
    color: colors.ink('#2e3a2e'),
    fontSize: 24,
    lineHeight: 28,
  },
  generatedGroupMarker: {
    height: geometry.outputHeight,
    width: geometry.outputWidth,
  },
  generatedGroupMarkerBackground: {
    height: geometry.outputHeight,
    left: 0,
    position: 'absolute',
    top: 0,
    width: geometry.outputWidth,
  },
  generatedGroupMarkerLabel: {
    alignSelf: 'center',
    textAlign: 'center',
    includeFontPadding: false,
    overflow: 'hidden',
    marginTop: (geometry.badgeY - geometry.badgeHeight / 2) * geometry.outputHeight / geometry.height,
    lineHeight: geometry.badgeHeight * geometry.outputHeight / geometry.height,
    backgroundColor: '#ffffff',
    borderRadius: 999,
    color: geometry.textColor,
    fontWeight: '700',
  },
  bottomSheet: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: colors.app.surface,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 6,
  },
  bottomSheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.fill('#d8ded6'),
    alignSelf: 'center',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailArtwork: {
    width: 56,
    height: 56,
    borderRadius: 14,
  },
  detailCopy: {
    flex: 1,
    minWidth: 1,
  },
  detailTitle: {
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  detailDescription: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  detailBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  detailBadgeVisited: {
    backgroundColor: colors.fill('#deebe2'),
  },
  detailBadgeOpen: {
    backgroundColor: colors.fill('#f0e7e0'),
  },
  detailBadgeParking: {
    backgroundColor: colors.fill('#e3effc'),
  },
  detailBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  detailBadgeTextVisited: {
    color: colors.app.primary,
  },
  detailBadgeTextOpen: {
    color: colors.ink('#7d5f52'),
  },
  detailBadgeTextParking: {
    color: colors.ink('#2666b0'),
  },
  detailMeta: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailAction: {
    backgroundColor: colors.app.primary,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailActionLabel: {
    color: colors.app.background,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
  },
  filterPopoverArea: {
    position: 'absolute',
  },
  filterPopover: {
    maxHeight: '100%',
    ...dialogSurface(colors),
    borderRadius: 22,
    paddingHorizontal: FILTER_POPOVER_INSET,
    paddingVertical: 16,
    gap: 12,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.16,
    shadowRadius: 28,
    elevation: 6,
  },
  filterBody: {
    flexGrow: 0,
    flexShrink: 1,
    marginHorizontal: -FILTER_POPOVER_INSET,
  },
  filterBodyContent: {
    paddingHorizontal: FILTER_POPOVER_INSET,
    gap: 12,
  },
  filterTitle: {
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  filterSectionLabel: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  goalChip: {
    flexShrink: 1,
    maxWidth: 220,
    minHeight: Design.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    backgroundColor: colors.app.surface,
    paddingHorizontal: 12,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
  goalChipLabel: {
    flexShrink: 1,
    color: colors.app.text,
    fontSize: 13,
    fontWeight: '600',
  },
  filterChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    minHeight: Design.touch,
    justifyContent: 'center',    borderRadius: 999,
    backgroundColor: colors.fill('#f2f0ea'),
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterChipActive: {
    backgroundColor: colors.app.primary,
  },
  filterChipDisabled: {
    opacity: 0.5,
  },
  filterChipLabel: {
    color: colors.ink('#4a574a'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  filterChipLabelActive: {
    color: colors.app.background,
  },
  filterChipLabelDisabled: {
    color: colors.ink('#8b957f'),
  },
  toggleList: {
    gap: 10,
  },
  toggleRow: {
    minHeight: Design.touch,    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  toggleCopy: {
    flex: 1,
    minWidth: 1,
    gap: 2,
  },
  toggleLabel: {
    color: colors.app.text,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
  },
  toggleHint: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  togglePill: {
    width: 48,
    height: 28,
    borderRadius: 999,
    backgroundColor: colors.fill('#d5ddd4'),
    padding: 3,
    justifyContent: 'center',
  },
  togglePillActive: {
    backgroundColor: colors.app.primary,
  },
  toggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.app.surface,
  },
  toggleThumbActive: {
    alignSelf: 'flex-end',
  },
  pressed: {
    opacity: 0.85,
  },
}));

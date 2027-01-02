import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { useOfflineStampResolver } from '@/lib/offline-stamp-images';
import { KeyboardViewport } from '@/components/keyboard-viewport';
import { useOpenTab } from '@/hooks/use-open-tab';
import { useCarouselEdge } from '@/hooks/use-carousel-edge';
import { publishStampingSuccess } from '@/lib/stamping-feedback';
import { RevealedSection, useSectionReveal } from '@/components/section-reveal';
import { useVisitReveal, VisitFlightLayer, VisitHighlight } from '@/components/visit-reveal';
import { StampCatalogInfo } from '@/components/stamp-catalog-info';
import { StampNoticeBadge } from '@/components/stamp-notice-badge';
import { StampNoticesSection } from '@/components/stamp-notices-section';
import { useOfflineNotes } from '@/lib/offline-notes';
import { useBookletChoice } from '@/lib/booklet-choice';
import { useOfflineVisits } from '@/lib/offline-visits';
import { invalidateVisitQueries } from '@/lib/query-invalidation';
import { cancelStampListQueries, getVisitSkeletonCount, shiftCachedVisitCount } from '@/lib/visit-count-cache';
import Feather from '@expo/vector-icons/Feather';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Keyboard,
  Linking,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Markdown from 'react-native-markdown-display';
import { GestureDetector, type GestureType, type LegacyComposedGesture } from 'react-native-gesture-handler';
import { SafeAreaView, useSafeAreaInsets } from '@/components/safe-area';

import { RouteSourceNote } from '@/components/route-source-note';
import { SectionCard } from '@/components/section-card';
import { AppColors, Layout, OnImage } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { BackButton, BuddyBackdrop } from '@/components/page-shell';
import { LockedGuestRows } from '@/components/auth-locked-state';
import { CurrentPositionDistanceSection } from '@/components/current-position-distance-section';
import { DetailTabs, type DetailTab } from '@/components/detail-tabs';
import { DetailOverflowMenu } from '@/components/detail-overflow-menu';
import { FriendsList } from '@/components/friends-list';
import { GroupMemberStatusAvatar } from '@/components/group-member-status-avatar';
import { GroupSelector } from '@/components/group-selector';
import { OtherBookletsCard } from '@/components/other-booklets-card';
import { GroupStampDialog } from '@/components/group-stamp-dialog';
import { ConfirmPulse, IconSwap } from '@/components/ui/feedback';
import { SkeletonBlock } from '@/components/skeleton';
import { StampHeroPager } from '@/components/stamp-hero-pager';
import { getStampLandingDelay, STAMP_LIFT_OFF_MS, StampPressStage } from '@/components/stamp-press-stage';
import { StampMiniMap } from '@/components/stamp-mini-map';
import { StampNoteSection } from '@/components/stamp-note-section';
import { StampingSuccessToast } from '@/components/stamping-success-toast';
import { useStretchyHeader } from '@/hooks/use-stretchy-header';
import { getStampHeroHeight } from '@/lib/stamp-hero';
import { parseActiveNotices } from '@/lib/stamp-notices';
import { getOwnStampPhotos } from '@/lib/stamp-photos';
import {
  createStamping,
  deleteStamping,
  HttpStatusError,
  type LatestVisitedStamp,
  type MapData,
  type ProfileOverviewData,
  type Stampbox,
  type StampDetailData,
  updateStamping,
  upsertStampNote,
  type StampNote,
  type VisitStamping,
} from '@/lib/api';
import { useAdminAccess, useAuth, useIdTokenClaims } from '@/lib/auth';
import { useRequireSignInAction } from '@/lib/auth-actions';
import { StampImage } from '@/components/stamp-image';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { confirmAction, showMessage } from '@/lib/confirm-action';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useHikingGroup } from '@/lib/hiking-group';
import {
  isNetworkUnavailableError,
  NetworkUnavailableError,
  OFFLINE_REFRESH_MESSAGE,
  requireOnlineForWrite,
} from '@/lib/offline-write';
import {
  replaceTimelineEntry,
  sortTimelineEntries,
  updateTimelineEntryTimestamp,
  upsertTimelineEntry,
} from '@/lib/profile-timeline';
import { queryKeys, useRouteToStampFromPositionQuery, useStampDetailQuery } from '@/lib/queries';

type IdClaims = {
  sub?: string;
};

type StampsOverviewData = {
  stamps: Stampbox[];
  lastVisited: LatestVisitedStamp | null;
};
type StampOverviewFilter = 'validToday' | 'all' | 'visited' | 'open' | 'relocated';

type StampDetailTab = 'overview' | 'nearby' | 'visits';

const STAMP_DETAIL_TABS: readonly DetailTab<StampDetailTab>[] = [
  { key: 'overview', label: 'Übersicht' },
  { key: 'nearby', label: 'In der Nähe' },
  { key: 'visits', label: 'Meine Besuche' },
];

type CarouselImageItem = {
  id: string;
  uri: string;
  title: string;
  kind: 'current' | 'nearby';
  subtitle?: string;
  imageCaption?: string;
};

const CAROUSEL_DOUBLE_TAP_DELAY_MS = 280;
const CAROUSEL_ZOOM_SCALE = 2;
const CAROUSEL_PAN_THRESHOLD = 2;
const WEB_CAROUSEL_MIN_HEIGHT = 320;
const WEBSITE_BASE_URL = 'https://www.harzer-wander-buddy.de';
const STAMP_NOTE_MAX_LENGTH = 500;
const SCROLL_BOTTOM_PADDING = 24;
const STAMP_OVERVIEW_FILTERS_TO_SYNC_AFTER_VISIT: StampOverviewFilter[] = [
  'validToday',
  'all',
  'visited',
  'open',
  'relocated',
];

const DELETE_OFFLINE_MESSAGE = 'Übertragene Besuche kannst du nur online löschen.';

const emptyNearbyStampsIllustration = require('@/assets/images/buddy/telescope.png');

function formatDistance(distanceKm: number | null, isStraightLine = false) {
  if (distanceKm === null) {
    return '';
  }

  return `${distanceKm.toFixed(1).replace('.', ',')} km${isStraightLine ? ' Luftlinie' : ''}`;
}

function formatDistanceMeters(distanceMeters: number | null, isStraightLine = false) {
  if (distanceMeters === null) {
    return '';
  }

  return formatDistance(distanceMeters / 1000, isStraightLine);
}

function formatDuration(durationMinutes: number | null) {
  if (durationMinutes === null) {
    return '';
  }

  return `${durationMinutes} Min`;
}

function BottomDockContainer({
  children,
  contentStyle,
  scrollable,
}: {
  children: React.ReactNode;
  contentStyle: StyleProp<ViewStyle>;
  scrollable: boolean;
}) {
  const styles = useStyles();
  if (scrollable) {
    return (
      <ScrollView contentContainerStyle={contentStyle} showsVerticalScrollIndicator style={{ flexGrow: 0, maxHeight: '45%' }}>
        {children}
      </ScrollView>
    );
  }

  return <View style={[contentStyle, styles.bottomDockStatic]}>{children}</View>;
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

function haversineDistanceKm(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number }
) {
  const EARTH_RADIUS_KM = 6371;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLng = toRadians(to.longitude - from.longitude);
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);
  const haversine =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) * Math.sin(deltaLng / 2);
  const centralAngle = 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  return EARTH_RADIUS_KM * centralAngle;
}

function createOfflineRouteToStampMetrics(distanceKm: number) {
  const safeDistanceKm = Number.isFinite(distanceKm) ? Math.max(distanceKm, 0) : 0;
  return {
    distanceMeters: Math.round(safeDistanceKm * 1000),
    elevationGainMeters: null,
    elevationLossMeters: null,
    isStraightLine: true,
  };
}

function formatVisitDate(value?: string) {
  if (!value) {
    return 'Unbekanntes Datum';
  }

  return new Date(value).toLocaleString('de-DE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

function getVisitTimestamp(visit: { visitedAt?: string; createdAt?: string }) {
  return visit.visitedAt || visit.createdAt;
}

function getProfileTimelineEntries(profile: ProfileOverviewData) {
  const profileWithTimeline = profile as ProfileOverviewData & { stampings?: ProfileOverviewData['latestVisits'] };
  return Array.isArray(profileWithTimeline.stampings)
    ? profileWithTimeline.stampings
    : profile.latestVisits;
}

function formatEditableVisitDate(value?: string) {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  const yyyy = date.getFullYear();
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}

function getStampedUserIdSet(stamp: Stampbox) {
  if (Array.isArray(stamp.stampedUserIds)) {
    return new Set(stamp.stampedUserIds.map((value) => value.trim()).filter(Boolean));
  }

  const rawValue = stamp.stampedUserIds?.trim();
  if (!rawValue) {
    return new Set<string>();
  }

  if (rawValue.startsWith('[')) {
    try {
      const parsedValue = JSON.parse(rawValue);
      if (Array.isArray(parsedValue)) {
        return new Set(
          parsedValue
            .filter((value): value is string => typeof value === 'string')
            .map((value) => value.trim())
            .filter(Boolean)
        );
      }
    } catch {
      // Older service variants expose the same value as comma-separated text.
    }
  }

  return new Set(rawValue.split(',').map((value) => value.trim()).filter(Boolean));
}

function heroGradient(visited: boolean) {
  return visited
    ? (['#4f8b67', '#79af82', '#d8c88f'] as const)
    : (['#b8bdb1', '#cfd3c8', '#e1d7c5'] as const);
}

function SkeletonLine({
  width,
  height = 14,
}: {
  width: number | `${number}%`;
  height?: number;
}) {
  return <SkeletonBlock height={height} radius={999} width={width} />;
}

function SkeletonRow() {
  const styles = useStyles();
  return (
    <View style={styles.skeletonRow}>
      <View style={styles.skeletonBadge} />
      <View style={styles.skeletonColumn}>
        <SkeletonLine width="68%" />
        <SkeletonLine height={12} width="44%" />
      </View>
    </View>
  );
}

/** Text-sized placeholder: renders invisible sample text so the block matches the real line height. */
function SkeletonText({ sample, textStyle, style }: { sample: string; textStyle: StyleProp<TextStyle>; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return (
    <View
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[style, styles.skeletonText]}>
      <Text style={[textStyle, styles.skeletonTextLabel]}>{sample}</Text>
    </View>
  );
}

function StampDetailLoadingState({ onBack }: { onBack: () => void }) {
  const styles = useStyles();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <BuddyBackdrop />
      <ScrollView contentContainerStyle={styles.loadingContent} showsVerticalScrollIndicator={false}>
        <View style={styles.loadingHero}>
          <BackButton onPress={onBack} />
          <View style={styles.heroBadge}>
            <Text style={styles.heroBadgeText}>Stempelstelle</Text>
          </View>
        </View>

        <View style={styles.body}>
          <SkeletonBlock height={34} radius={12} tone="strong" width="66%" />
          <View style={styles.descriptionSkeleton}>
            <SkeletonLine width="100%" />
            <SkeletonLine width="84%" />
            <SkeletonLine width="62%" />
          </View>

          <SectionCard title="Lage">
            <SkeletonBlock height={168} radius={12} width="100%" />
          </SectionCard>
        </View>

        <Text style={styles.helperText}>Lade Details aus dem OData-v4-Service...</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function AndroidHeaderGesture({ children, gesture }: React.PropsWithChildren<{ gesture: GestureType | LegacyComposedGesture }>) {
  return Platform.OS === 'android' ? <GestureDetector gesture={gesture}>{children}</GestureDetector> : children;
}

function StampDetailContent() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const openTab = useOpenTab();
  const params = useLocalSearchParams<{
    id?: string | string[];
  }>();
  const {
    accessToken,
    canPerformWrites,
    currentUserProfile,
    isAuthenticated,
    isOffline,
    logout,
  } = useAuth();
  const requireSignIn = useRequireSignInAction();
  const offlineVisits = useOfflineVisits();
  const bookletChoice = useBookletChoice();
  const offlineNotes = useOfflineNotes();
  const canRecordVisit = offlineVisits.isNative ? offlineVisits.canRecord : canPerformWrites || offlineVisits.canRecord;
  const claims = useIdTokenClaims<IdClaims>();
  const queryClient = useQueryClient();
  const { groupUserIds, selectedFriendIds, selectedMembers } = useHikingGroup();
  const stampId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { data: detail, error, isFetching, isPending, isPlaceholderData, refetch } =
    useStampDetailQuery(stampId, { groupUserIds });
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { isAdmin } = useAdminAccess();
  const [isStamping, setIsStamping] = useState(false);
  const [isStampSuccessToastVisible, setIsStampSuccessToastVisible] = useState(false);
  const [isGroupStampDialogVisible, setIsGroupStampDialogVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<StampDetailTab>('overview');
  const [isEditingVisits, setIsEditingVisits] = useState(false);
  const [visitDrafts, setVisitDrafts] = useState<Record<string, string>>({});
  const [busyVisitId, setBusyVisitId] = useState<string | null>(null);
  const localNote = offlineNotes.entries.find((entry) => entry.stampId === stampId);
  const savedNoteText = localNote?.note ?? detail?.myNote?.note ?? '';
  const [noteDraft, setNoteDraft] = useState('');
  const editBaseRef = useRef<{ base: StampNote | null } | null>(null);
  const persistedNoteRef = useRef('');
  const recentNoteSaveAtRef = useRef<number | null>(null);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isImageCarouselVisible, setIsImageCarouselVisible] = useState(false);
  const [activeCarouselIndex, setActiveCarouselIndex] = useState(0);
  const [zoomedImageId, setZoomedImageId] = useState<string | null>(null);
  const [webCarouselFailedImageIds, setWebCarouselFailedImageIds] = useState<Record<string, true>>({});
  const [carouselImageViewport, setCarouselImageViewport] = useState({ width: windowWidth, height: windowHeight });
  const [locationState, setLocationState] = useState<'idle' | 'loading' | 'granted' | 'denied'>('idle');
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const carouselListRef = useRef<FlatList<CarouselImageItem> | null>(null);
  const lastCarouselTapRef = useRef<{ timestamp: number; imageId: string | null }>({
    timestamp: 0,
    imageId: null,
  });
  const carouselImagePan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const carouselImagePanOffsetRef = useRef({ x: 0, y: 0 });
  const [pickerState, setPickerState] = useState<{
    visitId: string;
    value: Date;
    mode: 'date' | 'time' | 'datetime';
  } | null>(null);
  const routeToCurrentPositionQuery = useRouteToStampFromPositionQuery(
    stampId,
    userLocation?.latitude,
    userLocation?.longitude
  );
  const isGuest = !isAuthenticated;
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const handleRefresh = useCallback(() => {
    if (isOffline) {
      showMessage('Offline', OFFLINE_REFRESH_MESSAGE);
      return;
    }
    setIsPullRefreshing(true);
    void refetch().finally(() => setIsPullRefreshing(false));
  }, [isOffline, refetch]);
  const catalogPhotos = useMemo(() => getOwnStampPhotos(detail?.stamp), [detail?.stamp]);
  const offlineUri = useOfflineStampResolver(isOffline);
  const ownPhotos = useMemo(() => catalogPhotos.map(photo => ({
    ...photo, url: offlineUri(photo.url) ?? photo.url,
  })), [catalogPhotos, offlineUri]);
  const heroImageUri = ownPhotos[0]?.url ?? '';
  const [selectedHeroIndex, setSelectedHeroIndex] = useState(0);
  // A refresh may shorten the gallery while a later photo is shown.
  const heroIndex = Math.min(selectedHeroIndex, Math.max(0, ownPhotos.length - 1));
  useEffect(() => {
    if (selectedHeroIndex !== heroIndex) setSelectedHeroIndex(heroIndex);
  }, [heroIndex, selectedHeroIndex]);
  const heroCaption = ownPhotos[heroIndex]?.caption;
  const [heroImageSize, setHeroImageSize] = useState<{ uri: string; width: number; height: number } | null>(null);
  const heroHeight = !heroImageUri ? 144 : getStampHeroHeight(windowWidth, windowHeight,
    heroImageSize?.uri === heroImageUri ? heroImageSize : undefined);
  const stretchyHeader = useStretchyHeader(heroHeight, handleRefresh, isPullRefreshing);
  const visitIds = useMemo(() => detail?.myVisits.map((visit) => visit.ID) ?? [], [detail?.myVisits]);
  const visitReveal = useVisitReveal({ visitIds, bottomPadding: SCROLL_BOTTOM_PADDING });
  const { scrollRef: revealScrollRef } = visitReveal;
  const visitsReveal = useSectionReveal({
    scrollRef: revealScrollRef, contentRef: visitReveal.contentRef, bottomPadding: SCROLL_BOTTOM_PADDING,
  });
  const { scrollRef: headerScrollRef } = stretchyHeader;
  const setScrollRef = useCallback((view: ScrollViewInstance | null) => {
    revealScrollRef.current = view;
    headerScrollRef(view);
  }, [headerScrollRef, revealScrollRef]);
  const stampPressedAtRef = useRef(0);
  const promptSignIn = useCallback(
    (message?: string) => {
      requireSignIn(message);
    },
    [requireSignIn]
  );

  useEffect(() => {
    if (!detail) {
      return;
    }

    setVisitDrafts(
      Object.fromEntries(detail.myVisits.map((visit) => [visit.ID, getVisitTimestamp(visit) ?? '']))
    );
    const nextPersistedNote = savedNoteText;
    setNoteDraft((currentDraft) => {
      const previousPersistedNote = persistedNoteRef.current;
      const hasUnsavedLocalChanges = currentDraft.trim() !== previousPersistedNote.trim();
      const protectRecentSaveFromTransientEmpty =
        nextPersistedNote.trim().length === 0 &&
        currentDraft.trim().length > 0 &&
        recentNoteSaveAtRef.current !== null &&
        Date.now() - recentNoteSaveAtRef.current < 15_000;

      persistedNoteRef.current = nextPersistedNote;

      if (hasUnsavedLocalChanges || protectRecentSaveFromTransientEmpty) {
        return currentDraft;
      }

      return nextPersistedNote;
    });
  }, [detail, savedNoteText]);

  const handleSaveNote = useCallback(async (): Promise<boolean> => {
    if (!isAuthenticated) {
      promptSignIn('Melde dich an, um persönliche Notizen zu speichern.');
      return false;
    }

    if ((!accessToken && !offlineNotes.isNative) || !stampId || isSavingNote) {
      return false;
    }

    const normalizedNote = noteDraft.trim();
    const persistedNote = savedNoteText;
    if (normalizedNote === persistedNote.trim()) {
      return true;
    }

    if (normalizedNote.length > STAMP_NOTE_MAX_LENGTH) {
      showMessage('Notiz zu lang', `Bitte maximal ${STAMP_NOTE_MAX_LENGTH} Zeichen speichern.`);
      return false;
    }

    const stampDetailKey = queryKeys.stampDetail(claims?.sub, stampId, groupUserIds);

    try {
      setIsSavingNote(true);
      if (offlineNotes.isNative) {
        await offlineNotes.save(stampId, normalizedNote, editBaseRef.current ? editBaseRef.current.base : detail?.myNote ?? null);
        editBaseRef.current = null;
        persistedNoteRef.current = normalizedNote;
        setNoteDraft(normalizedNote);
        return true;
      }
      requireOnlineForWrite(canPerformWrites, 'Notizen können nur online gespeichert werden.');

      const savedNote = await upsertStampNote(accessToken!, stampId, normalizedNote);
      const persistedNote = {
        ID: savedNote.ID || detail?.myNote?.ID || `note-${stampId}`,
        stamp_ID: savedNote.stamp_ID || stampId,
        note: typeof savedNote.note === 'string' ? savedNote.note : normalizedNote,
        createdAt: savedNote.createdAt || detail?.myNote?.createdAt,
        modifiedAt: savedNote.modifiedAt,
      };

      recentNoteSaveAtRef.current = Date.now();
      persistedNoteRef.current = persistedNote.note;
      setNoteDraft(persistedNote.note);
      queryClient.setQueryData<StampDetailData>(stampDetailKey, (currentDetail) => {
        if (!currentDetail) {
          return currentDetail;
        }

        return {
          ...currentDetail,
          myNote: persistedNote,
        };
      });
      return true;
    } catch (nextError) {
      void triggerHaptic('error');
      if (isNetworkUnavailableError(nextError)) {
        showMessage('Offline', nextError.message);
        return false;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return false;
      }

      showMessage(
        'Speichern fehlgeschlagen',
        nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
      );
      return false;
    } finally {
      setIsSavingNote(false);
    }
  }, [
    accessToken,
    offlineNotes,
    savedNoteText,
    detail?.myNote,
    canPerformWrites,
    claims?.sub,
    groupUserIds,
    isSavingNote,
    isAuthenticated,
    logout,
    noteDraft,
    promptSignIn,
    queryClient,
    stampId,
  ]);

  async function handleRequestRouteToStamp() {
    if (isGuest) {
      promptSignIn('Melde dich an, um Distanz, Höhenmeter und Reisezeiten zu berechnen.');
      return;
    }

    if (selectedStampLatitude === null || selectedStampLongitude === null) {
      return;
    }

    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted && permission.canAskAgain) {
        permission = await Location.requestForegroundPermissionsAsync();
      }

      if (!permission.granted) {
        setUserLocation(null);
        setLocationState(permission.status === 'denied' ? 'denied' : 'idle');
        return;
      }

      setLocationState('loading');
      const currentPosition = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      setUserLocation({
        latitude: currentPosition.coords.latitude,
        longitude: currentPosition.coords.longitude,
      });
      setLocationState('granted');
    } catch {
      setUserLocation(null);
      setLocationState('denied');
    }
  }

  async function handleShare() {
    if (!detail) {
      return;
    }

    const shareParams = new URLSearchParams({
      id: detail.stamp.ID,
      title: `Stempelstelle ${detail.stamp.number || '--'} • ${detail.stamp.name}`,
      description: detail.stamp.description?.trim() || 'Stempelstelle im Harz teilen.',
      image: detail.stamp.heroImageUrl || detail.stamp.image || '',
    });
    const shareUrl = `${WEBSITE_BASE_URL}/share/stamp/?${shareParams.toString()}`;

    await Share.share({
      message: `Stempel ${detail.stamp.number || '--'} • ${detail.stamp.name}\n${shareUrl}`,
      url: shareUrl,
      title: `Stempel ${detail.stamp.number || '--'} • ${detail.stamp.name}`,
    });
  }

  async function handleStartNavigation() {
    handleAttemptNavigateAway(() => {
      void (async () => {
        if (!detail?.stamp.latitude || !detail?.stamp.longitude) {
          showMessage('Navigation nicht möglich', 'Diese Stempelstelle hat keine Koordinaten.');
          return;
        }

        const url = `https://www.google.com/maps/search/?api=1&query=${detail.stamp.latitude},${detail.stamp.longitude}`;
        await Linking.openURL(url);
      })();
    });
  }

  function handleShowOnMap() {
    if (!detail?.stamp.ID) {
      return;
    }

    if (
      typeof detail.stamp.latitude !== 'number' ||
      !Number.isFinite(detail.stamp.latitude) ||
      typeof detail.stamp.longitude !== 'number' ||
      !Number.isFinite(detail.stamp.longitude)
    ) {
      showMessage('Kartenansicht nicht möglich', 'Diese Stempelstelle hat keine Koordinaten.');
      return;
    }

    handleAttemptNavigateAway(() => {
      openTab({
        pathname: '/(tabs)/map',
        params: { stampId: detail.stamp.ID, mapRequest: String(Date.now()) },
      } as never);
    }, { leavesScreen: Platform.OS !== 'web' });
  }

  function removeVisitFromCaches(stampingId: string) {
    const stampDetailKey = queryKeys.stampDetail(claims?.sub, stampId, groupUserIds);
    const mapDataKey = queryKeys.mapData(claims?.sub, groupUserIds);
    const stampsOverviewKey = queryKeys.stampsOverview(claims?.sub, groupUserIds);
    const filteredStampsOverviewKeys = STAMP_OVERVIEW_FILTERS_TO_SYNC_AFTER_VISIT.map((filter) =>
      queryKeys.stampsOverviewByFilter(claims?.sub, filter, groupUserIds)
    );
    const profileOverviewKey = queryKeys.profileOverview(claims?.sub);
    const currentDetail = queryClient.getQueryData<StampDetailData>(stampDetailKey) ?? detail;
    const remainingVisits = [...(currentDetail?.myVisits ?? [])]
      .filter((visit) => visit.ID !== stampingId)
      .sort(
        (left, right) =>
          new Date(getVisitTimestamp(right) || 0).getTime() -
          new Date(getVisitTimestamp(left) || 0).getTime()
      );
    const hasRemainingVisits = remainingVisits.length > 0;
    const nextVisitedAt = hasRemainingVisits ? getVisitTimestamp(remainingVisits[0]) : undefined;

    if (stampId) {
      // Decrement the known total; the detail may hold only the newest visits.
      shiftCachedVisitCount(queryClient, claims?.sub, stampId, -1);
    }

    setVisitDrafts((current) => {
      const { [stampingId]: _removedVisitDraft, ...nextDrafts } = current;
      return nextDrafts;
    });

    queryClient.setQueryData<StampDetailData>(stampDetailKey, (cachedDetail) => {
      if (!cachedDetail) {
        return cachedDetail;
      }

      return {
        ...cachedDetail,
        stamp: {
          ...cachedDetail.stamp,
          hasVisited: hasRemainingVisits,
          visitedAt: nextVisitedAt,
        },
        myVisits: remainingVisits,
      };
    });

    queryClient.setQueryData<MapData>(mapDataKey, (currentMapData) => {
      if (!currentMapData || !stampId) {
        return currentMapData;
      }

      return {
        ...currentMapData,
        stamps: currentMapData.stamps.map((stamp) =>
          stamp.ID === stampId
            ? {
                ...stamp,
                hasVisited: hasRemainingVisits,
                visitedAt: nextVisitedAt,
                kind: hasRemainingVisits ? ('visited-stamp' as const) : ('open-stamp' as const),
              }
            : stamp
        ),
      };
    });

    queryClient.setQueryData<StampsOverviewData>(stampsOverviewKey, (currentStampsOverview) => {
      if (!currentStampsOverview || !stampId) {
        return currentStampsOverview;
      }

      const deletedVisitWasLastVisited =
        currentStampsOverview.lastVisited?.stampId === stampId &&
        currentDetail?.myVisits.some((visit) => visit.ID === stampingId);

      return {
        ...currentStampsOverview,
        stamps: currentStampsOverview.stamps.map((stamp) =>
          stamp.ID === stampId
            ? {
                ...stamp,
                hasVisited: hasRemainingVisits,
              }
            : stamp
        ),
        lastVisited:
          deletedVisitWasLastVisited && !hasRemainingVisits
            ? null
            : currentStampsOverview.lastVisited,
      };
    });
    filteredStampsOverviewKeys.forEach((queryKey) => {
      queryClient.setQueryData<StampsOverviewData>(queryKey, (currentStampsOverview) => {
        if (!currentStampsOverview || !stampId) {
          return currentStampsOverview;
        }

        const deletedVisitWasLastVisited =
          currentStampsOverview.lastVisited?.stampId === stampId &&
          currentDetail?.myVisits.some((visit) => visit.ID === stampingId);

        return {
          ...currentStampsOverview,
          stamps: currentStampsOverview.stamps.map((stamp) =>
            stamp.ID === stampId
              ? {
                  ...stamp,
                  hasVisited: hasRemainingVisits,
                }
              : stamp
          ),
          lastVisited:
            deletedVisitWasLastVisited && !hasRemainingVisits
              ? null
              : currentStampsOverview.lastVisited,
        };
      });
    });

    queryClient.setQueryData<ProfileOverviewData>(profileOverviewKey, (currentProfileOverview) => {
      if (!currentProfileOverview) {
        return currentProfileOverview;
      }

      const stampBeforeUpdate = currentProfileOverview.stamps.find((stamp) => stamp.ID === stampId);
      const wasVisited = Boolean(stampBeforeUpdate?.hasVisited);
      const nextVisitedCount =
        wasVisited && !hasRemainingVisits
          ? Math.max(0, currentProfileOverview.visitedCount - 1)
          : currentProfileOverview.visitedCount;
      const nextOpenCount = Math.max(0, currentProfileOverview.totalCount - nextVisitedCount);
      const nextCompletionPercent =
        currentProfileOverview.totalCount > 0
          ? Math.round((nextVisitedCount / currentProfileOverview.totalCount) * 100)
          : 0;
      const nextStampings = sortTimelineEntries(
        getProfileTimelineEntries(currentProfileOverview).filter((visit) => visit.id !== stampingId)
      );

      return {
        ...currentProfileOverview,
        visitedCount: nextVisitedCount,
        openCount: nextOpenCount,
        completionPercent: nextCompletionPercent,
        stamps: currentProfileOverview.stamps.map((stamp) =>
          stamp.ID === stampId
            ? {
                ...stamp,
                hasVisited: hasRemainingVisits,
              }
            : stamp
        ),
        stampings: nextStampings,
        latestVisits: nextStampings.slice(0, 3),
      };
    });
  }

  function updateVisitDateCaches(stampingId: string, nextVisitedAt: string) {
    const stampDetailKey = queryKeys.stampDetail(claims?.sub, stampId, groupUserIds);
    const profileOverviewKey = queryKeys.profileOverview(claims?.sub);

    queryClient.setQueryData<StampDetailData>(stampDetailKey, (currentDetail) => {
      if (!currentDetail) {
        return currentDetail;
      }

      return {
        ...currentDetail,
        myVisits: currentDetail.myVisits
          .map((visit) =>
            visit.ID === stampingId
              ? {
                  ...visit,
                  visitedAt: nextVisitedAt,
                  createdAt: visit.createdAt || nextVisitedAt,
                }
              : visit
          )
          .sort(
            (left, right) =>
              new Date(right.visitedAt || right.createdAt || 0).getTime() -
              new Date(left.visitedAt || left.createdAt || 0).getTime()
          ),
      };
    });

    queryClient.setQueryData<ProfileOverviewData>(profileOverviewKey, (currentProfileOverview) => {
      if (!currentProfileOverview) {
        return currentProfileOverview;
      }

      const nextStampings = updateTimelineEntryTimestamp(
        getProfileTimelineEntries(currentProfileOverview),
        stampingId,
        nextVisitedAt
      );

      return {
        ...currentProfileOverview,
        stampings: nextStampings,
        latestVisits: nextStampings.slice(0, 3),
      };
    });
  }

  function revealVisit(visitId: string) {
    void triggerHaptic('success', getStampLandingDelay());
    // The visit is listed in its own tab. The check takes off once the stamp has lifted off the button.
    handleSelectTab('visits');
    visitReveal.show(visitId, Math.max(0, stampPressedAtRef.current + STAMP_LIFT_OFF_MS - Date.now()));
  }

  async function handleStampVisit() {
    if (isGuest) {
      promptSignIn('Melde dich an, um Besuche an Stempelstellen zu speichern.');
      return;
    }

    if (!accessToken || !stampId || isStamping) {
      return;
    }

    if (bookletChoice.hasChoice && detail && await bookletChoice.chooseBooklets([detail.stamp]) !== 'primary') return;

    if (offlineVisits.canRecord) {
      const localStamp = detail?.stamp;
      if (!localStamp) return;
      setIsStamping(true);
      try {
        revealVisit(await offlineVisits.record(localStamp));
        setIsStampSuccessToastVisible(isOffline);
      } catch (error) {
        void triggerHaptic('error');
        showMessage('Besuch nicht gespeichert', error instanceof Error ? error.message : 'Bitte erneut versuchen.');
      } finally { setIsStamping(false); }
      return;
    }

    const nowIsoTimestamp = new Date().toISOString();
    const optimisticVisitId = `optimistic-${stampId}-${Date.now()}`;
    const stampSnapshot = detail?.stamp ?? null;
    const optimisticVisit: VisitStamping = {
      ID: optimisticVisitId,
      stamp_ID: stampId,
      stamp: {
        ID: stampId,
        number: stampSnapshot?.number || '--',
        name: stampSnapshot?.name || 'Stempelstelle',
      },
      visitedAt: nowIsoTimestamp,
      createdAt: nowIsoTimestamp,
    };
    const mapDataKey = queryKeys.mapData(claims?.sub, groupUserIds);
    const stampsOverviewKey = queryKeys.stampsOverview(claims?.sub, groupUserIds);
    const profileOverviewKey = queryKeys.profileOverview(claims?.sub);
    const stampDetailKey = queryKeys.stampDetail(claims?.sub, stampId, groupUserIds);
    const optimisticLastVisited: LatestVisitedStamp = {
      stampId,
      stampNumber: stampSnapshot?.number,
      stampName: stampSnapshot?.name || 'Stempelstelle',
      visitedAt: nowIsoTimestamp,
    };
    let rollbackOptimisticUpdates = () => undefined;

    setIsStamping(true);

    try {
      requireOnlineForWrite(canPerformWrites, 'Stempeln ist nur online verfügbar.');

      await Promise.all([
        queryClient.cancelQueries({ queryKey: mapDataKey }),
        queryClient.cancelQueries({ queryKey: stampsOverviewKey }),
        queryClient.cancelQueries({ queryKey: profileOverviewKey }),
        queryClient.cancelQueries({ queryKey: stampDetailKey }),
        cancelStampListQueries(queryClient, claims?.sub),
      ]);

      const previousMapData = queryClient.getQueryData<MapData>(mapDataKey);
      const previousStampsOverview = queryClient.getQueryData<StampsOverviewData>(stampsOverviewKey);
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
        rollbackQueryData(profileOverviewKey, previousProfileOverview);
        rollbackQueryData(stampDetailKey, previousStampDetail);
        // Snapshots may predate changes that succeeded meanwhile; resync from the server.
        void invalidateVisitQueries(queryClient);
      };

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

      revealVisit(optimisticVisitId);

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
              visitedAt: nowIsoTimestamp,
              kind: 'visited-stamp' as const,
            };
          }),
        };
      });

      queryClient.setQueryData<StampsOverviewData>(stampsOverviewKey, (currentStampsOverview) => {
        if (!currentStampsOverview) {
          return currentStampsOverview;
        }

        let hasUpdatedStamp = false;
        const nextStamps = currentStampsOverview.stamps.map((stamp) => {
          if (stamp.ID !== stampId) {
            return stamp;
          }

          hasUpdatedStamp = true;
          return {
            ...stamp,
            hasVisited: true,
          };
        });

        if (!hasUpdatedStamp) {
          return currentStampsOverview;
        }

        return {
          ...currentStampsOverview,
          stamps: nextStamps,
          lastVisited: optimisticLastVisited,
        };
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

        const nextVisitedCount =
          !wasVisited && hasUpdatedStamp
            ? Math.min(currentProfileOverview.totalCount, currentProfileOverview.visitedCount + 1)
            : currentProfileOverview.visitedCount;
        const nextOpenCount = Math.max(0, currentProfileOverview.totalCount - nextVisitedCount);
        const nextCompletionPercent =
          currentProfileOverview.totalCount > 0
            ? Math.round((nextVisitedCount / currentProfileOverview.totalCount) * 100)
            : 0;
        const nextStampings = upsertTimelineEntry(getProfileTimelineEntries(currentProfileOverview), {
          id: optimisticVisitId,
          stampId,
          stampNumber: stampSnapshot?.number,
          stampName: stampSnapshot?.name || 'Stempelstelle',
          visitedAt: nowIsoTimestamp,
          heroImageUrl: stampSnapshot?.heroImageUrl || stampSnapshot?.image,
        });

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
      visitReveal.addId(persistedVisit.ID);
      const persistedLastVisited: LatestVisitedStamp = {
        ...optimisticLastVisited,
        visitedAt: persistedVisit.visitedAt,
      };

      queryClient.setQueryData<StampDetailData>(stampDetailKey, (currentDetail) => {
        if (!currentDetail) {
          return currentDetail;
        }

        const visitsWithoutOptimistic = currentDetail.myVisits.filter(
          (visit) => visit.ID !== optimisticVisitId
        );
        const hasPersistedVisit = visitsWithoutOptimistic.some((visit) => visit.ID === persistedVisit.ID);
        const nextVisits = hasPersistedVisit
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
      });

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
            stampName: stampSnapshot?.name || 'Stempelstelle',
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

      await invalidateVisitQueries(queryClient);

    } catch (nextError) {
      rollbackOptimisticUpdates();
      void triggerHaptic('error');
      if (isNetworkUnavailableError(nextError)) {
        showMessage('Offline', nextError.message);
        return;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return;
      }

      showMessage(
        'Stempeln fehlgeschlagen',
        nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
      );
    } finally {
      setIsStamping(false);
    }
  }

  const handlePrimaryStampButtonPress = () => {
    if (isGuest) {
      router.push('/login' as never);
      return;
    }

    void handleStampVisit();
  };

  /** Visits the server cannot know yet are deleted on this device, all others need a connection. */
  function canDeleteVisit(visitId: string) {
    return canPerformWrites ||
      (offlineVisits.entries.some((entry) => entry.id === visitId) && offlineVisits.quick?.mayBeSent(visitId) === false);
  }

  /** The loaded visits without the ones that are only laid on top from this device. */
  function getLoadedDetail() {
    return queryClient.getQueryData<StampDetailData>(queryKeys.stampDetail(claims?.sub, stampId, groupUserIds));
  }

  async function deleteVisit(visitId: string) {
    // Also true for an upload whose answer got lost: the visit is loaded and would be sent again.
    const queued = offlineVisits.entries.find((entry) => entry.id === visitId);
    const pending = !!queued || !!detail?.myVisits.find((visit) => visit.ID === visitId)?.pendingSync;
    if (queued && await offlineVisits.quick?.withdraw(visitId)) return;
    try {
      if (!accessToken) throw new NetworkUnavailableError(DELETE_OFFLINE_MESSAGE);
      await deleteStamping(accessToken, visitId);
    } catch (nextError) {
      // The upload had not arrived.
      if (!(pending && nextError instanceof HttpStatusError && nextError.status === 404)) {
        // Not confirmed: put the visit back, or the error and the screen contradict each other.
        if (queued) await offlineVisits.quick?.restore(queued);
        if (pending) void invalidateVisitQueries(queryClient);
        throw nextError;
      }
    }
    if (pending) offlineVisits.quick?.deleted([visitId]);
    else offlineVisits.clearConfirmation?.(visitId);
    // A pending visit may have been uploaded and loaded while the question was open.
    const loaded = getLoadedDetail();
    if (loaded ? loaded.myVisits.some((visit) => visit.ID === visitId) : !pending) removeVisitFromCaches(visitId);
  }

  async function handleDeleteVisit(stampingId: string) {
    if (busyVisitId) {
      return;
    }

    try {
      requireOnlineForWrite(canDeleteVisit(stampingId), DELETE_OFFLINE_MESSAGE);
      setBusyVisitId(stampingId);
      await deleteVisit(stampingId);
      if (detail?.myVisits.every((visit) => visit.ID === stampingId)) setIsEditingVisits(false);
      await invalidateVisitQueries(queryClient);
    } catch (nextError) {
      void triggerHaptic('error');
      if (isNetworkUnavailableError(nextError)) {
        showMessage('Offline', nextError.message);
        return;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return;
      }

      showMessage(
        'Löschen fehlgeschlagen',
        nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
      );
    } finally {
      setBusyVisitId(null);
    }
  }

  /** The date, with the time if another visit has the same date. */
  function getVisitLabel(visit: VisitStamping) {
    const date = formatVisitDate(getVisitTimestamp(visit));
    const isAmbiguous = detail?.myVisits.some((other) => other.ID !== visit.ID && formatVisitDate(getVisitTimestamp(other)) === date);
    const timestamp = getVisitTimestamp(visit);
    return isAmbiguous && timestamp
      ? `${date}, ${new Date(timestamp).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`
      : date;
  }

  /** Visited according to the overview, but the visits themselves are not loaded. */
  function hasUnlistedVisits() {
    const loaded = getLoadedDetail();
    return !!loaded?.stamp.hasVisited && loaded.myVisits.length === 0;
  }

  function confirmDeleteVisit(visit: VisitStamping) {
    const remaining = (detail?.myVisits.length ?? 1) - 1;

    confirmAction({
      title: 'Besuch löschen?',
      message: [
        `Der Besuch vom ${getVisitLabel(visit)} wird endgültig gelöscht.`,
        remaining === 0 ? (hasUnlistedVisits() ? 'Ist kein weiterer Besuch eingetragen, ist die Stelle danach wieder unbesucht.' : 'Danach ist die Stelle wieder unbesucht.')
          : `Die Stelle bleibt besucht, weil noch ${remaining === 1 ? 'ein weiterer Besuch' : `${remaining} weitere Besuche`} eingetragen ${remaining === 1 ? 'ist' : 'sind'}.`,
        'Fortschritt und Abzeichen passen sich an.',
        ...(bookletChoice.hasChoice ? ['Stempel in deinen anderen Heften bleiben erhalten.'] : []),
      ].join(' '),
      confirmText: 'Löschen',
      destructive: true,
      onConfirm: () => {
        void handleDeleteVisit(visit.ID);
      },
    });
  }

  async function persistVisitDate(stampingId: string, nextVisitedAt: string) {
    if (!accessToken || busyVisitId) {
      return;
    }

    const currentVisit = detail?.myVisits.find((visit) => visit.ID === stampingId);
    if (!currentVisit || nextVisitedAt === (getVisitTimestamp(currentVisit) ?? '')) {
      return;
    }

    try {
      requireOnlineForWrite(canPerformWrites, 'Besuche können nur online bearbeitet werden.');
      setBusyVisitId(stampingId);
      setVisitDrafts((current) => ({
        ...current,
        [stampingId]: nextVisitedAt,
      }));
      const updatedStamping = await updateStamping(accessToken, stampingId, nextVisitedAt);
      updateVisitDateCaches(stampingId, updatedStamping.visitedAt || nextVisitedAt);
      void triggerHaptic('success');
      await invalidateVisitQueries(queryClient);
    } catch (nextError) {
      void triggerHaptic('error');
      if (isNetworkUnavailableError(nextError)) {
        showMessage('Offline', nextError.message);
        return;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return;
      }

      showMessage(
        'Speichern fehlgeschlagen',
        nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
      );
    } finally {
      setBusyVisitId(null);
    }
  }

  function handleSelectTab(tab: StampDetailTab) {
    // The note field stays mounted while hidden and would keep the keyboard open.
    Keyboard.dismiss();
    visitReveal.cancel();
    visitsReveal.cancel();
    setActiveTab(tab);
  }

  function handleShowVisits() {
    handleSelectTab('visits');
    void visitsReveal.reveal();
  }

  function handleToggleVisitEditing() {
    if (!canPerformWrites && !isEditingVisits) {
      showMessage('Offline', 'Besuche können nur online bearbeitet werden.');
      return;
    }

    setIsEditingVisits((current) => !current);
  }

  function openVisitPicker(visitId: string, currentValue?: string) {
    const initial = currentValue ? new Date(currentValue) : new Date();
    setPickerState({
      visitId,
      value: Number.isNaN(initial.getTime()) ? new Date() : initial,
      mode: Platform.OS === 'ios' ? 'datetime' : 'date',
    });
  }

  function handlePickerChange(event: DateTimePickerEvent, selectedDate?: Date) {
    if (!pickerState) {
      return;
    }

    if (event.type === 'dismissed') {
      setPickerState(null);
      return;
    }

    const nextValue = selectedDate ?? pickerState.value;

    if (Platform.OS === 'ios') {
      setPickerState((current) => (current ? { ...current, value: nextValue } : null));
      return;
    }

    if (pickerState.mode === 'date') {
      setPickerState({
        visitId: pickerState.visitId,
        value: nextValue,
        mode: 'time',
      });
      return;
    }

    void persistVisitDate(pickerState.visitId, nextValue.toISOString());
    setPickerState(null);
  }

  function confirmIosPicker() {
    if (!pickerState) {
      return;
    }

    void persistVisitDate(pickerState.visitId, pickerState.value.toISOString());
    setPickerState(null);
  }

  const selectedStamp = detail?.stamp;
  const persistedNote = savedNoteText;
  const normalizedNoteDraft = noteDraft.trim();
  const isNoteTooLong = normalizedNoteDraft.length > STAMP_NOTE_MAX_LENGTH;
  const isNoteDirty = normalizedNoteDraft !== persistedNote.trim();
  const hasUnsavedChanges = isNoteDirty;
  const selectedStampLatitude =
    typeof selectedStamp?.latitude === 'number' && Number.isFinite(selectedStamp.latitude)
      ? selectedStamp.latitude
      : null;
  const selectedStampLongitude =
    typeof selectedStamp?.longitude === 'number' && Number.isFinite(selectedStamp.longitude)
      ? selectedStamp.longitude
      : null;
  const hasSelectedStampCoordinates =
    selectedStampLatitude !== null && selectedStampLongitude !== null;
  const offlineRouteToCurrentPosition = useMemo(() => {
    if (
      !isOffline ||
      !userLocation ||
      selectedStampLatitude === null ||
      selectedStampLongitude === null
    ) {
      return null;
    }

    const distanceKm = haversineDistanceKm(userLocation, {
      latitude: selectedStampLatitude,
      longitude: selectedStampLongitude,
    });

    return createOfflineRouteToStampMetrics(distanceKm);
  }, [isOffline, selectedStampLatitude, selectedStampLongitude, userLocation]);
  const routeToCurrentPosition = routeToCurrentPositionQuery.data ?? offlineRouteToCurrentPosition;
  const hasOfflineRouteFallback = routeToCurrentPositionQuery.data == null && offlineRouteToCurrentPosition !== null;
  const isRouteToCurrentPositionLoading =
    locationState === 'loading' ||
    (hasSelectedStampCoordinates &&
      locationState === 'granted' &&
      routeToCurrentPositionQuery.isPending &&
      !hasOfflineRouteFallback);
  const routeToCurrentPositionError = hasOfflineRouteFallback ? null : routeToCurrentPositionQuery.error;
  const routeToCurrentPositionErrorMessage =
    routeToCurrentPositionError instanceof Error
      ? routeToCurrentPositionError.message
      : 'Route konnte nicht geladen werden.';
  const carouselImages = useMemo(() => {
    if (!detail || !selectedStamp) {
      return [] as CarouselImageItem[];
    }

    const items: CarouselImageItem[] = [];

    // Own photos come first, so the index of a hero photo is also its index here.
    for (const photo of ownPhotos) {
      items.push({
        id: `stamp-${selectedStamp.ID}-${photo.url}`,
        uri: photo.url,
        title: `${selectedStamp.number || '--'} • ${selectedStamp.name}`,
        kind: 'current',
        subtitle: 'Aktuelle Stempelstelle',
        imageCaption: photo.caption,
      });
    }

    for (const neighbor of detail.nearbyStamps) {
      const imageUri = neighbor.heroImageUrl?.trim();
      if (!imageUri) {
        continue;
      }

      items.push({
        id: `nearby-${neighbor.ID}`,
        uri: offlineUri(imageUri) ?? imageUri,
        title: `${neighbor.number || '--'} • ${neighbor.name}`,
        kind: 'nearby',
        subtitle: 'Stempel in der Nähe',
        imageCaption: neighbor.imageCaption?.trim() || undefined,
      });
    }

    const seenUris = new Set<string>();
    return items.filter((item) => {
      if (seenUris.has(item.uri)) {
        return false;
      }

      seenUris.add(item.uri);
      return true;
    });
  }, [detail, ownPhotos, selectedStamp, offlineUri]);

  const edge = useCarouselEdge(activeCarouselIndex, carouselImages.length, zoomedImageId !== null);
  const openImageCarousel = useCallback((startIndex = 0) => {
    if (carouselImages.length === 0) {
      return;
    }

    const nextIndex = Math.min(Math.max(0, startIndex), carouselImages.length - 1);
    setActiveCarouselIndex(nextIndex);
    setWebCarouselFailedImageIds({});
    setZoomedImageId(null);
    carouselImagePanOffsetRef.current = { x: 0, y: 0 };
    carouselImagePan.setValue({ x: 0, y: 0 });
    lastCarouselTapRef.current = { timestamp: 0, imageId: null };
    setIsImageCarouselVisible(true);
  }, [carouselImagePan, carouselImages.length]);

  const closeImageCarousel = useCallback(() => {
    setIsImageCarouselVisible(false);
    setActiveCarouselIndex(0);
    setWebCarouselFailedImageIds({});
    setZoomedImageId(null);
    carouselImagePanOffsetRef.current = { x: 0, y: 0 };
    carouselImagePan.setValue({ x: 0, y: 0 });
    lastCarouselTapRef.current = { timestamp: 0, imageId: null };
  }, [carouselImagePan]);

  const goToPreviousCarouselImage = useCallback(() => {
    setActiveCarouselIndex((current) => Math.max(0, current - 1));
  }, []);

  const goToNextCarouselImage = useCallback(() => {
    setActiveCarouselIndex((current) => Math.min(Math.max(0, carouselImages.length - 1), current + 1));
  }, [carouselImages.length]);

  const openCarouselImageInNewTab = useCallback(async () => {
    const activeItem = carouselImages[activeCarouselIndex];
    if (!activeItem?.uri) {
      return;
    }

    try {
      await Linking.openURL(activeItem.uri);
    } catch {
      showMessage('Bild konnte nicht geöffnet werden', 'Bitte versuche es später erneut.');
    }
  }, [activeCarouselIndex, carouselImages]);

  const clampCarouselPan = useCallback((x: number, y: number) => {
    const viewportWidth = carouselImageViewport.width || windowWidth;
    const viewportHeight = carouselImageViewport.height || windowHeight;
    const maxX = (viewportWidth * (CAROUSEL_ZOOM_SCALE - 1)) / 2;
    const maxY = (viewportHeight * (CAROUSEL_ZOOM_SCALE - 1)) / 2;
    return {
      x: Math.min(Math.max(x, -maxX), maxX),
      y: Math.min(Math.max(y, -maxY), maxY),
    };
  }, [carouselImageViewport.height, carouselImageViewport.width, windowHeight, windowWidth]);

  const resetCarouselPan = useCallback(() => {
    carouselImagePanOffsetRef.current = { x: 0, y: 0 };
    carouselImagePan.setValue({ x: 0, y: 0 });
  }, [carouselImagePan]);

  const handleCarouselImageLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width <= 0 || height <= 0) {
      return;
    }

    setCarouselImageViewport((current) => {
      if (Math.abs(current.width - width) < 0.5 && Math.abs(current.height - height) < 0.5) {
        return current;
      }

      return { width, height };
    });
  }, []);

  const handleCarouselImagePress = useCallback((imageId: string, event: GestureResponderEvent) => {
    const tapX = event.nativeEvent.locationX;
    const tapY = event.nativeEvent.locationY;
    const now = Date.now();
    const previousTap = lastCarouselTapRef.current;
    const isDoubleTap =
      previousTap.imageId === imageId &&
      now - previousTap.timestamp <= CAROUSEL_DOUBLE_TAP_DELAY_MS;

    lastCarouselTapRef.current = { timestamp: now, imageId };

    if (!isDoubleTap) {
      return;
    }

    lastCarouselTapRef.current = { timestamp: 0, imageId: null };
    setZoomedImageId((current) => {
      if (current === imageId) {
        resetCarouselPan();
        return null;
      }

      const viewportWidth = carouselImageViewport.width || windowWidth;
      const viewportHeight = carouselImageViewport.height || windowHeight;
      const offsetFromCenterX = tapX - viewportWidth / 2;
      const offsetFromCenterY = tapY - viewportHeight / 2;
      const targetPan = clampCarouselPan(
        -(CAROUSEL_ZOOM_SCALE - 1) * offsetFromCenterX,
        -(CAROUSEL_ZOOM_SCALE - 1) * offsetFromCenterY
      );

      carouselImagePanOffsetRef.current = targetPan;
      carouselImagePan.setValue(targetPan);
      return imageId;
    });
  }, [
    carouselImagePan,
    carouselImageViewport.height,
    carouselImageViewport.width,
    clampCarouselPan,
    resetCarouselPan,
    windowHeight,
    windowWidth,
  ]);

  const carouselPanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) =>
          zoomedImageId !== null &&
          (Math.abs(gestureState.dx) > CAROUSEL_PAN_THRESHOLD ||
            Math.abs(gestureState.dy) > CAROUSEL_PAN_THRESHOLD),
        onPanResponderMove: (_, gestureState) => {
          if (zoomedImageId === null) {
            return;
          }

          const next = clampCarouselPan(
            carouselImagePanOffsetRef.current.x + gestureState.dx,
            carouselImagePanOffsetRef.current.y + gestureState.dy
          );
          carouselImagePan.setValue(next);
        },
        onPanResponderRelease: (_, gestureState) => {
          if (zoomedImageId === null) {
            return;
          }

          const next = clampCarouselPan(
            carouselImagePanOffsetRef.current.x + gestureState.dx,
            carouselImagePanOffsetRef.current.y + gestureState.dy
          );
          carouselImagePanOffsetRef.current = next;
          carouselImagePan.setValue(next);
        },
        onPanResponderTerminate: (_, gestureState) => {
          if (zoomedImageId === null) {
            return;
          }

          const next = clampCarouselPan(
            carouselImagePanOffsetRef.current.x + gestureState.dx,
            carouselImagePanOffsetRef.current.y + gestureState.dy
          );
          carouselImagePanOffsetRef.current = next;
          carouselImagePan.setValue(next);
        },
      }),
    [carouselImagePan, clampCarouselPan, zoomedImageId]
  );

  useEffect(() => {
    if (!isImageCarouselVisible) {
      return;
    }

    const nextIndex = Math.min(activeCarouselIndex, Math.max(0, carouselImages.length - 1));
    if (nextIndex !== activeCarouselIndex) {
      setActiveCarouselIndex(nextIndex);
      return;
    }

    requestAnimationFrame(() => {
      carouselListRef.current?.scrollToIndex({ animated: false, index: nextIndex });
    });
  }, [activeCarouselIndex, carouselImages.length, isImageCarouselVisible]);

  const getCarouselScrollIndex = useCallback((offsetX: number) => {
    if (windowWidth <= 0) {
      return 0;
    }

    const nextIndex = Math.round(offsetX / windowWidth);
    return Math.min(Math.max(0, nextIndex), Math.max(0, carouselImages.length - 1));
  }, [carouselImages.length, windowWidth]);

  const handleCarouselScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const boundedIndex = getCarouselScrollIndex(event.nativeEvent.contentOffset.x);
      setActiveCarouselIndex((current) => (current === boundedIndex ? current : boundedIndex));
    },
    [getCarouselScrollIndex]
  );

  const handleCarouselScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const boundedIndex = getCarouselScrollIndex(event.nativeEvent.contentOffset.x);

      if (boundedIndex !== activeCarouselIndex) {
        setZoomedImageId(null);
        resetCarouselPan();
        lastCarouselTapRef.current = { timestamp: 0, imageId: null };
      }

      setActiveCarouselIndex(boundedIndex);
    },
    [activeCarouselIndex, getCarouselScrollIndex, resetCarouselPan]
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !isImageCarouselVisible) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goToPreviousCarouselImage();
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goToNextCarouselImage();
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        closeImageCarousel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeImageCarousel, goToNextCarouselImage, goToPreviousCarouselImage, isImageCarouselVisible]);

  const showLeaveDialog = useCallback((onDiscard: () => void, onSave: () => void) => {
    if (Platform.OS === 'web') {
      if (window.confirm('Notiz vor dem Verlassen speichern?')) {
        onSave();
      } else if (window.confirm('Ungespeicherte Notiz verwerfen? Mit Abbrechen weiter bearbeiten.')) {
        onDiscard();
      }
      return;
    }
    Alert.alert(
      'Änderungen speichern?',
      'Du hast ungespeicherte Änderungen. Möchtest du speichern oder verwerfen?',
      [
        { text: 'Abbrechen', style: 'cancel' },
        { text: 'Verwerfen', style: 'destructive', onPress: onDiscard },
        { text: 'Speichern', onPress: onSave },
      ]
    );
  }, []);

  const disableLeaveGuard = usePreventRemove(hasUnsavedChanges || isSavingNote, ({ repeat }) => {
    if (isSavingNote) return;
    showLeaveDialog(() => {
      // A page below may still keep this one open. The guard then works again for the next note.
      setNoteDraft(persistedNote);
      repeat();
    }, () => {
      void (async () => {
        if (await handleSaveNote()) repeat();
      })();
    });
  });

  const handleAttemptNavigateAway = useCallback(
    (action: () => void, options?: { leavesScreen?: boolean }) => {
      if (isSavingNote) {
        return;
      }

      if (!hasUnsavedChanges) {
        action();
        return;
      }

      showLeaveDialog(
        () => {
          if (options?.leavesScreen) {
            setNoteDraft(persistedNote);
            disableLeaveGuard();
          }
          action();
        },
        () => {
          void (async () => {
            const saved = await handleSaveNote();
            if (!saved) {
              return;
            }

            if (options?.leavesScreen) {
              disableLeaveGuard();
            }
            action();
          })();
        }
      );
    },
    [disableLeaveGuard, handleSaveNote, hasUnsavedChanges, isSavingNote, persistedNote, showLeaveDialog]
  );

  const handleBack = useCallback(() => {
    handleAttemptNavigateAway(
      () => {
        if (router.canGoBack()) {
          router.back();
          return;
        }

        router.replace('/(tabs)' as never);
      },
      { leavesScreen: true }
    );
  }, [handleAttemptNavigateAway, router]);

  if (!stampId) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Ungültige Stempelstelle</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (isPending && !detail) {
    return <StampDetailLoadingState onBack={handleBack} />;
  }

  if (error && !detail) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Details konnten nicht geladen werden</Text>
          <Text style={styles.errorBody}>{error.message}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!detail) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Keine Detaildaten gefunden</Text>
        </View>
      </SafeAreaView>
    );
  }

  const { stamp } = detail;
  const visited = !!stamp.hasVisited;
  const stampedUserIds = getStampedUserIdSet(stamp);
  const groupSize =
    selectedFriendIds.length > 0 ? groupUserIds.length : (stamp.groupSize ?? groupUserIds.length);
  const groupVisitedCount =
    stamp.totalGroupStampings ??
    (visited ? 1 : 0) +
      selectedMembers.filter((member) => stampedUserIds.has(member.id)).length;
  const showDeferredSkeletons = isFetching && isPlaceholderData;
  // Without saved visits only their count is known; reserve one row per visit.
  const showVisitSkeletons = showDeferredSkeletons && visited && detail.myVisits.length === 0;
  const visitSkeletonCount = getVisitSkeletonCount(stamp.myVisitCount);
  const activeCarouselItem = carouselImages[activeCarouselIndex] ?? null;
  const isWebCarousel = Platform.OS === 'web';
  const isActiveCarouselImageFailed =
    activeCarouselItem ? Boolean(webCarouselFailedImageIds[activeCarouselItem.id]) : false;
  const showNearbyCarouselPill =
    isImageCarouselVisible && activeCarouselItem?.kind === 'nearby';
  // Count own and nearby photos separately, so neighbours never look like part of the gallery.
  const carouselCounter = activeCarouselItem?.kind === 'nearby'
    ? `${activeCarouselIndex - ownPhotos.length + 1} / ${carouselImages.length - ownPhotos.length}`
    : `${activeCarouselIndex + 1} / ${ownPhotos.length}`;
  const bottomInset = Math.max(insets.bottom, 0);
  // Active warnings stay above the tabs; the all-clear text belongs to the overview.
  const hasActiveNotices = parseActiveNotices(stamp.activeNotices).length > 0;
  const noticesSection = (
    <StampNoticesSection key={stamp.ID} stampId={stamp.ID} value={stamp.activeNotices} />
  );

  return (
    <SafeAreaView key={fontScale} edges={['top', 'bottom']} style={styles.safeArea}>
      <BuddyBackdrop />
      <StampingSuccessToast
        message="Besuch auf diesem Gerät gespeichert."
        onHide={() => setIsStampSuccessToastVisible(false)}
        topOffset={insets.top + 10}
        visible={isStampSuccessToastVisible}
      />
      <KeyboardViewport style={styles.scrollViewport} {...stretchyHeader.panHandlers}>
        <AndroidHeaderGesture gesture={stretchyHeader.androidGesture}>
        <Animated.ScrollView
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          ref={setScrollRef}
          onScrollBeginDrag={() => { visitReveal.onUserScroll(); visitsReveal.cancel(); }}
          alwaysBounceVertical
          bounces
          contentContainerStyle={styles.scrollContent}
          onScroll={stretchyHeader.onScroll}
          scrollEventThrottle={16}
          overScrollMode="never"
          refreshControl={
            stretchyHeader.usesNativeBounce ? (
              <RefreshControl
                onRefresh={handleRefresh}
                refreshing={isPullRefreshing}
                tintColor={colors.app.primary}
              />
            ) : undefined
          }
          showsVerticalScrollIndicator={false}>
          <Animated.View ref={visitReveal.contentRef} collapsable={false} style={stretchyHeader.contentStyle}>
            <View style={[styles.hero, { height: heroHeight }]}>
              <Animated.View style={[styles.heroBackground, stretchyHeader.backgroundStyle]}>
                <LinearGradient colors={heroGradient(visited)} style={StyleSheet.absoluteFill}>
                  {heroImageUri ? (
                    <StampHeroPager
                      accessToken={accessToken}
                      index={heroIndex}
                      onIndexChange={setSelectedHeroIndex}
                      onOpen={(index) => {
                        if (!stretchyHeader.didPull.current) openImageCarousel(index);
                      }}
                      onTitlePhotoLoad={({ width, height }) => setHeroImageSize((current) =>
                        current?.uri === heroImageUri && current.width === width && current.height === height
                          ? current
                          : { uri: heroImageUri, width, height })}
                      photos={ownPhotos}
                    />
                  ) : null}
                </LinearGradient>
              </Animated.View>
              {!heroImageUri && carouselImages.length > 0 ? (
                <Pressable
                  accessibilityLabel="Fotos aus der Nähe ansehen"
                  accessibilityRole="button"
                  onPress={() => {
                    if (!stretchyHeader.didPull.current) openImageCarousel(0);
                  }}
                  style={({ pressed }) => [
                    styles.heroImagePressable,
                    pressed && styles.heroImagePressablePressed,
                  ]}
                />
              ) : null}
              <BackButton onPress={handleBack} />

              <View style={[styles.topRightActions, fontScale >= 1.5 && styles.topRightActionsLargeText]}>
                {isGuest ? null : (
                  <Pressable
                    accessibilityHint={visited ? 'Dort kannst du einzelne Besuche löschen.' : undefined}
                    accessibilityLabel={visited ? 'Besucht. Meine Besuche anzeigen' : 'Unbesucht'}
                    accessibilityRole={visited ? 'button' : 'text'}
                    focusable={visited}
                    onPress={visited ? handleShowVisits : undefined}
                    style={({ pressed }) => [styles.statusPillPressable, visited && pressed && styles.topButtonPressed]}>
                    <ConfirmPulse value={visited} style={[styles.statusPill, visited ? styles.statusPillVisited : styles.statusPillOpen]}>
                      <IconSwap
                        color={visited ? colors.app.primary : colors.app.warning}
                        name={visited ? 'check' : 'x'}
                        size={11}
                      />
                      <Text
                        style={[
                          styles.statusPillLabel,
                          visited ? styles.statusPillLabelVisited : styles.statusPillLabelOpen,
                        ]}>
                        {visited ? 'Besucht' : 'Unbesucht'}
                      </Text>
                      {visited ? <Feather color={colors.app.primary} name="chevron-right" size={14} /> : null}
                    </ConfirmPulse>
                  </Pressable>
                )}
                <Pressable
                  accessibilityLabel="Stempelstelle teilen"
                  accessibilityRole="button"
                  onPress={handleShare}
                  style={({ pressed }) => [styles.shareHeaderButton, pressed && styles.topButtonPressed]}>
                  <Feather color={colors.ink('#3a4f84')} name="share-2" size={14} />
                  <Text style={styles.shareHeaderButtonLabel}>Teilen</Text>
                </Pressable>
                {isAdmin ? (
                  <DetailOverflowMenu
                    actions={[
                      {
                        key: 'edit-stamp',
                        label: 'Bearbeiten',
                        icon: 'edit-2',
                        onPress: () =>
                          handleAttemptNavigateAway(() => {
                            router.push(`/admin/stamps/${stamp.ID}` as never);
                          }),
                      },
                    ]}
                  />
                ) : null}
              </View>
              <View style={styles.heroBadge}>
                <Text style={styles.heroBadgeText}>Stempel {stamp.number || '--'}</Text>
              </View>
              {ownPhotos.length > 1 ? (
                <View pointerEvents="none" style={[styles.heroBadge, styles.heroPhotoCounter]}>
                  <Text accessibilityLabel={`Foto ${heroIndex + 1} von ${ownPhotos.length}`} style={styles.heroBadgeText}>
                    {heroIndex + 1} / {ownPhotos.length}
                  </Text>
                </View>
              ) : null}
            </View>
            {heroCaption ? (
              <View style={styles.heroCaptionWrap}>
                <Markdown
                  style={{
                    body: styles.heroCaptionBody,
                    paragraph: styles.heroCaptionParagraph,
                    text: styles.heroCaptionBody,
                    strong: styles.heroCaptionStrong,
                    link: styles.heroCaptionLink,
                  }}>
                  {heroCaption}
                </Markdown>
              </View>
            ) : null}

            <View style={styles.body}>
              <Text textBreakStrategy="balanced" style={styles.title}>{stamp.name}</Text>
              <StampCatalogInfo stamp={stamp} />
              {hasActiveNotices ? noticesSection : null}

              {isGuest ? null : <DetailTabs active={activeTab} onSelect={handleSelectTab} tabs={STAMP_DETAIL_TABS} />}

              {/* Inactive tabs stay mounted, so drafts, edits and the map survive switching. */}
              <View style={[styles.tabPanel, !isGuest && activeTab !== 'overview' && styles.tabPanelHidden]}>
                {stamp.description?.trim() ? (
                  <Text style={styles.description}>{stamp.description.trim()}</Text>
                ) : showDeferredSkeletons ? (
                  <View style={styles.descriptionSkeleton}>
                    <SkeletonLine width="100%" />
                    <SkeletonLine width="92%" />
                    <SkeletonLine width="64%" />
                  </View>
                ) : (
                  <Text style={styles.description}>Keine Beschreibung für diese Stempelstelle verfügbar.</Text>
                )}

                <StampMiniMap
                  isLoading={showDeferredSkeletons}
                  isOffline={isOffline}
                  onPress={handleShowOnMap}
                  stamp={stamp}
                />

                {hasActiveNotices ? null : noticesSection}
              </View>

              {isGuest ? (
                <SectionCard title="Mehr mit Anmeldung">
                  <LockedGuestRows body="Angemeldet speicherst du Besuche und Notizen, meldest Sperrungen und siehst, was in der Nähe liegt und welche Freunde schon hier waren." />
                </SectionCard>
              ) : (
                <>
                  <View style={[styles.tabPanel, activeTab !== 'nearby' && styles.tabPanelHidden]}>
                    <CurrentPositionDistanceSection
                      actionLabel="Distanz berechnen"
                      errorText={routeToCurrentPositionErrorMessage}
                      loadingLineWidths={['72%', '56%']}
                      noCoordinatesText="Für diese Stempelstelle liegen keine Koordinaten vor."
                      onRequestDistance={() => {
                        void handleRequestRouteToStamp();
                      }}
                      promptText="Tippe auf den Button, um die Distanz zu Fuß und die Höhenmeter von deinem aktuellen Standort zur Stempelstelle zu berechnen."
                      retryLabel="Erneut versuchen"
                      title="Von aktueller Position"
                      status={
                        !hasSelectedStampCoordinates
                          ? 'no-coordinates'
                          : locationState === 'idle'
                            ? 'idle'
                            : locationState === 'denied'
                              ? 'denied'
                              : isRouteToCurrentPositionLoading
                                ? 'loading'
                                : routeToCurrentPositionError
                                  ? 'error'
                                  : routeToCurrentPosition
                                    ? 'ready'
                                    : 'error'
                      }>
                      {routeToCurrentPosition ? (
                        <View style={styles.routeSummaryCard}>
                          <View style={[styles.rowBadge, styles.rowBadgeRoute]}>
                            <Feather color={colors.ink('#b56928')} name="map-pin" size={14} />
                          </View>
                          <View style={styles.rowBody}>
                            <Text style={styles.rowTitle}>Aktuelle Position</Text>
                            <Text style={styles.rowMeta}>
                              {formatDistanceMeters(routeToCurrentPosition.distanceMeters, routeToCurrentPosition.isStraightLine)}
                              {routeToCurrentPosition.isStraightLine === false ? ' zu Fuß' : ''}
                              {formatElevationSummary(
                                routeToCurrentPosition.elevationGainMeters,
                                routeToCurrentPosition.elevationLossMeters
                              )}
                            </Text>
                          </View>
                          <Pressable
                            accessibilityLabel="Route zur aktuellen Position aktualisieren"
                            accessibilityRole="button"
                            disabled={routeToCurrentPositionQuery.isFetching || isOffline}
                            onPress={() => {
                              if (isOffline) {
                                showMessage('Offline', OFFLINE_REFRESH_MESSAGE);
                                return;
                              }

                              void routeToCurrentPositionQuery.refetch();
                            }}
                            style={({ pressed }) => [
                              styles.routeRefreshButton,
                              (routeToCurrentPositionQuery.isFetching || isOffline) && styles.routeRefreshButtonDisabled,
                              pressed &&
                              !routeToCurrentPositionQuery.isFetching &&
                              !isOffline &&
                              styles.sectionActionPressed,
                            ]}>
                            <Feather
                              color={colors.app.textSecondary}
                              name={routeToCurrentPositionQuery.isFetching ? 'refresh-cw' : 'rotate-cw'}
                              size={14}
                            />
                          </Pressable>
                        </View>
                      ) : null}
                    </CurrentPositionDistanceSection>

                    <SectionCard title="Parkplätze in der Nähe">
                      {showDeferredSkeletons && detail.nearbyParking.length === 0 ? (
                        <>
                          <SkeletonLine width="86%" />
                          <SkeletonLine width="78%" />
                          <SkeletonLine width="82%" />
                        </>
                      ) : detail.nearbyParking.length > 0 ? (
                        detail.nearbyParking.map((parking) => (
                          <Pressable
                            key={parking.ID}
                            onPress={() =>
                              handleAttemptNavigateAway(() => {
                                router.push(`/parking/${parking.ID}` as never);
                              })
                            }
                            style={({ pressed }) => [styles.rowItem, pressed && styles.rowItemPressed]}>
                            <View style={[styles.rowBadge, styles.rowBadgeParking]}>
                              <Text style={[styles.rowBadgeLabel, styles.rowBadgeLabelParking]}>P</Text>
                            </View>
                            <View style={styles.rowBody}>
                              <Text style={styles.rowTitle}>{parking.name}</Text>
                              <Text style={styles.rowMeta}>
                                {formatDistance(parking.distanceKm, parking.isStraightLine)}
                                {parking.durationMinutes ? ` • ${formatDuration(parking.durationMinutes)}` : ''}
                                {formatElevationSummary(parking.elevationGainMeters, parking.elevationLossMeters)}
                              </Text>
                            </View>
                            <Feather color={colors.ink('#778277')} name="chevron-right" size={18} />
                          </Pressable>
                        ))
                      ) : (
                        <Text style={styles.emptySectionText}>
                          {detail.unavailable?.includes('nearbyParking')
                            ? 'Parkplätze in der Nähe konnten nicht geladen werden.'
                            : 'Keine Parkplätze in der Nähe gefunden.'}
                        </Text>
                      )}
                    </SectionCard>

                    <SectionCard title="Stempel in der Nähe">
                      {showDeferredSkeletons && detail.nearbyStamps.length === 0 ? (
                        <>
                          <SkeletonRow />
                          <SkeletonRow />
                          <SkeletonRow />
                        </>
                      ) : detail.nearbyStamps.length > 0 ? (
                        detail.nearbyStamps.map((neighbor) => (
                          <Pressable
                            key={neighbor.ID}
                            onPress={() =>
                              handleAttemptNavigateAway(() => {
                                router.push(`/stamps/${neighbor.ID}` as never);
                              })
                            }
                            style={({ pressed }) => [styles.rowItem, pressed && styles.rowItemPressed]}>
                            {neighbor.heroImageUrl ? (
                              <StampImage
                                cachePolicy="disk"
                                contentFit="cover"
                                source={buildAuthenticatedImageSource(offlineUri(neighbor.heroImageUrl) ?? neighbor.heroImageUrl, accessToken, { width: 128 })}
                                style={styles.rowArtwork}
                              />
                            ) : (
                              <View style={[styles.rowBadge, styles.rowBadgeStamp]}>
                                <Text style={[styles.rowBadgeLabel, styles.rowBadgeLabelStamp]}>{neighbor.number || '--'}</Text>
                              </View>
                            )}
                            <View style={styles.rowBody}>
                              <Text style={styles.rowTitle}>
                                {neighbor.number || '--'} {'\u2022'} {neighbor.name}
                              </Text>
                              <StampNoticeBadge value={neighbor.activeNotices} />
                              <Text style={styles.rowMeta}>
                                {formatDistance(neighbor.distanceKm, neighbor.isStraightLine)}
                                {neighbor.durationMinutes ? ` • ${formatDuration(neighbor.durationMinutes)}` : ''}
                                {formatElevationSummary(neighbor.elevationGainMeters, neighbor.elevationLossMeters)}
                              </Text>
                            </View>
                            <Feather color={colors.ink('#778277')} name="chevron-right" size={18} />
                          </Pressable>
                        ))
                      ) : (
                        <View style={styles.emptyNearbyStampsState}>
                          <Image
                            contentFit="contain"
                            source={emptyNearbyStampsIllustration}
                            style={styles.emptyNearbyStampsIllustration}
                          />
                          <Text style={[styles.emptySectionText, styles.emptyNearbyStampsText]}>
                            {detail.unavailable?.includes('nearbyStamps')
                              ? 'Stempel in der Nähe konnten nicht geladen werden.'
                              : 'Keine Stempel in der Nähe gefunden.'}
                          </Text>
                        </View>
                      )}
                    </SectionCard>
                    <RouteSourceNote sources={[routeToCurrentPositionQuery.data, ...detail.nearbyParking, ...detail.nearbyStamps].map((route) => route?.source)} />
                  </View>

                  <View style={[styles.tabPanel, activeTab !== 'visits' && styles.tabPanelHidden]}>
                    <RevealedSection reveal={visitsReveal}>
                      <SectionCard
                        title="Meine bisherigen Besuche"
                        action={
                          showVisitSkeletons ? (
                            <SkeletonText
                              sample="Datum ändern"
                              style={styles.sectionAction}
                              textStyle={styles.sectionActionLabel}
                            />
                          ) : detail.myVisits.length > 0 && !isPlaceholderData ? (
                            <Pressable
                              accessibilityRole="button"
                              disabled={!!busyVisitId || !canPerformWrites}
                              onPress={handleToggleVisitEditing}
                              style={({ pressed }) => [
                                styles.sectionAction,
                                (busyVisitId || !canPerformWrites) && styles.visitActionDisabled,
                                pressed && canPerformWrites && styles.sectionActionPressed,
                              ]}>
                              <Text style={styles.sectionActionLabel}>
                                {isEditingVisits ? 'Fertig' : 'Datum ändern'}
                              </Text>
                            </Pressable>
                          ) : null
                        }>
                        {showVisitSkeletons ? (
                          Array.from({ length: visitSkeletonCount }, (_, index) => (
                            <View key={index} testID="visit-skeleton" style={styles.visitCard}>
                              <SkeletonText sample="00. September 0000" textStyle={styles.simpleItemTitle} />
                            </View>
                          ))
                        ) : detail.myVisits.length > 0 ? (
                          <>
                            {detail.myVisits.map((visit) => {
                              const date = getVisitLabel(visit);
                              // A visit still being saved has no lasting ID yet.
                              const deleteDisabled = !!busyVisitId || visit.ID.startsWith('optimistic-') || !canDeleteVisit(visit.ID);
                              return (
                                <View key={visit.ID} style={[styles.visitRow, fontScale >= 1.5 && styles.visitRowLargeText]}>
                                  <View
                                    ref={visitReveal.isRevealed(visit.ID) ? visitReveal.rowRef : undefined}
                                    collapsable={false}
                                    style={fontScale >= 1.5 ? styles.visitDateLargeText : styles.visitDate}>
                                    {visitReveal.isRevealed(visit.ID) ? (
                                      <VisitHighlight reveal={visitReveal} showBadge={!isEditingVisits} />
                                    ) : null}
                                    {isEditingVisits ? (
                                      <Pressable
                                        accessibilityLabel={`Datum ${date} ändern`}
                                        accessibilityRole="button"
                                        disabled={!!busyVisitId || !canPerformWrites || visit.pendingSync}
                                        onPress={() => openVisitPicker(visit.ID, visitDrafts[visit.ID])}
                                        style={({ pressed }) => [
                                          styles.visitPickerButton,
                                          (!!busyVisitId || !canPerformWrites || visit.pendingSync) && styles.visitActionDisabled,
                                          pressed && styles.sectionActionPressed,
                                        ]}>
                                        <Text style={styles.visitPickerLabel}>
                                          {visitDrafts[visit.ID]
                                            ? formatEditableVisitDate(visitDrafts[visit.ID])
                                            : 'Zeit wählen'}
                                        </Text>
                                        <Feather color={colors.app.textMuted} name="calendar" size={16} />
                                      </Pressable>
                                    ) : (
                                      <Text style={styles.simpleItemTitle}>{date}</Text>
                                    )}
                                  </View>
                                  <Pressable
                                    accessibilityLabel={`Besuch vom ${date} löschen`}
                                    accessibilityRole="button"
                                    accessibilityState={{ disabled: deleteDisabled, busy: busyVisitId === visit.ID }}
                                    disabled={deleteDisabled}
                                    onPress={() => confirmDeleteVisit(visit)}
                                    style={({ pressed }) => [
                                      styles.visitDeleteButton,
                                      deleteDisabled && styles.visitActionDisabled,
                                      pressed && styles.sectionActionPressed,
                                    ]}>
                                    <Feather color={colors.buddy.error} name="trash-2" size={15} />
                                    <Text style={styles.visitDeleteLabel}>Löschen</Text>
                                  </Pressable>
                                </View>
                              );
                            })}
                            <Text style={styles.visitHint}>
                              {detail.myVisits.some((visit) => !canDeleteVisit(visit.ID))
                                ? DELETE_OFFLINE_MESSAGE
                                : detail.myVisits.length === 1 && !detail.myVisits[0].pendingSync
                                  ? 'Falsch gestempelt? Lösche den Besuch, dann ist die Stelle wieder unbesucht.'
                                  : 'Falsch gestempelt? Lösche den einzelnen Besuch. Sind alle Besuche gelöscht, ist die Stelle wieder unbesucht.'}
                            </Text>
                          </>
                        ) : (
                          <Text style={styles.emptySectionText}>
                            {!visited ? 'Noch kein Besuch gestempelt.'
                              : isOffline ? 'Deine Besuche erscheinen, sobald du wieder Empfang hast.'
                              : 'Deine Besuche konnten nicht geladen werden.'}
                          </Text>
                        )}
                      </SectionCard>
                    </RevealedSection>

                    <StampNoteSection
                      syncStatus={offlineNotes.isNative ? offlineNotes.storageError ?? (!offlineNotes.ready
                        ? 'Lokaler Notizspeicher wird geladen.'
                        : localNote?.status === 'conflict' ? 'Konflikt: Die Notiz wurde auf einem anderen Gerät geändert.'
                        : localNote?.status === 'error' ? 'Übertragung fehlgeschlagen. Notiz bleibt auf diesem Gerät; erneuter Versuch folgt.'
                        : localNote ? (offlineNotes.syncing ? 'Notiz wird synchronisiert …' : 'Auf Gerät gespeichert · Synchronisierung ausstehend')
                        : isPlaceholderData && !isFetching ? 'Eine vorhandene Notiz erscheint, sobald du wieder Empfang hast.'
                        : 'Notiz synchronisiert') : undefined}
                      remoteNote={localNote?.status === 'conflict' ? localNote.remote?.note ?? '' : undefined}
                      onResolve={localNote?.status === 'conflict' ? (choice) => {
                        const remoteText = localNote.remote?.note ?? '';
                        void offlineNotes.resolve(stampId!, choice).then(() => {
                          if (choice === 'remote') { persistedNoteRef.current = remoteText; setNoteDraft(remoteText); }
                        }).catch((e) => showMessage('Speichern fehlgeschlagen', e.message));
                      } : undefined}
                      onRetry={offlineNotes.storageError || localNote?.status === 'error' ? () => { void offlineNotes.retry(); } : undefined}
                      isDirty={isNoteDirty}
                      isSaving={isSavingNote}
                      isTooLong={isNoteTooLong}
                      maxLength={STAMP_NOTE_MAX_LENGTH}
                      noteDraft={noteDraft}
                      noteLength={normalizedNoteDraft.length}
                      onChangeNote={(value) => {
                        if (!editBaseRef.current) editBaseRef.current = { base: detail?.myNote ?? null };
                        setNoteDraft(value);
                      }}
                      onSave={() => {
                        void handleSaveNote();
                      }}
                    />

                    <SectionCard action={<GroupSelector />} title="Wandergruppe">
                      {selectedFriendIds.length > 0 ? (
                        <>
                          <Text style={styles.groupSummary}>
                            {groupVisitedCount} von {groupSize} Gruppenmitgliedern waren hier.
                          </Text>
                          <View style={styles.groupMemberList}>
                            <View
                              accessibilityLabel={`Ich: ${visited ? 'besucht' : 'offen'}`}
                              accessible
                              style={styles.groupMemberRow}>
                              <GroupMemberStatusAvatar
                                accessible={false}
                                accessibilityName="Ich"
                                image={currentUserProfile?.picture}
                                index={0}
                                name={currentUserProfile?.name?.trim() || 'Ich'}
                                testID="stamp-detail-group-avatar-self"
                                visited={visited}
                              />
                              <Text style={styles.groupMemberName}>Ich</Text>
                              <Text style={styles.groupMemberStatus}>
                                {visited ? 'besucht' : 'offen'}
                              </Text>
                            </View>
                            {selectedMembers.map((member, memberIndex) => {
                              const memberVisited = stampedUserIds.has(member.id);
                              return (
                                <View
                                  accessibilityLabel={`${member.name}: ${
                                    memberVisited ? 'besucht' : 'offen'
                                  }`}
                                  accessible
                                  key={member.id}
                                  style={styles.groupMemberRow}>
                                  <GroupMemberStatusAvatar
                                    accessible={false}
                                    accessibilityName={member.name}
                                    image={member.picture}
                                    index={memberIndex + 1}
                                    name={member.name}
                                    testID={`stamp-detail-group-avatar-${member.id}`}
                                    visited={memberVisited}
                                  />
                                  <Text style={styles.groupMemberName}>{member.name}</Text>
                                  <Text style={styles.groupMemberStatus}>
                                    {memberVisited ? 'besucht' : 'offen'}
                                  </Text>
                                </View>
                              );
                            })}
                          </View>
                        </>
                      ) : (
                        <Text style={styles.emptySectionText}>
                          Wähle Freunde oder weitere Hefte aus, um den gemeinsamen Fortschritt zu sehen.
                        </Text>
                      )}
                    </SectionCard>

                    <OtherBookletsCard stampId={stamp.ID} />

                    <SectionCard title="Freunde hier gewesen">
                      {showDeferredSkeletons ? (
                        <>
                          <SkeletonRow />
                          <SkeletonRow />
                        </>
                      ) : detail.friendVisits.length > 0 ? (
                        <FriendsList
                          items={detail.friendVisits.map((visit) => ({
                            id: visit.id,
                            name: visit.name,
                            image: visit.picture,
                            subtitle: `Zuletzt besucht: ${formatVisitDate(getVisitTimestamp(visit))}`,
                          }))}
                        />
                      ) : (
                        <Text style={styles.emptySectionText}>
                          {isPlaceholderData
                            ? 'Freundesbesuche erscheinen, sobald du wieder Empfang hast.'
                            : detail.unavailable?.includes('friendVisits')
                            ? 'Freundesbesuche konnten nicht geladen werden.'
                            : 'Noch keine Freundesbesuche für diese Stelle.'}
                        </Text>
                      )}
                    </SectionCard>
                  </View>
                </>
              )}
            </View>
          </Animated.View>
        </Animated.ScrollView>
        </AndroidHeaderGesture>
        {!stretchyHeader.usesNativeBounce && isPullRefreshing ? (
          <ActivityIndicator color={colors.app.primary} style={styles.refreshIndicator} />
        ) : null}
      </KeyboardViewport>

      {/* Eine ScrollView schneidet den animierten Stempel ab, der über die Leiste hinausragt.
          Scrollen ist nur bei sehr großer Schrift nötig. */}
      <BottomDockContainer
        contentStyle={[styles.bottomDock, { paddingBottom: Math.max(12, bottomInset) }]}
        scrollable={fontScale >= 1.5}>
        <View style={styles.bottomActions}>
          <View style={[styles.secondaryButtonRow, fontScale >= 1.5 && { flexDirection: 'column' }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Navigation starten"
              onPress={handleStartNavigation}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.secondaryButtonHalf,
                styles.secondaryButtonWithIcon,
                pressed && styles.secondaryButtonPressed,
              ]}>
              <Feather color={colors.app.textSecondary} name="navigation" size={16} />
              <Text style={styles.secondaryButtonLabel}>Navigation starten</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Auf Karte anzeigen"
              onPress={handleShowOnMap}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.secondaryButtonHalf,
                styles.secondaryButtonWithIcon,
                pressed && styles.secondaryButtonPressed,
              ]}>
              <Feather color={colors.app.textSecondary} name="map-pin" size={16} />
              <Text style={styles.secondaryButtonLabel}>Auf Karte anzeigen</Text>
            </Pressable>
          </View>
          {!isGuest && selectedFriendIds.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={!accessToken || !canPerformWrites}
              onPress={() => setIsGroupStampDialogVisible(true)}
              style={({ pressed }) => [
                styles.groupStampButton,
                (!accessToken || !canPerformWrites) && styles.primaryButtonDisabled,
                pressed && canPerformWrites && styles.secondaryButtonPressed,
              ]}>
              <Feather color={colors.ink('#59483f')} name="users" size={16} />
              <Text style={styles.groupStampButtonLabel}>Für Gruppe stempeln</Text>
            </Pressable>
          ) : null}
          <StampPressStage enabled={!isStamping && (isGuest || canRecordVisit)} style={styles.primaryStampStage}>
            {({ buttonAnimatedStyle, isTouchActive, onPressIn, onPressOut }) => (
              <Animated.View
                ref={visitReveal.buttonRef}
                collapsable={false}
                style={[
                  styles.primaryButtonShadow,
                  isTouchActive && styles.primaryButtonShadowPressed,
                  buttonAnimatedStyle,
                ]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isGuest ? 'Anmelden zum Stempeln' : isStamping ? 'Stemple...' : visited ? 'Erneut stempeln' : 'Besuch stempeln'}
                  disabled={isStamping || (!isGuest && !canRecordVisit)}
                  onPress={handlePrimaryStampButtonPress}
                  onPressIn={(event) => {
                    stampPressedAtRef.current = Date.now();
                    onPressIn(event);
                  }}
                  onPressOut={onPressOut}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    (isStamping || (!isGuest && !canRecordVisit)) && styles.primaryButtonDisabled,
                    pressed && !isStamping && (isGuest || canRecordVisit) && styles.primaryButtonPressed,
                  ]}>
                  {/* Touches on the label must report their position within the button, where the stamp lands. */}
                  <View pointerEvents="none" style={styles.primaryButtonContent}>
                    <IconSwap color={colors.app.background} name={visited ? 'refresh-cw' : 'check-circle'} size={16} />
                    <Text style={styles.primaryButtonLabel}>
                      {isGuest
                        ? 'Anmelden zum Stempeln'
                        : isStamping
                        ? 'Stemple...'
                        : visited
                          ? 'Erneut stempeln'
                          : 'Besuch stempeln'}
                    </Text>
                  </View>
                </Pressable>
              </Animated.View>
            )}
          </StampPressStage>
        </View>
      </BottomDockContainer>
      <VisitFlightLayer reveal={visitReveal} />

      <GroupStampDialog
        currentUserAlreadyStamped={visited}
        includeCurrentUser={!visited}
        onClose={() => setIsGroupStampDialogVisible(false)}
        onSuccess={() => setIsGroupStampDialogVisible(false)}
        stampId={stamp.ID}
        stampName={`${stamp.number || '--'} • ${stamp.name}`}
        visible={isGroupStampDialogVisible}
      />

      <Modal
        animationType="fade"
        onRequestClose={closeImageCarousel}
        presentationStyle="fullScreen"
        statusBarTranslucent
        visible={isImageCarouselVisible}>
        <StatusBar style="light" />
        <View style={styles.carouselScreen}>
          {isWebCarousel ? (
            <View style={styles.webCarouselContent}>
              <View style={styles.webCarouselStage}>
                {activeCarouselItem ? (
                  isActiveCarouselImageFailed ? (
                    <View style={styles.webCarouselFallback}>
                      <Text style={styles.webCarouselFallbackTitle}>Bild konnte nicht geladen werden</Text>
                      <Pressable
                        onPress={() => void openCarouselImageInNewTab()}
                        style={({ pressed }) => [
                          styles.webCarouselFallbackButton,
                          pressed && styles.topButtonPressed,
                        ]}>
                        <Feather color="#b4d6ff" name="external-link" size={14} />
                        <Text style={styles.webCarouselFallbackButtonLabel}>Originalbild öffnen</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Image
                      cachePolicy="disk"
                      contentFit="contain"
                      onError={() => {
                        setWebCarouselFailedImageIds((current) => {
                          if (current[activeCarouselItem.id]) {
                            return current;
                          }

                          return {
                            ...current,
                            [activeCarouselItem.id]: true,
                          };
                        });
                      }}
                      source={buildAuthenticatedImageSource(activeCarouselItem.uri, accessToken)}
                      style={styles.webCarouselImage}
                    />
                  )
                ) : null}
              </View>

              <View style={styles.webCarouselNavRow}>
                <Pressable
                  disabled={activeCarouselIndex <= 0}
                  onPress={goToPreviousCarouselImage}
                  style={({ pressed }) => [
                    styles.webCarouselNavButton,
                    activeCarouselIndex <= 0 && styles.webCarouselNavButtonDisabled,
                    pressed && activeCarouselIndex > 0 && styles.topButtonPressed,
                  ]}>
                  <Feather color={OnImage} name="chevron-left" size={18} />
                  <Text style={styles.webCarouselNavButtonLabel}>Zurück</Text>
                </Pressable>

                <Pressable
                  disabled={activeCarouselIndex >= carouselImages.length - 1}
                  onPress={goToNextCarouselImage}
                  style={({ pressed }) => [
                    styles.webCarouselNavButton,
                    activeCarouselIndex >= carouselImages.length - 1 && styles.webCarouselNavButtonDisabled,
                    pressed && activeCarouselIndex < carouselImages.length - 1 && styles.topButtonPressed,
                  ]}>
                  <Text style={styles.webCarouselNavButtonLabel}>Weiter</Text>
                  <Feather color={OnImage} name="chevron-right" size={18} />
                </Pressable>
              </View>

              {activeCarouselItem ? (
                <View style={styles.carouselCaptionWrap}>
                  <Text style={styles.carouselCaptionTitle}>{activeCarouselItem.title}</Text>
                  {activeCarouselItem.subtitle ? (
                    <Text style={styles.carouselCaptionSubtitle}>{activeCarouselItem.subtitle}</Text>
                  ) : null}
                  {activeCarouselItem.imageCaption ? (
                    <Markdown
                      style={{
                        body: styles.carouselCaptionBody,
                        paragraph: styles.carouselCaptionParagraph,
                        text: styles.carouselCaptionBody,
                        strong: styles.carouselCaptionStrong,
                        link: styles.carouselCaptionLink,
                      }}>
                      {activeCarouselItem.imageCaption}
                    </Markdown>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : (
            <Animated.View {...edge.handlers} style={{ flex: 1, transform: [{ translateX: edge.offset }] }}>
            <FlatList
              bounces={edge.bounces}
              overScrollMode="never"
              data={carouselImages}
              getItemLayout={(_, index) => ({
                index,
                length: windowWidth,
                offset: windowWidth * index,
              })}
              horizontal
              initialNumToRender={1}
              keyExtractor={(item) => item.id}
              onScroll={handleCarouselScroll}
              onMomentumScrollEnd={handleCarouselScrollEnd}
              pagingEnabled
              ref={carouselListRef}
              scrollEventThrottle={16}
              scrollEnabled={zoomedImageId === null}
              renderItem={({ item }) => (
                <View style={[styles.carouselSlide, { width: windowWidth }]}>
                  <Pressable
                    accessibilityLabel={item.kind === 'nearby' ? 'Foto einer Stempelstelle in der Nähe' : 'Foto der Stempelstelle'}
                    accessibilityRole="image"
                    onLayout={handleCarouselImageLayout}
                    onPress={(event) => handleCarouselImagePress(item.id, event)}
                    style={styles.carouselImagePressable}>
                    <Animated.View
                      style={[
                        styles.carouselImageTransform,
                        zoomedImageId === item.id
                          ? {
                              transform: [
                                { translateX: carouselImagePan.x },
                                { translateY: carouselImagePan.y },
                              ],
                            }
                          : undefined,
                      ]}
                      {...(zoomedImageId === item.id ? carouselPanResponder.panHandlers : {})}>
                      <Animated.View
                        style={[
                          styles.carouselImageScaleLayer,
                          zoomedImageId === item.id
                            ? { transform: [{ scale: CAROUSEL_ZOOM_SCALE }] }
                            : undefined,
                        ]}>
                        <Image
                          cachePolicy="disk"
                          contentFit="contain"
                          source={buildAuthenticatedImageSource(item.uri, accessToken)}
                          style={styles.carouselImage}
                        />
                      </Animated.View>
                    </Animated.View>
                  </Pressable>
                  <View style={styles.carouselCaptionWrap}>
                    <Text style={styles.carouselCaptionTitle}>{item.title}</Text>
                    {item.subtitle ? (
                      <Text style={styles.carouselCaptionSubtitle}>{item.subtitle}</Text>
                    ) : null}
                    {item.imageCaption ? (
                      <Markdown
                        style={{
                          body: styles.carouselCaptionBody,
                          paragraph: styles.carouselCaptionParagraph,
                          text: styles.carouselCaptionBody,
                          strong: styles.carouselCaptionStrong,
                          link: styles.carouselCaptionLink,
                        }}>
                        {item.imageCaption}
                      </Markdown>
                    ) : null}
                  </View>
                </View>
              )}
              showsHorizontalScrollIndicator={false}
            />
            </Animated.View>
          )}

          <View style={[styles.carouselTopBar, { top: insets.top + 12 }]}>
            <Pressable
              accessibilityLabel="Schließen"
              accessibilityRole="button"
              hitSlop={14}
              onPress={closeImageCarousel}
              style={({ pressed }) => [styles.carouselCloseButton, pressed && styles.topButtonPressed]}>
              <Feather color={OnImage} name="x" size={18} />
            </Pressable>
            {showNearbyCarouselPill ? (
              <View style={styles.carouselNearbyPill}>
                <Feather color={colors.buddy.routeOrder} name="map-pin" size={12} />
                <Text style={styles.carouselNearbyPillLabel}>Stempel in der Nähe</Text>
              </View>
            ) : null}
            <Text style={styles.carouselCounterLabel}>
              {activeCarouselItem ? carouselCounter : '0 / 0'}
            </Text>
          </View>
        </View>
      </Modal>

      {pickerState && Platform.OS === 'ios' ? (
        <Modal animationType="slide" transparent visible>
          <View style={styles.modalScrim}>
            <DialogBackdrop />
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Besuchszeit wählen</Text>
              <DateTimePicker
                display="spinner"
                mode="datetime"
                onChange={handlePickerChange}
                textColor={colors.app.text}
                themeVariant={colors.scheme}
                value={pickerState.value}
              />
              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setPickerState(null)}
                  style={({ pressed }) => [
                    styles.modalButton,
                    styles.modalButtonSecondary,
                    pressed && styles.sectionActionPressed,
                  ]}>
                  <Text style={styles.modalButtonSecondaryLabel}>Abbrechen</Text>
                </Pressable>
                <Pressable
                  onPress={confirmIosPicker}
                  style={({ pressed }) => [
                    styles.modalButton,
                    styles.modalButtonPrimary,
                    pressed && styles.sectionActionPressed,
                  ]}>
                  <Text style={styles.modalButtonPrimaryLabel}>Übernehmen</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {pickerState && Platform.OS === 'android' ? (
        <DateTimePicker
          display="default"
          mode={pickerState.mode}
          onChange={handlePickerChange}
          value={pickerState.value}
        />
      ) : null}
    </SafeAreaView>
  );
}

export default function StampDetailScreen() {
  const claims = useIdTokenClaims<IdClaims>();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  return <StampDetailContent key={`${claims?.sub ?? 'guest'}:${params.id}`} />;
}

const useStyles = themedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.app.background,
  },
  scrollContent: {
    paddingBottom: SCROLL_BOTTOM_PADDING,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  scrollViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  refreshIndicator: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    padding: 8,
    borderRadius: 20,
    backgroundColor: colors.app.background,
  },
  loadingContent: {
    paddingBottom: 40,
  },
  loadingHero: {
    height: 240,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    backgroundColor: colors.fill('#d5cfbf'),
    overflow: 'hidden',
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  heroWithoutImage: {
    height: 144,
  },
  hero: {
    height: 240,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  heroBackground: {
    ...StyleSheet.absoluteFill,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
  },
  heroImagePressable: {
    ...StyleSheet.absoluteFill,
  },
  heroImagePressablePressed: {
    backgroundColor: 'rgba(245, 243, 238, 0.08)',
  },
  topButtonPressed: {
    opacity: 0.88,
  },
  topRightActions: {
    position: 'absolute',
    top: 16,
    right: 16,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  topRightActionsLargeText: {
    left: 72,
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  shareHeaderButton: {
    flexShrink: 1,
    paddingVertical: 8,
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: colors.fill('#edf2fc'),
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  shareHeaderButtonLabel: {
    flexShrink: 1,
    color: colors.ink('#3a4f84'),
    fontSize: 12,
    fontWeight: '700',
  },
  statusPill: {
    flexShrink: 1,
    paddingVertical: 8,
    minHeight: 40,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  statusPillPressable: {
    flexShrink: 1,
  },
  statusPillVisited: {
    minHeight: Layout.touchTarget,
    paddingHorizontal: 10,
    backgroundColor: colors.fill('#e2eee6'),
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  statusPillOpen: {
    backgroundColor: colors.fill('#f0e9dd'),
  },
  statusPillLabel: {
    flexShrink: 1,
    fontSize: 12,
  },
  statusPillLabelVisited: {
    color: colors.app.primary,
  },
  statusPillLabelOpen: {
    color: colors.ink('#71592f'),
  },
  heroBadge: {
    position: 'absolute',
    left: 20,
    bottom: 16,
    backgroundColor: colors.app.background,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  heroPhotoCounter: {
    left: 'auto',
    right: 20,
  },
  heroBadgeText: {
    color: colors.app.text,
    fontSize: 12,
  },
  heroCaptionWrap: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 8,
  },
  heroCaptionBody: {
    color: colors.ink('#5a675a'),
    fontSize: 13,
    textAlign: 'center',
  },
  heroCaptionParagraph: {
    marginTop: 0,
    marginBottom: 4,
    textAlign: 'center',
  },
  heroCaptionStrong: {
    color: colors.app.textSecondary,
    fontWeight: '700',
  },
  heroCaptionLink: {
    color: colors.ink('#2666b0'),
    textDecorationLine: 'underline',
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 12,
  },
  tabPanel: {
    gap: 12,
  },
  tabPanelHidden: {
    display: 'none',
  },
  skeletonText: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    backgroundColor: colors.fill('#e6e0d4'),
  },
  skeletonTextLabel: {
    color: 'transparent',
  },
  descriptionSkeleton: {
    gap: 8,
  },
  title: {
    color: colors.app.text,
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'serif',
    ...Platform.select({ web: { textWrap: 'balance' } }),
  },
  description: {
    color: colors.ink('#445244'),
    fontSize: 14,
    marginTop: 8,
  },
  groupSummary: {
    color: colors.ink('#445244'),
    fontSize: 13,
  },
  groupMemberList: {
    gap: 7,
  },
  groupMemberRow: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  groupMemberName: {
    flex: 1,
    color: colors.app.text,
    fontSize: 13,
  },
  groupMemberStatus: {
    color: colors.app.textMuted,
    fontSize: 12,
  },
  sectionAction: {
    borderRadius: 999,
    backgroundColor: colors.app.actionSurface,
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: 'center',
  },
  sectionActionPressed: {
    opacity: 0.82,
  },
  sectionActionLabel: {
    color: colors.app.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowItemPressed: {
    opacity: 0.85,
  },
  rowBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowArtwork: {
    width: 28,
    height: 28,
    borderRadius: 8,
  },
  rowBadgeStamp: {
    backgroundColor: colors.fill('#e2eee6'),
  },
  rowBadgeParking: {
    backgroundColor: colors.fill('#e3effc'),
  },
  rowBadgeRoute: {
    backgroundColor: colors.fill('#f7e8db'),
  },
  rowBadgeLabel: {
    fontSize: 12,
  },
  rowBadgeLabelStamp: {
    color: colors.app.primary,
  },
  rowBadgeLabelParking: {
    color: colors.ink('#2666b0'),
    fontWeight: '700',
  },
  rowBody: {
    flex: 1,
  },
  routeSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  routeRefreshButton: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: colors.app.actionSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeRefreshButtonDisabled: {
    opacity: 0.55,
  },
  rowTitle: {
    color: colors.ink('#111111'),
    fontSize: 13,
  },
  rowMeta: {
    color: colors.app.textMuted,
    fontSize: 12,
  },
  simpleItem: {
    gap: 2,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  skeletonBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.fill('#ece6db'),
  },
  skeletonColumn: {
    flex: 1,
    gap: 8,
  },
  visitCard: {
    gap: 8,
  },
  visitPickerButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.app.background,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  visitPickerLabel: {
    color: colors.app.text,
    fontSize: 13,
  },
  visitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  visitRowLargeText: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  visitDate: {
    flex: 1,
  },
  visitDateLargeText: {
    alignSelf: 'stretch',
  },
  visitDeleteButton: {
    minHeight: Layout.touchTarget,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    backgroundColor: colors.fill('#efe6d8'),
  },
  visitDeleteLabel: {
    flexShrink: 1,
    color: colors.buddy.error,
    fontSize: 12,
    fontWeight: '600',
  },
  visitHint: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 18,
  },
  visitActionDisabled: {
    opacity: 0.5,
  },
  simpleItemTitle: {
    color: colors.app.textMuted,
    fontSize: 12,
  },
  emptySectionText: {
    color: colors.app.textMuted,
    fontSize: 12,
  },
  emptyNearbyStampsState: {
    alignItems: 'center',
    gap: 8,
  },
  emptyNearbyStampsIllustration: {
    width: 120,
    height: 120,
  },
  emptyNearbyStampsText: {
    textAlign: 'center',
  },
  bottomDock: {
    paddingHorizontal: 18,
    paddingTop: 12,
    backgroundColor: colors.fill('#f5f3ee'),
    borderTopWidth: 1,
    borderColor: colors.line('#d7dfd3'),
    overflow: 'visible',
  },
  bottomDockStatic: {
    zIndex: 1,
  },
  bottomActions: {
    // In line with the cards above on an iPad.
    width: '100%',
    maxWidth: Platform.OS === 'ios' ? 680 : undefined,
    alignSelf: 'center',
    gap: 8,
    overflow: 'visible',
  },
  secondaryButtonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryButton: {
    minHeight: 48,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.fill('#e9e2d6'),
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonHalf: {
    flex: 1,
  },
  secondaryButtonWithIcon: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 12,
  },
  secondaryButtonPressed: {
    opacity: 0.9,
  },
  secondaryButtonLabel: {
    flexShrink: 1,
    color: colors.app.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
  groupStampButton: {
    minHeight: 45,
    borderRadius: 14,
    backgroundColor: colors.fill('#f0e5d7'),
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  groupStampButtonLabel: {
    flexShrink: 1,
    color: colors.ink('#59483f'),
    fontSize: 13,
    fontWeight: '600',
  },
  primaryStampStage: {
    position: 'relative',
    overflow: 'visible',
  },
  primaryButtonShadow: {
    borderRadius: 14,
    backgroundColor: colors.app.primary,
    shadowColor: '#132217',
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.28,
    shadowRadius: 13,
    elevation: 7,
  },
  primaryButtonShadowPressed: {
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 3,
  },
  primaryButton: {
    minHeight: 48,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.app.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  primaryButtonDisabled: {
    backgroundColor: colors.fill('#7aa287'),
  },
  primaryButtonPressed: {
    opacity: 0.92,
    transform: [{ translateY: 2 }, { scale: 0.99 }],
  },
  primaryButtonLabel: {
    flexShrink: 1,
    color: colors.app.background,
    fontSize: 13,
    textAlign: 'center',
  },
  carouselScreen: {
    flex: 1,
    backgroundColor: '#0f1310',
  },
  webCarouselContent: {
    flex: 1,
    paddingTop: 68,
    paddingBottom: 30,
  },
  webCarouselStage: {
    flex: 1,
    minHeight: WEB_CAROUSEL_MIN_HEIGHT,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  webCarouselImage: {
    flex: 1,
    width: '100%',
    minHeight: WEB_CAROUSEL_MIN_HEIGHT,
  },
  webCarouselFallback: {
    flex: 1,
    minHeight: WEB_CAROUSEL_MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(29, 38, 31, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(180, 214, 255, 0.22)',
    paddingHorizontal: 16,
  },
  webCarouselFallbackTitle: {
    color: OnImage,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  webCarouselFallbackButton: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(180, 214, 255, 0.44)',
    backgroundColor: 'rgba(38, 50, 42, 0.92)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  webCarouselFallbackButtonLabel: {
    color: '#b4d6ff',
    fontSize: 13,
    fontWeight: '600',
  },
  webCarouselNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  webCarouselNavButton: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: 'rgba(29, 38, 31, 0.88)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    gap: 6,
    minWidth: 110,
  },
  webCarouselNavButtonDisabled: {
    opacity: 0.5,
  },
  webCarouselNavButtonLabel: {
    color: OnImage,
    fontSize: 13,
    fontWeight: '600',
  },
  carouselTopBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 20,
    elevation: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  carouselCloseButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(29, 38, 31, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  carouselCounterLabel: {
    color: OnImage,
    fontSize: 13,
    fontWeight: '600',
    backgroundColor: 'rgba(29, 38, 31, 0.88)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  carouselNearbyPill: {
    borderRadius: 999,
    backgroundColor: 'rgba(227, 239, 252, 0.98)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  carouselNearbyPillLabel: {
    color: colors.buddy.routeOrder,
    fontSize: 12,
    fontWeight: '600',
  },
  carouselSlide: {
    flex: 1,
    justifyContent: 'center',
    paddingTop: 68,
    paddingBottom: 30,
  },
  carouselImage: {
    flex: 1,
    width: '100%',
  },
  carouselImagePressable: {
    flex: 1,
    width: '100%',
  },
  carouselImageTransform: {
    flex: 1,
    width: '100%',
  },
  carouselImageScaleLayer: {
    flex: 1,
    width: '100%',
  },
  carouselCaptionWrap: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 6,
  },
  carouselCaptionTitle: {
    color: OnImage,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  carouselCaptionSubtitle: {
    color: '#ccd5cb',
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 4,
  },
  carouselCaptionBody: {
    color: '#e6ede4',
    fontSize: 13,
  },
  carouselCaptionParagraph: {
    marginTop: 2,
    marginBottom: 6,
    textAlign: 'center',
  },
  carouselCaptionStrong: {
    color: OnImage,
    fontWeight: '700',
  },
  carouselCaptionLink: {
    color: '#b4d6ff',
    textDecorationLine: 'underline',
  },
  modalScrim: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    ...dialogSurface(colors, colors.app.discoverySurface),
    borderBottomWidth: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    gap: 12,
  },
  modalTitle: {
    color: colors.app.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  modalButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonPrimary: {
    backgroundColor: colors.app.primary,
  },
  modalButtonSecondary: {
    backgroundColor: colors.fill('#e9e2d6'),
  },
  modalButtonPrimaryLabel: {
    color: colors.app.background,
    fontSize: 13,
    fontWeight: '600',
  },
  modalButtonSecondaryLabel: {
    color: colors.app.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  helperText: {
    color: colors.ink('#496149'),
    fontSize: 15,
    textAlign: 'center',
  },
  errorTitle: {
    color: colors.ink('#3d2a15'),
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  errorBody: {
    color: colors.ink('#655d4a'),
    fontSize: 15,
    textAlign: 'center',
  },
}));

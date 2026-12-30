import { useDuoTabs, useTabEdges } from '@/hooks/use-duo-tabs';
import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { KeyboardViewport } from '@/components/keyboard-viewport';
import { AppColors, Design, OnImage } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { BuddyBackdrop, GrainOverlay } from '@/components/page-shell';
import { filterFeedback, StampCatalogFilters, StampFilterScroll } from '@/components/stamp-catalog-filters';
import { matchesStampType, regularStampCounts, stampThemes, matchesStampTheme, SPECIAL_STAMP_COLOR, type StampTypeFilter } from '@/lib/stamp-catalog';
import { markVisitCelebrated, publishStampingSuccess } from '@/lib/stamping-feedback';
import { useBookletChoice } from '@/lib/booklet-choice';
import { useOfflineVisits } from '@/lib/offline-visits';
import { invalidateVisitQueries } from '@/lib/query-invalidation';
import { shiftCachedVisitCount } from '@/lib/visit-count-cache';
import Feather from '@expo/vector-icons/Feather';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect, useScrollToTop } from 'expo-router/react-navigation';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  FlatList,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type TextInputInstance,
  type TextStyle,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookletScanner } from '@/components/booklet-scanner';
import { RedateVisitsDialog } from '@/components/redate-visits-dialog';
import { ClearableSearchInput } from '@/components/clearable-search-input';
import { CompletionConfetti, useCompletionConfetti } from '@/components/completion-confetti';
import { GroupSelector } from '@/components/group-selector';
import { SkeletonBlock } from '@/components/skeleton';
import { SlowLoadingText } from '@/components/slow-loading-text';
import { StampListItem } from '@/components/stamp-list-item';
import { StampSwipeRow } from '@/components/stamp-swipe-row';
import { StampSelectionCelebration, StampSelectionFill } from '@/components/stamp-selection-feedback';
import { StampingSuccessToast } from '@/components/stamping-success-toast';
import { createStamping, deleteStamping, fetchOwnStampings, fetchOwnVisits, updateStampingDates, type Stampbox } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useReduceMotion } from '@/hooks/use-reduce-motion';
import { STAMP_SELECTION_FILL_MS } from '@/lib/stamp-selection-motion';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useHikingGroup } from '@/lib/hiking-group';
import { formatVisitDay, planRedate, redateVisits, type RedatePlan } from '@/lib/redate-visits';
import { useBadgeAlbum } from '@/lib/badges';
import { badgeGoalStampIds, matchesBadgeGoal } from '@/lib/badge-goal';
import { hasReachedAllBadges, nextBadgeGoal } from '@/lib/next-goal';
import { HERO_DOTS_SPACE, HeroCarousel, type HeroCarouselMemory, type HeroSlide } from '@/components/hero-carousel';
import { NextGoalCard } from '@/components/next-goal-card';
import { useFilteredStampsOverviewQuery, useGuestFilteredStampsOverviewQuery } from '@/lib/queries';
import { isStaticWebsite, openStaticStampArticle } from '@/lib/static-website';
import { getFloatingActionBottomOffset } from '@/lib/tab-bar-layout';

type FilterKey = 'all' | 'visited' | 'open' | 'near' | 'relocated';
type LocationState = 'idle' | 'loading' | 'granted' | 'denied';
type RemovalPlan = { stampId: string; visitIds: string[] }[];

const DEFAULT_STAMP_TYPE: StampTypeFilter = 'regular';
// "Alle Arten" as on the map: a plain "Alle" would also promise to clear the visit filters next to it.
const TYPE_FILTERS: { key: StampTypeFilter; label: string }[] = [
  { key: 'regular', label: 'Regulär' },
  { key: 'all', label: 'Alle Arten' },
  { key: 'special', label: 'Sonderstempel' },
];
// Each of these is a toggle; none selected means 'all'.
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'open', label: 'Unbesucht' },
  { key: 'visited', label: 'Besucht' },
  { key: 'near', label: 'In der Nähe' },
  { key: 'relocated', label: 'Verlegt' },
];

const NEARBY_DISTANCE_KM = 15;
// Horizontal page inset of the list controls; filter rows bleed into it so chips are clipped at the screen edge.
const CONTROLS_INSET = 20;
const LIST_TOP_PADDING = 8;
const LIST_BOTTOM_PADDING = 220;
// 116 px for two description lines, padding and selection border, plus 12 px spacing.
const KNOWN_STAMP_ROW_HEIGHT = 136;
const DEFAULT_INTRO_HEIGHT = 180;
const DEFAULT_CONTROLS_HEIGHT = 124;
const STAMP_LIST_START_INDEX = 2;
const STICKY_CONTROLS = [1];
const STICKY_WHILE_SELECTING = [0];
const GROUP_STAMP_ROW_HEIGHT = 208;
// Above the one point, rounded to physical pixels, that a short list can always scroll.
const MIN_FAST_SCROLL_DISTANCE = 4;
const FAST_SCROLLER_HIDE_DELAY_MS = 850;
const SCANNER_BUTTON_SCROLL_IDLE_MS = 200;
const SEARCH_CARD_DELAY_MS = 500;
// The layout usually arrives by the first time, on a busy device by the second.
const STICKY_SEARCH_LAYOUT_MS = [50, 150];
const STICKY_SEARCH_SYNC_MS = 60;
// Android sends no onScrollEndDrag for a cancelled gesture; never hide the button longer.
const SCANNER_BUTTON_DRAG_SAFETY_MS = 1500;
const FAST_SCROLLER_THUMB_HEIGHT = 44;
const FAST_SCROLLER_PREVIEW_HEIGHT = 48;
const FAST_SCROLLER_TRACK_HEIGHT = 580;
const PROGRESS_FILL_DURATION_MS = 3900;
const VISITED_COUNT_ROLL_OVER_DURATION_MS = 3900;
const PROGRESS_FILL_EASING = Easing.out(Easing.poly(3.5));
const VISITED_COUNT_ROLL_OVER_EASING = Easing.out(Easing.poly(3.5));
const COMPLETION_STAMP_COUNT = 222;
const EMPTY_STAMPS: never[] = [];
const emptySearchIllustration = require('@/assets/images/buddy/telescope.png');
const emptyVisitedIllustration = require('@/assets/images/buddy/emptyNotebook.png');
const balancedTitleWebStyle = Platform.select({ web: { textWrap: 'balance' } as TextStyle });

type StampWithDistance = {
  stamp: Stampbox;
  distanceKm: number | null;
};

type ListEntry =
  | { type: 'intro'; key: 'intro' }
  | { type: 'controls'; key: 'controls' }
  | { type: 'empty'; key: 'empty' }
  | {
      type: 'stamp';
      key: string;
      stampIndex: number;
      stampItem: StampWithDistance;
    };


function haversineDistanceKm(
  from: { latitude: number; longitude: number },
  to: { latitude?: number; longitude?: number }
) {
  if (typeof to.latitude !== 'number' || typeof to.longitude !== 'number') {
    return null;
  }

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

function formatDistance(distanceKm: number | null) {
  if (distanceKm === null) {
    return '';
  }

  return `${distanceKm.toFixed(1).replace('.', ',')} km`;
}

function formatVisitDate(value?: string) {
  if (!value) {
    return 'Unbekanntes Datum';
  }

  return new Date(value).toLocaleString('de-DE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isRelocatedStamp(validTo?: string) {
  if (!validTo) {
    return false;
  }

  const validToTimestamp = Date.parse(validTo);
  if (!Number.isFinite(validToTimestamp)) {
    return false;
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return validToTimestamp < startOfToday;
}

// Keep the latest frame across virtualized row unmounts without rendering the list on each tick.
function createAnimatedCount() {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: number) {
      if (next === value) return;
      value = next;
      listeners.forEach((notify) => notify());
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}

function StampProgress({ count, fill, isAuthenticated, totalCount, visitedCount }: {
  count: ReturnType<typeof createAnimatedCount>;
  fill: Animated.Value;
  isAuthenticated: boolean;
  totalCount: number;
  visitedCount: number;
}) {
  const styles = useStyles();
  const animatedVisitedCount = React.useSyncExternalStore(count.subscribe, count.get, count.get);
  const [progressTrackWidth, setProgressTrackWidth] = useState(0);
  const progressPercent = totalCount > 0 ? Math.round((animatedVisitedCount / totalCount) * 100) : 0;
  const animatedProgressWidth = useMemo(() => fill.interpolate({
    inputRange: [0, 1],
    outputRange: [0, progressTrackWidth],
  }), [fill, progressTrackWidth]);

  return (
    <>
      <Text textBreakStrategy="balanced" style={[styles.progressTitle, balancedTitleWebStyle]}>
        {isAuthenticated ? `${animatedVisitedCount} von ${totalCount} Stempelstellen` : 'Harz entdecken'}
      </Text>
      {isAuthenticated ? <View accessible accessibilityLabel={`${visitedCount} von ${totalCount} besucht`} style={styles.progressRow}>
        <View
          onLayout={(event) => {
            const nextWidth = event.nativeEvent.layout.width;
            setProgressTrackWidth((current) =>
              Math.abs(current - nextWidth) < 0.5 ? current : nextWidth
            );
          }}
          style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { width: animatedProgressWidth }]} />
        </View>
        <Text style={styles.progressPercent}>{progressPercent}%</Text>
      </View> : null}
    </>
  );
}

export default function StampsScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const initiallyReduced = useReducedMotion();
  const reducedMotion = useReduceMotion(initiallyReduced);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const { accessToken, canPerformWrites, currentUserProfile, isAuthenticated, isOffline, logout } = useAuth();
  const visibleFilters = useMemo(() => isAuthenticated ? FILTERS : FILTERS.filter((filter) => filter.key !== 'visited' && filter.key !== 'open'), [isAuthenticated]);
  const goalParams = useLocalSearchParams<{badgeGoal?:string;goalRequest?:string}>();
  const goalAlbum = useBadgeAlbum();
  const refetchGoalAlbum = goalAlbum.refetch;
  const badgeGoal = goalAlbum.data?.entries.find(entry => entry.id === goalParams.badgeGoal);
  const goalStampIds = useMemo(() => badgeGoal ? badgeGoalStampIds(badgeGoal) : null,[badgeGoal]);
  const queryClient = useQueryClient();
  const offlineVisits = useOfflineVisits();
  const bookletChoice = useBookletChoice();
  const canRecordVisit = offlineVisits.isNative ? offlineVisits.canRecord : canPerformWrites || offlineVisits.canRecord;
  const duoTabs = useDuoTabs();
  const safeEdges = useTabEdges();
  const insets = useSafeAreaInsets();
  const [isBookletScannerOpen, setIsBookletScannerOpen] = useState(false);
  const [isListScrolling, setIsListScrolling] = useState(false);
  const scrollIdleTimeout = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (scrollIdleTimeout.current !== null) clearTimeout(scrollIdleTimeout.current);
  }, []);

  // A finger resting mid-drag sends no scroll events; keep the scanner button hidden until
  // the drag ends. Web does not pair the drag events reliably, so it relies on the timer.
  // While dragging, a bounded safety timeout shows the button even if no end event arrives.
  const isListDragging = React.useRef(false);
  const markListScrolling = useCallback(() => {
    if (scrollIdleTimeout.current === null) {
      setIsListScrolling(true);
    } else {
      clearTimeout(scrollIdleTimeout.current);
    }
    scrollIdleTimeout.current = setTimeout(() => {
      scrollIdleTimeout.current = null;
      isListDragging.current = false;
      setIsListScrolling(false);
    }, isListDragging.current ? SCANNER_BUTTON_DRAG_SAFETY_MS : SCANNER_BUTTON_SCROLL_IDLE_MS);
  }, []);
  /** Ends a drag from any source (lift, momentum end, blur, app interruption). */
  const endListDrag = useCallback(() => {
    isListDragging.current = false;
    // Only restart the short idle timer while the button is hidden by scrolling.
    if (scrollIdleTimeout.current !== null) markListScrolling();
  }, [markListScrolling]);
  useFocusEffect(useCallback(() => endListDrag, [endListDrag]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') endListDrag();
    });
    return () => subscription.remove();
  }, [endListDrag]);

  const [fixedHeaderHeight, setFixedHeaderHeight] = useState(0);
  const [selectionMode, setSelectionMode] = useState(false);
  const [stampProgress, setStampProgress] = useState<number | null>(null);
  const [celebrationCount, setCelebrationCount] = useState(0);
  const finishCelebration = useCallback(() => setCelebrationCount(0), []);
  const mounted = React.useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [swipedStampId, setSwipedStampId] = useState<string | null>(null);
  const [isBulkBusy, setIsBulkBusy] = useState(false);
  const bulkBusyRef = React.useRef(false);
  const [bulkMessage, setBulkMessage] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [toastRunId, setToastRunId] = useState(0);
  const [removalPlan, setRemovalPlan] = useState<RemovalPlan>([]);
  const [redatePlan, setRedatePlan] = useState<RedatePlan | null>(null);
  const [isRedating, setIsRedating] = useState(false);
  const currentUserId = React.useRef(currentUserProfile?.id);
  currentUserId.current = currentUserProfile?.id;
  const { groupUserIds, selectedFriendIds, selectedMembers } = useHikingGroup();
  const selectedFriendKey = selectedFriendIds.join(',');
  const isGroupActive = isAuthenticated && selectedFriendIds.length > 0;
  const { fontScale } = useWindowDimensions();
  const stampRowHeight = Math.ceil((isGroupActive ? GROUP_STAMP_ROW_HEIGHT : KNOWN_STAMP_ROW_HEIGHT) * Math.max(1, fontScale));
  const [query, setQuery] = useState('');
  // Results keep the space of the progress card, even once the keyboard is closed.
  const isSearchActive = isSearchFocused || query.trim().length > 0;
  const searchInput = React.useRef<TextInputInstance>(null);
  const endSearchFocus = useCallback(() => {
    searchInput.current?.blur();
    // A field that was replaced by the loading view while focused reports no blur.
    setIsSearchFocused(false);
  }, []);
  // An empty search ends with the next touch or scroll beside it, so the cards return.
  const endEmptySearch = () => {
    if (isSearchFocused && !query.trim()) endSearchFocus();
  };
  useEffect(() => {
    // Android keeps the focus when the keyboard is closed. iPads also report a floating keyboard as closed.
    if (Platform.OS !== 'android') return;
    const subscription = Keyboard.addListener('keyboardDidHide', endSearchFocus);
    return () => subscription.remove();
  }, [endSearchFocus]);
  const [stampType, setStampType] = useState<StampTypeFilter>(DEFAULT_STAMP_TYPE);
  const [keepRegularOnly, setKeepRegularOnly] = useState(false);
  const [stampTheme, setStampTheme] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const resetFilters = useCallback(() => {
    setActiveFilter('all');
    setQuery('');
    setStampType(DEFAULT_STAMP_TYPE);
    setKeepRegularOnly(false);
    setStampTheme('');
    setSwipedStampId(null);
    endSearchFocus();
  }, [endSearchFocus]);
  useEffect(() => {
    if (goalParams.badgeGoal) {
      resetFilters();
      setSelectionMode(false);
      setSelectedIds([]);
    }
  }, [goalParams.badgeGoal, goalParams.goalRequest, resetFilters]);
  // A search or badge goal also finds special stamps, unless "Regulär" is tapped while it is active.
  const widensType = Boolean(query.trim() || goalParams.badgeGoal);
  const shownType = stampType === 'regular' && widensType && !keepRegularOnly ? 'all' : stampType;
  useEffect(() => {
    if (!widensType) setKeepRegularOnly(false);
  }, [widensType]);
  const [locationState, setLocationState] = useState<LocationState>('idle');
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [introHeight, setIntroHeight] = useState(DEFAULT_INTRO_HEIGHT);
  const [controlsHeight, setControlsHeight] = useState(DEFAULT_CONTROLS_HEIGHT);
  const [isFastScrollerVisible, setIsFastScrollerVisible] = useState(false);
  const [isThumbDragging, setIsThumbDragging] = useState(false);
  const [thumbRatioOverride, setThumbRatioOverride] = useState<number | null>(null);
  const [previewIndex, setPreviewIndex] = useState(1);
  const [animatedCount] = useState(createAnimatedCount);
  const [progressAnimationRunId, setProgressAnimationRunId] = useState(0);
  const {
    isVisible: isCompletionConfettiVisible,
    play: playCompletionConfetti,
    progress: completionConfettiProgress,
  } = useCompletionConfetti();
  const backendFilter: 'validToday' | 'all' | 'visited' | 'open' | 'relocated' =
    activeFilter === 'relocated' ? 'relocated' : 'validToday';
  const authenticatedQuery = useFilteredStampsOverviewQuery(backendFilter, {
    enabled: isAuthenticated,
    groupUserIds,
  });
  // "Verlegt" loads former places only; the badge goal always refers to the current ones.
  const currentStampsQuery = useFilteredStampsOverviewQuery('validToday', {
    enabled: isAuthenticated && backendFilter !== 'validToday',
    groupUserIds,
  });
  const guestQuery = useGuestFilteredStampsOverviewQuery(backendFilter, {
    enabled: !isAuthenticated,
  });
  const { data, error, isPending, isPaused, refetch } = isAuthenticated ? authenticatedQuery : guestQuery;
  const listRef = React.useRef<FlatList<ListEntry> | null>(null);
  useScrollToTop(listRef);
  const listScrollY = React.useRef(0);
  const progressCardHeight = React.useRef(0);
  const heroMemory = React.useRef<HeroCarouselMemory>({ index: 0, isAutomatic: true });
  const isHeroVisible = useCallback(() => listScrollY.current < progressCardHeight.current / 2, []);
  const [isCardHiddenBySearch, setIsCardHiddenBySearch] = useState(false);
  const wasCardHiddenBySearch = React.useRef(false);
  useEffect(() => {
    // Hiding a card scrolled out of view waits for the keyboard: iOS would otherwise scroll
    // the list to the briefly shifted search field. On web, pressing a row blurs the search
    // first, so the card returns only after the click has reached that row.
    const wait = isSearchActive ? listScrollY.current > progressCardHeight.current : Platform.OS === 'web';
    if (!wait) {
      setIsCardHiddenBySearch(isSearchActive);
      return;
    }
    const timeout = setTimeout(() => setIsCardHiddenBySearch(isSearchActive), SEARCH_CARD_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [isSearchActive]);
  // Keep the visible rows in place when the search toggles the card above them.
  useLayoutEffect(() => {
    if (wasCardHiddenBySearch.current === isCardHiddenBySearch) return;
    wasCardHiddenBySearch.current = isCardHiddenBySearch;
    if (selectionMode || listScrollY.current <= 0) return;
    const shift = isCardHiddenBySearch ? -progressCardHeight.current : progressCardHeight.current;
    // Opening the keyboard can move the list a little. With the first stamp still in view, the
    // returning card belongs on the screen, not above it.
    const isBelowCard = listScrollY.current >= introHeight + (isCardHiddenBySearch ? 0 : stampRowHeight);
    const offset = isBelowCard ? Math.max(0, listScrollY.current + shift) : 0;
    listScrollY.current = offset;
    listRef.current?.scrollToOffset({ offset, animated: false });
    if (Platform.OS === 'web' || offset === 0) return;
    // The native sticky search bar keeps its position from before the new layout until the next
    // scroll event, and would cover the rows or leave the screen.
    // Not cleared on the next run: the card itself changes introHeight.
    for (const delay of STICKY_SEARCH_LAYOUT_MS) setTimeout(() => {
      // Upwards, as a list at its end could not move further down.
      if (!isListDragging.current && listScrollY.current > 0) {
        listRef.current?.scrollToOffset({ offset: Math.max(0, listScrollY.current - 1), animated: false });
      }
    }, delay);
  }, [introHeight, isCardHiddenBySearch, selectionMode, stampRowHeight]);
  // A shorter list, e.g. after a filter, can take the search bar out of its sticky position with a single
  // scroll event. React Native ignores that one for touches: chips light up, but slight finger movement
  // cancels the tap. Any further scroll event corrects it, so add one if the list has come to rest.
  const wasSearchBarStuck = React.useRef(false);
  const stickySyncTimeout = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncStickySearchBar = useCallback((offsetY: number) => {
    if (Platform.OS === 'web') return;
    const isStuck = offsetY > LIST_TOP_PADDING + introHeight;
    const hasLeftTop = wasSearchBarStuck.current && !isStuck;
    wasSearchBarStuck.current = isStuck;
    if (stickySyncTimeout.current !== null) clearTimeout(stickySyncTimeout.current);
    stickySyncTimeout.current = null;
    if (!hasLeftTop) return;
    const sync = () => {
      if (isListDragging.current) {
        stickySyncTimeout.current = setTimeout(sync, STICKY_SEARCH_SYNC_MS);
        return;
      }
      stickySyncTimeout.current = null;
      if (offsetY >= 1) {
        listRef.current?.scrollToOffset({ offset: offsetY - 1, animated: false });
      } else {
        listRef.current?.scrollToOffset({ offset: 1, animated: false });
        // Back to the very top, where pulling down refreshes the list.
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
      }
    };
    stickySyncTimeout.current = setTimeout(sync, STICKY_SEARCH_SYNC_MS);
  }, [introHeight]);
  useEffect(() => () => {
    if (stickySyncTimeout.current !== null) clearTimeout(stickySyncTimeout.current);
  }, []);
  const hideFastScrollerTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const stamps = data?.stamps ?? EMPTY_STAMPS;
  const lastVisited = data?.lastVisited ?? null;
  const blockingError = !data ? error : null;

  const cancelSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds([]);
    setSwipedStampId(null);
    setRemovalPlan([]);
    setRedatePlan(null);
  }, []);

  const chooseStampType = useCallback((type: StampTypeFilter) => {
    setSwipedStampId(null);
    if (type === shownType) return;
    setStampType(type);
    setKeepRegularOnly(type === 'regular' && widensType);
    setStampTheme('');
    // stampType stays 'regular' when a search is narrowed, so the filter effect below would miss it.
    cancelSelection();
  }, [cancelSelection, shownType, widensType]);

  useEffect(() => {
    if (!isAuthenticated) cancelSelection();
  }, [isAuthenticated, cancelSelection]);

  // Preserve selection across searches; reset when the filter or group changes.
  useEffect(() => {
    cancelSelection();
  }, [activeFilter, selectedFriendKey, cancelSelection, stampType, stampTheme]);

  const beginSelection = useCallback((stampId?: string) => {
    if (!isAuthenticated || bulkBusyRef.current) return;
    setCelebrationCount(0);
    setIsFastScrollerVisible(false);
    setIsThumbDragging(false);
    setThumbRatioOverride(null);
    setBulkMessage('');
    setToastVisible(false);
    setSwipedStampId(null);
    setSelectionMode(true);
    setSelectedIds((ids) => stampId ? (ids.includes(stampId) ? ids : [...ids, stampId]) : []);
    if (stampId && !selectedIds.includes(stampId)) {
      void triggerHaptic('selectionChange').catch(() => {
        // Selection remains usable when native feedback is unavailable.
      });
    }
  }, [isAuthenticated, selectedIds]);

  const startSelection = useCallback(() => {
    if (bulkBusyRef.current) return;
    if (!isAuthenticated) { router.push('/login' as never); return; }
    beginSelection();
  }, [beginSelection, isAuthenticated, router]);

  const renderSelectionButton = useCallback((loading = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={selectionMode ? 'Auswahlmodus schließen' : 'Stempelstellen auswählen'}
      accessibilityHint={!isAuthenticated ? 'Zum Auswählen zuerst anmelden' : undefined}
      accessibilityState={{ expanded: selectionMode }}
      disabled={loading || isBulkBusy}
      hitSlop={4}
      onPress={selectionMode ? cancelSelection : startSelection}
      style={styles.headerSelectionButton}
      testID="stamp-start-selection">
      <Text style={styles.headerSelectionLabel}>{selectionMode ? 'Abbrechen' : 'Auswählen'}</Text>
    </Pressable>
  ), [cancelSelection, isAuthenticated, isBulkBusy, selectionMode, startSelection, styles]);

  const selectedStamps = stamps.filter((stamp) => selectedIds.includes(stamp.ID));
  const stampableCount = selectedStamps.length;
  const pendingStampIds = useMemo(() => new Set(offlineVisits.entries.filter((entry) => !entry.otherBooklet).map((entry) => entry.stamp.ID)), [offlineVisits.entries]);
  const hasPendingSelection = selectedIds.some((id) => pendingStampIds.has(id));
  const canStamp = Boolean(accessToken && canRecordVisit && (offlineVisits.canRecord || currentUserProfile?.id));
  const canRemove = Boolean(accessToken && currentUserProfile?.id && canPerformWrites);
  const removableCount = selectedStamps.filter((stamp) => stamp.hasVisited).length;
  const removalVisitCount = removalPlan.reduce((count, place) => count + place.visitIds.length, 0);
  const removalTarget = selectionMode
    ? `an ${removalPlan.length} ${removalPlan.length === 1 ? 'ausgewählter Stempelstelle' : 'ausgewählten Stempelstellen'}`
    : 'an dieser Stempelstelle';

  const showBulkToast = useCallback((message: string) => {
    setBulkMessage(message);
    setToastRunId((runId) => runId + 1);
    setToastVisible(true);
  }, []);

  const applyStampAction = useCallback(async (targetIds: string[], plan?: RemovalPlan) => {
    const remove = Boolean(plan);
    if (!accessToken || targetIds.length === 0 || bulkBusyRef.current) return;
    if (remove ? (!canRemove || targetIds.some((id) => pendingStampIds.has(id))) : !canStamp) return;
    if (!remove && bookletChoice.hasChoice) {
      setSwipedStampId(null);
      const chosen = stamps.filter((stamp) => targetIds.includes(stamp.ID));
      const choice = await bookletChoice.chooseBooklets(chosen);
      if (choice === 'others') cancelSelection();
      if (choice !== 'primary' || bulkBusyRef.current) return;
    }
    bulkBusyRef.current = true;
    setIsBulkBusy(true);
    setSwipedStampId(null);
    const showSelectionProgress = selectionMode && !remove;
    if (showSelectionProgress) setStampProgress(0.08);
    setToastVisible(false);
    const failedIds: string[] = [];
    const confirmedIds: string[] = [];
    const confirmedChanges: [stampId: string, delta: number][] = [];
    let completed = 0;
    let removedVisits = 0;
    try {
      for (const stampId of targetIds) {
        try {
          if (remove) {
            for (const visitId of plan?.find((place) => place.stampId === stampId)?.visitIds ?? []) {
              await deleteStamping(accessToken, visitId);
              offlineVisits.clearConfirmation?.(visitId);
              removedVisits++;
              confirmedChanges.push([stampId, -1]);
            }
          } else {
            const stamp = stamps.find((item) => item.ID === stampId);
            if (offlineVisits.canRecord) {
              if (!stamp) throw new Error('Die Stempelstelle ist nicht lokal verfügbar.');
              const visitId = await offlineVisits.record(stamp);
              // Before the sync can confirm it, so no second message follows the celebration.
              if (showSelectionProgress) markVisitCelebrated(visitId);
            } else {
              const visit = await createStamping(accessToken, stampId);
              confirmedChanges.push([stampId, 1]);
              if (visit.ID) {
                confirmedIds.push(visit.ID);
                if (showSelectionProgress) markVisitCelebrated(visit.ID);
              }
            }
          }
          completed++;
          if (showSelectionProgress && mounted.current) setStampProgress(0.08 + 0.82 * completed / targetIds.length);
        } catch (nextError) {
          failedIds.push(stampId);
          if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
            await logout();
            return;
          }
        }
      }
      if (showSelectionProgress && completed > 0 && failedIds.length === 0) {
        setStampProgress(1);
        await new Promise<void>((resolve) => setTimeout(resolve, reducedMotion ? 120 : STAMP_SELECTION_FILL_MS));
      }
      if (confirmedIds.length && currentUserProfile?.id) {
        publishStampingSuccess({ owner: currentUserProfile.id, visitIds: confirmedIds });
      }
      // Local visits already overlay the cache. Sync refreshes it after acknowledgement.
      if (confirmedChanges.length > 0) {
        // Show the saved state at once and reload in the background; a failed reload is no failed action.
        confirmedChanges.forEach(([stampId, delta]) => shiftCachedVisitCount(queryClient, currentUserProfile?.id, stampId, delta));
        invalidateVisitQueries(queryClient).catch(() => undefined);
      }
      if (!mounted.current) return;
      if (!remove && completed > 0 && failedIds.length === 0) {
        if (selectionMode) {
          setCelebrationCount(completed);
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        }
        void triggerHaptic('success');
      }
      if (selectionMode) {
        setSelectedIds(failedIds);
        setSelectionMode(failedIds.length > 0);
      }
      setRemovalPlan([]);
      if (failedIds.length > 0) {
        void triggerHaptic('error');
        showBulkToast(`${completed} erledigt. ${failedIds.length} fehlgeschlagen. Bitte erneut versuchen.`);
      } else if (remove) {
        showBulkToast(`${removedVisits} ${removedVisits === 1 ? 'Besuch' : 'Besuche'} entfernt.`);
      } else if (offlineVisits.canRecord && isOffline) {
        showBulkToast(`${completed} ${completed === 1 ? 'Besuch' : 'Besuche'} auf diesem Gerät gespeichert.`);
      }
    } finally {
      bulkBusyRef.current = false;
      if (mounted.current) {
        setIsBulkBusy(false);
        setStampProgress(null);
      }
    }
  }, [accessToken, bookletChoice, cancelSelection, canRemove, canStamp, pendingStampIds, isOffline, offlineVisits, stamps, currentUserProfile?.id, logout, queryClient, reducedMotion, selectionMode, showBulkToast]);

  const prepareRemoval = useCallback(async (targetIds: string[]) => {
    if (!accessToken || !currentUserProfile?.id || !canRemove || targetIds.some((id) => pendingStampIds.has(id)) || bulkBusyRef.current) return;
    bulkBusyRef.current = true;
    setIsBulkBusy(true);
    setSwipedStampId(null);
    setToastVisible(false);
    const plan: RemovalPlan = [];
    try {
      const visits = await fetchOwnStampings(accessToken, targetIds, currentUserProfile.id);
      for (const [stampId, visitIds] of visits) {
        if (visitIds.length) plan.push({ stampId, visitIds });
      }
    } catch (nextError) {
      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
      } else {
        showBulkToast('Besuche konnten nicht geladen werden. Bitte erneut versuchen.');
      }
      return;
    } finally {
      bulkBusyRef.current = false;
      setIsBulkBusy(false);
    }
    const visitCount = plan.reduce((count, place) => count + place.visitIds.length, 0);
    if (!mounted.current) return;
    if (visitCount > 0) {
      setRemovalPlan(plan);
    } else {
      showBulkToast('Keine Besuche zum Entfernen vorhanden.');
      await invalidateVisitQueries(queryClient);
    }
  }, [accessToken, canRemove, pendingStampIds, currentUserProfile?.id, logout, showBulkToast, queryClient]);

  const prepareRedate = useCallback(async () => {
    if (!accessToken || !currentUserProfile?.id || !canRemove || hasPendingSelection || isRedating || bulkBusyRef.current) return;
    bulkBusyRef.current = true;
    setIsBulkBusy(true);
    setToastVisible(false);
    try {
      const plan = planRedate(await fetchOwnVisits(accessToken, selectedIds, currentUserProfile.id));
      if (!mounted.current || currentUserId.current !== currentUserProfile.id) return;
      if (plan.visits.length) setRedatePlan(plan);
      else showBulkToast(plan.repeatedCount
        ? 'Stellen mit mehreren Besuchen lassen sich nicht gemeinsam umdatieren.'
        : 'Keine Besuche zum Umdatieren vorhanden.');
    } catch (nextError) {
      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') await logout();
      else showBulkToast('Besuche konnten nicht geladen werden. Bitte erneut versuchen.');
    } finally {
      bulkBusyRef.current = false;
      setIsBulkBusy(false);
    }
  }, [accessToken, canRemove, currentUserProfile?.id, hasPendingSelection, isRedating, logout, selectedIds, showBulkToast]);

  // Reports success at once. The batch is atomic, so a failure leaves every visit unchanged
  // and brings the selection back for another try.
  const saveRedate = useCallback(async (day: Date) => {
    const owner = currentUserProfile?.id;
    if (!accessToken || !redatePlan || isRedating) return;
    const changes = redateVisits(redatePlan.visits, day);
    const targetIds = selectedIds;
    setIsRedating(true);
    cancelSelection();
    void triggerHaptic('success');
    showBulkToast(`${changes.length} ${changes.length === 1 ? 'Besuch' : 'Besuche'} auf den ${formatVisitDay(day)} umdatiert.`);
    try {
      await updateStampingDates(accessToken, changes);
    } catch (nextError) {
      if (!mounted.current || currentUserId.current !== owner) return;
      void triggerHaptic('error');
      showBulkToast('Das Datum konnte nicht gespeichert werden. Bitte erneut versuchen.');
      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return;
      }
      setSelectedIds((ids) => ids.length ? ids : targetIds);
      setSelectionMode(true);
    } finally {
      setIsRedating(false);
    }
    // Also after a failure: a lost response may hide a saved change.
    await invalidateVisitQueries(queryClient);
  }, [accessToken, cancelSelection, currentUserProfile?.id, isRedating, logout, queryClient, redatePlan, selectedIds, showBulkToast]);

  useEffect(() => {
    let isMounted = true;

    async function loadLocation() {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!isMounted) {
          return;
        }

        if (!permission.granted) {
          setLocationState(permission.status === 'denied' ? 'denied' : 'idle');
          return;
        }

        setLocationState('loading');
        const currentPosition = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });

        if (!isMounted) {
          return;
        }

        setUserLocation({
          latitude: currentPosition.coords.latitude,
          longitude: currentPosition.coords.longitude,
        });
        setLocationState('granted');
      } catch {
        if (!isMounted) {
          return;
        }

        setLocationState('denied');
      }
    }

    void loadLocation();

    return () => {
      isMounted = false;
    };
  }, []);

  const stampDistances = useMemo(
    () =>
      stamps.map((stamp) => ({
        stamp,
        distanceKm: userLocation ? haversineDistanceKm(userLocation, stamp) : null,
      })),
    [stamps, userLocation]
  );

  const currentStamps = currentStampsQuery.data?.stamps;
  const nextGoal = useMemo(() => nextBadgeGoal(goalAlbum.data, currentStamps ?? EMPTY_STAMPS), [currentStamps, goalAlbum.data]);

  const { visited: visitedCount, total: totalCount } = useMemo(() => regularStampCounts(stamps), [stamps]);
  const hasCompletedAllStamps =
    visitedCount >= COMPLETION_STAMP_COUNT && totalCount >= COMPLETION_STAMP_COUNT;
  const progressRatio = totalCount > 0 ? visitedCount / totalCount : 0;
  const progressFillAnimation = React.useRef(new Animated.Value(0)).current;
  const visitedCountAnimation = React.useRef(new Animated.Value(0)).current;

  const normalizedQuery = useMemo(() => query.trim().toLowerCase(), [query]);
  const matchingStamps = useMemo(
    () =>
      stampDistances.filter(({ stamp, distanceKm }) => {
        if (!matchesStampTheme(stamp, stampTheme)) return false;
        if (goalParams.badgeGoal) {
          if (!matchesBadgeGoal(stamp, badgeGoal, goalStampIds)) return false;
        }
        const matchesQuery =
          normalizedQuery.length === 0 ||
          stamp.name.toLowerCase().includes(normalizedQuery) ||
          (stamp.number || '').toLowerCase().includes(normalizedQuery);

        if (!matchesQuery) {
          return false;
        }

        if (activeFilter === 'visited') {
          return !!stamp.hasVisited;
        }

        if (activeFilter === 'open') {
          return !stamp.hasVisited;
        }

        if (activeFilter === 'near') {
          return distanceKm !== null && distanceKm <= NEARBY_DISTANCE_KM;
        }

        if (activeFilter === 'relocated') {
          return isRelocatedStamp(stamp.validTo);
        }

        return true;
      }),
    [activeFilter, normalizedQuery, stampDistances,goalParams.badgeGoal,badgeGoal,goalStampIds,stampTheme]
  );
  const filteredStamps = useMemo(
    () => matchingStamps.filter(({ stamp }) => matchesStampType(stamp, shownType)),
    [matchingStamps, shownType]
  );
  const onlySpecialsMatch = shownType === 'regular' && filteredStamps.length === 0 && matchingStamps.length > 0;
  const narrowed = Boolean(normalizedQuery || stampType !== DEFAULT_STAMP_TYPE || stampTheme || goalParams.badgeGoal || onlySpecialsMatch);
  const canReset = Boolean(query || stampType !== DEFAULT_STAMP_TYPE || keepRegularOnly || stampTheme || activeFilter !== 'all');
  const isVisitedEmptyState = !narrowed && activeFilter === 'visited' && filteredStamps.length === 0;
  const isNearEmptyState = !narrowed && activeFilter === 'near' && filteredStamps.length === 0;
  const emptyStateTitle = isVisitedEmptyState
    ? 'Noch keine Stempelstellen besucht'
    : isNearEmptyState
      ? 'Keine Stempelstellen in der Nähe'
      : onlySpecialsMatch
        ? 'Nur Sonderstempel gefunden'
        : 'Keine passenden Stempelstellen';
  const emptyStateCopy = isVisitedEmptyState
    ? 'Sobald du deine erste Stempelstelle besuchst, erscheint sie hier.'
    : isNearEmptyState
      ? locationState === 'granted'
        ? `Im Umkreis von ${NEARBY_DISTANCE_KM} km wurden keine Stempelstellen gefunden.`
        : `Aktiviere deinen Standort, dann suchen wir im Umkreis von ${NEARBY_DISTANCE_KM} km.`
      : onlySpecialsMatch
        ? 'Unter den regulären Stempelstellen passt keine zu deiner Auswahl.'
        : 'Probier eine andere Suche oder wähle einen anderen Filter.';
  const emptyStateIllustration = isVisitedEmptyState ? emptyVisitedIllustration : emptySearchIllustration;

  const listItems = useMemo<ListEntry[]>(() => {
    const items: ListEntry[] = [{ type: 'intro', key: 'intro' }, { type: 'controls', key: 'controls' }];

    if (filteredStamps.length === 0) {
      items.push({ type: 'empty', key: 'empty' });
      return items;
    }

    filteredStamps.forEach((stampItem, stampIndex) => {
      items.push({
        type: 'stamp',
        key: `stamp-${stampItem.stamp.ID}`,
        stampIndex,
        stampItem,
      });
    });

    return items;
  }, [filteredStamps]);
  const headerHeight = LIST_TOP_PADDING + introHeight + controlsHeight;
  const stampStartOffset = LIST_TOP_PADDING + introHeight;
  const estimatedContentHeight =
    headerHeight + filteredStamps.length * stampRowHeight + LIST_BOTTOM_PADDING;
  const maxScrollY = Math.max(0, Math.max(contentHeight, estimatedContentHeight) - viewportHeight);
  const hasScrollableList = filteredStamps.length > 0 && maxScrollY > MIN_FAST_SCROLL_DISTANCE;
  const trackHeight = FAST_SCROLLER_TRACK_HEIGHT;
  const fastScrollerTopInset = LIST_TOP_PADDING + controlsHeight;
  const previewRatio =
    filteredStamps.length > 1 ? (previewIndex - 1) / (filteredStamps.length - 1) : 0;
  const thumbHeight = FAST_SCROLLER_THUMB_HEIGHT;
  const thumbTravel = Math.max(0, trackHeight - thumbHeight);
  const effectiveThumbRatio =
    thumbRatioOverride !== null ? Math.max(0, Math.min(1, thumbRatioOverride)) : previewRatio;
  const thumbTop = effectiveThumbRatio * thumbTravel;
  const previewTop = Math.max(
    0,
    Math.min(
      Math.max(0, trackHeight - FAST_SCROLLER_PREVIEW_HEIGHT),
      thumbTop + thumbHeight / 2 - FAST_SCROLLER_PREVIEW_HEIGHT / 2
    )
  );
  const scrollerOpacity = !selectionMode && (isFastScrollerVisible || isThumbDragging) ? 1 : 0;

  const clearFastScrollerHideTimeout = React.useCallback(() => {
    if (!hideFastScrollerTimeoutRef.current) {
      return;
    }

    clearTimeout(hideFastScrollerTimeoutRef.current);
    hideFastScrollerTimeoutRef.current = null;
  }, []);

  const showFastScroller = React.useCallback(() => {
    if (!hasScrollableList || selectionMode) {
      return;
    }

    clearFastScrollerHideTimeout();
    setIsFastScrollerVisible(true);
  }, [clearFastScrollerHideTimeout, hasScrollableList, selectionMode]);

  const scheduleFastScrollerHide = React.useCallback(() => {
    clearFastScrollerHideTimeout();
    hideFastScrollerTimeoutRef.current = setTimeout(() => {
      setIsFastScrollerVisible(false);
    }, FAST_SCROLLER_HIDE_DELAY_MS);
  }, [clearFastScrollerHideTimeout]);

  const updatePreviewFromRatio = React.useCallback((ratio: number) => {
    if (filteredStamps.length === 0) {
      return;
    }

    const clampedRatio = Math.max(0, Math.min(1, ratio));
    const zeroBasedIndex = Math.min(
      filteredStamps.length - 1,
      Math.floor(clampedRatio * filteredStamps.length)
    );
    const nextIndex = zeroBasedIndex + 1;
    setPreviewIndex(nextIndex);
  }, [filteredStamps.length]);

  const updatePreviewFromOffset = React.useCallback((offsetY: number) => {
    if (filteredStamps.length === 0) {
      return;
    }

    const adjustedOffset = Math.max(0, offsetY - stampStartOffset);
    const zeroBasedIndex = Math.floor(adjustedOffset / stampRowHeight);
    const clamped = Math.max(0, Math.min(filteredStamps.length - 1, zeroBasedIndex));
    const nextIndex = clamped + 1;
    setPreviewIndex((current) => (current === nextIndex ? current : nextIndex));
  }, [filteredStamps.length, stampRowHeight, stampStartOffset]);

  const updateScrollFromTouch = React.useCallback(
    (touchY: number) => {
      if (!hasScrollableList || trackHeight <= 0) {
        return;
      }

      const clampedTouchY = Math.max(0, Math.min(trackHeight, touchY));
      const ratio = clampedTouchY / trackHeight;
      const targetStampIndex = Math.max(
        0,
        Math.min(filteredStamps.length - 1, Math.floor(ratio * filteredStamps.length))
      );
      const targetListIndex = targetStampIndex + STAMP_LIST_START_INDEX;
      listRef.current?.scrollToIndex({
        animated: false,
        index: targetListIndex,
        viewOffset: controlsHeight,
      });
      setThumbRatioOverride(ratio);

      updatePreviewFromRatio(ratio);
    },
    [
      controlsHeight,
      filteredStamps.length,
      hasScrollableList,
      trackHeight,
      updatePreviewFromRatio,
    ]
  );

  const fastScrollerDragStart = React.useRef({ touchY: 0, dy: 0 });

  const fastScrollerPanResponder = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) =>
          hasScrollableList &&
          (Platform.OS === 'android'
            ? Math.abs(gestureState.dy) > 6 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx)
            : Math.abs(gestureState.dy) > 1),
        onPanResponderGrant: (event, gestureState) => {
          if (!hasScrollableList) {
            return;
          }

          fastScrollerDragStart.current = {
            touchY: event.nativeEvent.locationY,
            dy: gestureState.dy,
          };
          showFastScroller();
          setIsThumbDragging(true);
          updateScrollFromTouch(fastScrollerDragStart.current.touchY);
        },
        onPanResponderMove: (_, gestureState) => {
          // Native locationY can change its origin outside the touch area.
          const start = fastScrollerDragStart.current;
          updateScrollFromTouch(start.touchY + gestureState.dy - start.dy);
        },
        onPanResponderRelease: () => {
          setIsThumbDragging(false);
          setThumbRatioOverride(null);
          scheduleFastScrollerHide();
        },
        onPanResponderTerminate: () => {
          setIsThumbDragging(false);
          setThumbRatioOverride(null);
          scheduleFastScrollerHide();
        },
        // Wait for a vertical drag on Android so a back swipe cannot jump the list on touch-down.
        onStartShouldSetPanResponder: () => hasScrollableList && Platform.OS !== 'android',
      }),
    [hasScrollableList, scheduleFastScrollerHide, showFastScroller, updateScrollFromTouch]
  );

  useEffect(() => {
    return () => {
      clearFastScrollerHideTimeout();
    };
  }, [clearFastScrollerHideTimeout]);

  useEffect(() => {
    if (filteredStamps.length === 0) {
      setPreviewIndex(1);
      return;
    }

    setPreviewIndex((current) => Math.max(1, Math.min(filteredStamps.length, current)));
  }, [filteredStamps.length]);

  useEffect(() => {
    if (hasScrollableList) {
      return;
    }

    clearFastScrollerHideTimeout();
    setIsFastScrollerVisible(false);
    setIsThumbDragging(false);
    setThumbRatioOverride(null);
  }, [clearFastScrollerHideTimeout, hasScrollableList]);

  const lastProgressRun = React.useRef<number | null>(null);
  const previousVisitedCount = React.useRef(0);
  useEffect(() => {
    // The progress card is hidden during selection. Animate once it is visible again.
    if (selectionMode) return;
    let isActive = true;
    const replay = lastProgressRun.current !== progressAnimationRunId;
    lastProgressRun.current = progressAnimationRunId;
    const fromCount = replay ? 0 : Math.min(previousVisitedCount.current, totalCount);
    previousVisitedCount.current = visitedCount;
    if (reducedMotion) {
      progressFillAnimation.setValue(progressRatio);
      visitedCountAnimation.setValue(visitedCount);
      animatedCount.set(visitedCount);
      return;
    }

    const listenerId = visitedCountAnimation.addListener(({ value }) => {
      if (!isActive) {
        return;
      }

      const nextCount = Math.max(0, Math.min(visitedCount, Math.floor(value)));
      animatedCount.set(nextCount);
    });

    progressFillAnimation.stopAnimation();
    visitedCountAnimation.stopAnimation();
    progressFillAnimation.setValue(totalCount > 0 ? fromCount / totalCount : 0);
    visitedCountAnimation.setValue(fromCount);
    animatedCount.set(fromCount);

    if (totalCount === 0) {
      return () => {
        isActive = false;
        visitedCountAnimation.removeListener(listenerId);
      };
    }

    Animated.parallel([
      Animated.timing(progressFillAnimation, {
        toValue: progressRatio,
        duration: replay ? PROGRESS_FILL_DURATION_MS : 650,
        easing: PROGRESS_FILL_EASING,
        useNativeDriver: false,
      }),
      Animated.timing(visitedCountAnimation, {
        toValue: visitedCount,
        duration: replay ? VISITED_COUNT_ROLL_OVER_DURATION_MS : 650,
        easing: VISITED_COUNT_ROLL_OVER_EASING,
        useNativeDriver: false,
      }),
    ]).start(({ finished }) => {
      if (finished && isActive) {
        animatedCount.set(visitedCount);
      }
    });

    return () => {
      isActive = false;
      progressFillAnimation.stopAnimation();
      visitedCountAnimation.stopAnimation();
      visitedCountAnimation.removeListener(listenerId);
    };
  }, [
    selectionMode,
    animatedCount,
    progressFillAnimation,
    progressRatio,
    progressAnimationRunId,
    reducedMotion,
    totalCount,
    visitedCount,
    visitedCountAnimation,
  ]);

  // The screen only needs the transition to completion, even with the card offscreen.
  const countComplete = React.useSyncExternalStore(
    animatedCount.subscribe,
    () => hasCompletedAllStamps && animatedCount.get() === visitedCount,
    () => false
  );
  // Confirmation can arrive mid-animation. Only confetti depends on the outbox.
  useEffect(() => {
    if (!reducedMotion && countComplete &&
        celebrationCount > 0 && offlineVisits.entries.length === 0) {
      playCompletionConfetti();
    }
  }, [countComplete, celebrationCount, offlineVisits.entries.length,
    playCompletionConfetti, reducedMotion]);

  const handleStampPress = useCallback(
    (stampId: string) => {
      if (bulkBusyRef.current) return;
      if (selectionMode) {
        if (selectedIds.length === 1 && selectedIds.includes(stampId)) {
          cancelSelection();
        } else {
          setSelectedIds((ids) => ids.includes(stampId) ? ids.filter((id) => id !== stampId) : [...ids, stampId]);
        }
        void triggerHaptic('selectionChange').catch(() => {
          // Selection remains usable when native feedback is unavailable.
        });
        return;
      }
      if (isStaticWebsite) { void openStaticStampArticle(stampId); return; }
      router.push(`/stamps/${stampId}` as never);
    },
    [router, selectionMode, selectedIds, cancelSelection]
  );

  const renderSelectionToolbar = useCallback(() => (
        <View style={styles.selectionToolbar} testID="stamp-selection-toolbar">
          <View style={styles.selectionTitleRow}>
            <Text style={styles.selectionCount}>{selectedIds.length} ausgewählt</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Auswahl beenden" disabled={isBulkBusy} onPress={cancelSelection} style={styles.selectionButton}>
              <Text style={styles.selectionButtonText}>Abbrechen</Text>
            </Pressable>
          </View>
          <Text style={styles.totalLabel}>{isBulkBusy ? 'Wird gespeichert…' : !canPerformWrites ? (offlineVisits.canRecord ? 'Besuche werden auf diesem Gerät gespeichert. Datum ändern und Entfernen sind nur online möglich.' : 'Stempeln, Datum ändern und Entfernen sind nur online möglich.') : 'Weitere Einträge antippen'}</Text>
          <View style={styles.selectionActions}>
            <Pressable accessibilityRole="button" disabled={isBulkBusy || !canStamp || stampableCount === 0} onPress={() => { void applyStampAction(selectedIds); }} style={[styles.selectionButton, styles.stampPrimary, (isBulkBusy || !canStamp || stampableCount === 0) && styles.selectionDisabled]}>
              {stampProgress !== null ? <StampSelectionFill progress={stampProgress} /> : null}
              <Text style={[styles.selectionButtonText, styles.stampPrimaryText]}>Stempeln ({stampableCount})</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={isBulkBusy || isRedating || !canRemove || hasPendingSelection || removableCount === 0} onPress={() => { void prepareRedate(); }} style={[styles.selectionButton, (isBulkBusy || isRedating || !canRemove || hasPendingSelection || removableCount === 0) && styles.selectionDisabled]}>
              <Text style={styles.selectionButtonText}>Datum ändern ({removableCount})</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={isBulkBusy || !canRemove || hasPendingSelection || removableCount === 0} onPress={() => { void prepareRemoval(selectedIds); }} style={[styles.selectionButton, (isBulkBusy || !canRemove || hasPendingSelection || removableCount === 0) && styles.selectionDisabled]}>
              <Text style={styles.selectionButtonText}>Entfernen ({removableCount})</Text>
            </Pressable>
          </View>

        </View>
  ), [selectedIds, cancelSelection, isBulkBusy, canPerformWrites, canStamp, canRemove, hasPendingSelection, offlineVisits.canRecord, stampableCount, removableCount, applyStampAction, prepareRemoval, prepareRedate, isRedating, stampProgress, styles]);

  // The title row and the selection toolbar sit above the list so that
  // "Auswählen" and the bulk actions stay reachable while scrolling.
  const renderFixedHeader = () => (
    <View
      style={styles.fixedHeader}
      testID="stamps-fixed-header"
      onLayout={({ nativeEvent }) => setFixedHeaderHeight(nativeEvent.layout.height)}>
      {selectionMode ? renderSelectionToolbar() : (
        <View style={styles.titleRow} testID="stamps-title-row">
          <View style={styles.headerTitleGroup}>
            <Text style={styles.title}>Stempelstellen</Text>
            {isAuthenticated ? <GroupSelector testID="stamps-header-group-selector" /> : null}
          </View>
          {renderSelectionButton()}
        </View>
      )}
    </View>
  );

  const renderIntro = useCallback(() => {
    const isAlbumComplete = hasReachedAllBadges(goalAlbum.data);
    const hasGoalCard = isAuthenticated && !goalParams.badgeGoal && (nextGoal || isAlbumComplete || goalAlbum.isLoading);
    const slides: HeroSlide[] = [{
      key: 'progress',
      label: 'Dein Fortschritt',
      tone: 'dark',
      content: (
        <Pressable
          testID="stamp-progress-hero"
          accessibilityRole="button"
          onPress={() => router.push((isAuthenticated ? '/profile/timeline/self' : '/login') as never)}
          style={({ pressed }) => [styles.progressSlide, pressed && !reducedMotion && styles.progressCardPressed]}>
          {({ pressed }) => <LinearGradient
            colors={colors.app.progressGradient}
            style={[styles.progressCard, hasGoalCard && styles.progressCardWithDots, pressed && styles.progressCardPressedEdge]}>
            <Text style={styles.progressEyebrow}>{isAuthenticated ? 'Dein Fortschritt' : 'Dein digitaler Stempelpass'}</Text>
            <StampProgress
              count={animatedCount}
              fill={progressFillAnimation}
              isAuthenticated={isAuthenticated}
              totalCount={totalCount}
              visitedCount={visitedCount}
            />
            <Text style={styles.progressHint}>
              {!isAuthenticated ? 'Anmelden und Stempel sammeln →' : lastVisited
                ? `Letzter Besuch: Stempel ${lastVisited.stampNumber || '--'} • ${lastVisited.stampName} • ${formatVisitDate(lastVisited.visitedAt)}`
                : 'Noch keine besuchten Stempelstellen'}
            </Text>
          </LinearGradient>}
        </Pressable>
      ),
    }];
    if (hasGoalCard) slides.push({
      key: 'goal',
      label: 'Nächstes Sammelziel',
      tone: 'light',
      content: (
        <NextGoalCard
          next={nextGoal}
          isComplete={isAlbumComplete}
          onShowMap={(badgeGoal) => router.push({ pathname: '/(tabs)/map', params: { badgeGoal, goalRequest: String(Date.now()) } })}
          onOpenAlbum={() => router.push('/profile/badges')}
        />
      ),
    });
    return (
    <View style={styles.introContent}>
      <View testID="stamp-hero-slot">
      {selectionMode || isCardHiddenBySearch ? null : <View
        testID="stamp-hero"
        onLayout={({ nativeEvent }) => { progressCardHeight.current = nativeEvent.layout.height; }}>
        <HeroCarousel bleed={CONTROLS_INSET} isVisible={isHeroVisible} memory={heroMemory} reducedMotion={reducedMotion} slides={slides} />
      </View>}
      {!selectionMode && celebrationCount > 0 ? <StampSelectionCelebration count={celebrationCount} onFinish={finishCelebration} /> : null}
      </View>
    </View>
    );
  }, [
    colors,
    styles,
    selectionMode, isCardHiddenBySearch, celebrationCount, finishCelebration,
    goalAlbum.data,
    goalAlbum.isLoading,
    goalParams.badgeGoal,
    isAuthenticated,
    isHeroVisible,
    nextGoal,
    lastVisited,
    animatedCount,
    progressFillAnimation,
    reducedMotion,
    router,
    totalCount,
    visitedCount,
  ]);

  const renderControls = useCallback(() => (
    <View style={styles.controlsContent}>
      {goalParams.badgeGoal ? <Pressable accessibilityRole="button" accessibilityLabel="Zielfilter entfernen" onPress={() => router.setParams({badgeGoal:''})} style={{padding:12,backgroundColor:colors.fill('#e8eee5'),borderRadius:14}}>
        <Text style={{color:colors.ink('#2e6b4b'),fontSize:15}}>{badgeGoal ? `Ziel: ${badgeGoal.name}` : goalAlbum.error ? 'Ziel konnte nicht geladen werden' : 'Ziel wird geladen …'} · Filter entfernen ×</Text>
      </Pressable> : null}
      <View
        // Touches in the search itself do not end it.
        onTouchCancel={(event) => event.stopPropagation()}
        onTouchEnd={(event) => event.stopPropagation()}
        style={[styles.searchShell, isSearchFocused && styles.searchShellFocused]}>
        <View style={styles.searchIconWrap}>
          <Feather color={colors.ink('#6d7d6e')} name="search" size={14} />
        </View>
        <ClearableSearchInput
          ref={searchInput}
          accessibilityLabel="Stempelstellen nach Nummer oder Ort suchen"
          onFocus={() => setIsSearchFocused(true)}
          onBlur={() => setIsSearchFocused(false)}
          returnKeyType="search"
          onChangeText={(text) => {
            setQuery(text);
            setSwipedStampId(null);
          }}
          placeholder="Suche nach Nummer oder Ort"
          placeholderTextColor={colors.app.textMuted}
          style={styles.searchInput}
          value={query}
        />

      </View>

      <StampFilterScroll bleed={CONTROLS_INSET}>
        {TYPE_FILTERS.map(({ key, label }) => {
          const isActive = shownType === key;
          const isSpecial = key === 'special';
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              aria-pressed={isActive}
              onPress={() => chooseStampType(key)}
              style={({ pressed }) => [
                styles.filterPill,
                isSpecial && styles.specialFilterPill,
                isActive && (isSpecial ? styles.specialFilterPillActive : styles.filterPillActive),
                filterFeedback(pressed, reducedMotion),
              ]}>
              <Text style={[styles.filterPillLabel, isSpecial && styles.specialFilterLabel, isActive && styles.filterPillLabelActive]}>{label}</Text>
            </Pressable>
          );
        })}
        <View style={styles.filterDivider} />
        {visibleFilters.map((filter) => {
          const isActive = activeFilter === filter.key;
          return (
            <Pressable
              key={filter.key}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              aria-pressed={isActive}
              onPress={() => setActiveFilter(isActive ? 'all' : filter.key)}
              style={({ pressed }) => [
                styles.filterPill,
                isActive && styles.filterPillActive,
                filterFeedback(pressed, reducedMotion),
              ]}>
              <Text style={[styles.filterPillLabel, isActive && styles.filterPillLabelActive]}>
                {filter.label}
              </Text>
            </Pressable>
          );
        })}
      </StampFilterScroll>
      {stampType === 'special' ? <StampCatalogFilters themeOnly includeBadgeRelevant bleed={CONTROLS_INSET} type={stampType} theme={stampTheme}
        themes={[...new Set(stamps.filter(stamp => matchesStampType(stamp, 'special')).flatMap(stampThemes))].sort()} onTypeChange={setStampType}
        onThemeChange={setStampTheme} /> : null}

      {activeFilter === 'near' && locationState !== 'granted' ? (
        <Text style={styles.filterHint}>
          Standortfreigabe fehlt. Aktiviere sie im Onboarding oder in den Systemeinstellungen.
        </Text>
      ) : null}
    </View>
  ), [activeFilter, reducedMotion, isSearchFocused, locationState, query, visibleFilters, goalParams.badgeGoal, badgeGoal, goalAlbum.error, router, stamps, stampType, shownType, chooseStampType, stampTheme, colors, styles]);

  const renderListItem = useCallback(
    ({ item }: { item: ListEntry }) => {
      if (item.type === 'intro') {
        return (
          <View
            onLayout={(event) => {
              const nextHeight = event.nativeEvent.layout.height;
              setIntroHeight((current) =>
                Math.abs(current - nextHeight) < 0.5 ? current : nextHeight
              );
            }}
            style={!selectionMode && styles.introWrap}>
            {renderIntro()}
          </View>
        );
      }

      if (item.type === 'controls') {
        return (
          <View
            onLayout={(event) => {
              const nextHeight = event.nativeEvent.layout.height;
              setControlsHeight((current) =>
                Math.abs(current - nextHeight) < 0.5 ? current : nextHeight
              );
            }}
            style={[styles.controlsWrap, selectionMode && styles.controlsWrapSelecting]}>
            {/* Sticky over scrolling rows, so it keeps an opaque grain surface. */}
            <GrainOverlay />
            {renderControls()}
          </View>
        );
      }

      if (item.type === 'empty') {
        return (
          <View style={styles.emptyStateWrap}>
            <View style={styles.emptyState}>
              <Text textBreakStrategy="balanced" style={[styles.emptyTitle, balancedTitleWebStyle]}>{emptyStateTitle}</Text>
              <Text style={styles.emptyCopy}>{emptyStateCopy}</Text>
              <Image
                accessibilityLabel="" accessible={false}
                contentFit="contain"
                source={emptyStateIllustration}
                style={styles.emptyIllustration}
              />
              {canReset || onlySpecialsMatch ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={onlySpecialsMatch ? () => chooseStampType('all') : resetFilters}
                  style={({ pressed }) => [
                    styles.resetButton,
                    filterFeedback(pressed, reducedMotion),
                  ]}>
                  <Text style={styles.resetLabel}>{onlySpecialsMatch ? 'Alle Arten anzeigen' : 'Suche und Filter zurücksetzen'}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      }

      const stamp = item.stampItem.stamp;
      const hasPendingVisit = pendingStampIds.has(stamp.ID);
      const swipeEnabled = !selectionMode && !isStaticWebsite;
      const swipeOpen = swipeEnabled && swipedStampId === stamp.ID;
      const onStamp = swipeEnabled && !isBulkBusy && canStamp
        ? () => { void applyStampAction([stamp.ID]); }
        : undefined;
      const onRemove = swipeEnabled && !isBulkBusy && canRemove && stamp.hasVisited && !hasPendingVisit
        ? () => { void prepareRemoval([stamp.ID]); }
        : undefined;
      return (
        <View style={[styles.stampRow, { height: stampRowHeight }]}>
          <StampSwipeRow
            testID={`stamp-swipe-${stamp.ID}`}
            enabled={swipeEnabled}
            open={swipeOpen}
            dimmed={swipedStampId !== null && swipedStampId !== stamp.ID}
            onOpenChange={(open) => setSwipedStampId((id) => open ? stamp.ID : id === stamp.ID ? null : id)}
            onStamp={onStamp}
            onRemove={onRemove}>
            <StampListItem
              currentUser={{
                name: currentUserProfile?.name,
                picture: currentUserProfile?.picture,
              }}
              groupActive={isGroupActive}
              groupMembers={selectedMembers}
              groupSize={groupUserIds.length}
              index={item.stampIndex}
              item={stamp}
              metaLabel={formatDistance(item.stampItem.distanceKm)}
              metaCaption="Luftlinie"
              selectionMode={selectionMode}
              selected={selectedIds.includes(stamp.ID)}
              disabled={isBulkBusy}
              onLongPress={isAuthenticated ? () => beginSelection(stamp.ID) : undefined}
              onStamp={onStamp}
              onRemoveStamp={onRemove}
              onPress={() => {
                if (swipedStampId !== null) setSwipedStampId(null);
                else handleStampPress(stamp.ID);
              }}
            />
          </StampSwipeRow>
        </View>
      );
    },
    [
      styles,
      canReset,
      chooseStampType,
      onlySpecialsMatch,
      resetFilters,
      reducedMotion,
      emptyStateCopy,
      emptyStateIllustration,
      emptyStateTitle,
      handleStampPress,
      beginSelection,
      isAuthenticated,
      isBulkBusy,
      canRemove,
      canStamp,
      pendingStampIds,
      prepareRemoval,
      applyStampAction,
      swipedStampId,
      selectedIds,
      selectionMode,
      currentUserProfile?.name,
      currentUserProfile?.picture,
      groupUserIds.length,
      isGroupActive,
      renderControls,
      renderIntro,
      selectedMembers,
      stampRowHeight,
    ]
  );

  const getItemLayout = useCallback(
    (_: unknown, index: number) => {
      if (index === 0) {
        return { index, length: introHeight, offset: 0 };
      }

      if (index === 1) {
        return { index, length: controlsHeight, offset: introHeight };
      }

      return {
        index,
        length: stampRowHeight,
        offset: headerHeight + (index - STAMP_LIST_START_INDEX) * stampRowHeight,
      };
    },
    [controlsHeight, headerHeight, introHeight, stampRowHeight]
  );

  const handlePullToRefresh = useCallback(() => {
    void (async () => {
      setIsPullRefreshing(true);
      try {
        await Promise.all([refetch(), isAuthenticated ? refetchGoalAlbum() : null]);
      } finally {
        setProgressAnimationRunId((current) => current + 1);
        setIsPullRefreshing(false);
      }
    })();
  }, [isAuthenticated, refetch, refetchGoalAlbum]);
  const keyExtractor = useCallback((item: ListEntry) => item.key, []);

  if (isPaused && !data) {
    return (
      <SafeAreaView edges={safeEdges} style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Stempelstellen offline nicht verfügbar</Text>
          <Text accessibilityRole="alert" style={styles.errorBody}>
            Diese Liste ist noch nicht auf deinem Gerät gespeichert. Sobald du wieder online bist, lädt sie automatisch.
          </Text>
          {backendFilter === 'relocated' ? (
            <Pressable accessibilityRole="button" onPress={resetFilters} style={[styles.filterPill, styles.filterPillActive]}>
              <Text style={styles.filterPillLabelActive}>Alle Stempelstellen anzeigen</Text>
            </Pressable>
          ) : null}
        </View>
      </SafeAreaView>
    );
  }

  if (isPending && !data) {
    return (
      <SafeAreaView edges={safeEdges} style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.loadingContent}>
          <View style={styles.loadingIntro}>
            <View style={styles.loadingTitleRow} testID="stamps-title-row">
              <View style={styles.headerTitleGroup}>
                <Text style={styles.title}>Stempelstellen</Text>
                {isAuthenticated ? <GroupSelector testID="stamps-header-group-selector" /> : null}
              </View>
              {renderSelectionButton(true)}
            </View>
            <LinearGradient colors={colors.app.progressGradient} style={styles.loadingProgressCard}>
              <SkeletonBlock height={14} radius={7} width="34%" />
              <SkeletonBlock height={24} radius={12} tone="strong" width="64%" />
              <SkeletonBlock height={8} radius={999} tone="muted" width="100%" />
              <SkeletonBlock height={12} radius={6} width="76%" />
            </LinearGradient>
          </View>

          <View style={styles.loadingControls}>
            <View style={styles.searchShell}>
              <View style={styles.searchIconWrap}>
                <Feather color={colors.ink('#6d7d6e')} name="search" size={14} />
              </View>
              <ClearableSearchInput
                editable={false}
                placeholder="Suche nach Nummer oder Ort"
                placeholderTextColor={colors.app.textMuted}
                style={styles.searchInput}
                value=""
              />
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.filterRow}
              horizontal
              style={styles.filterScroll}
              showsHorizontalScrollIndicator={false}>
              {TYPE_FILTERS.map(({ key, label }) => (
                <View key={key} style={[styles.filterPill, key === 'special' && styles.specialFilterPill, shownType === key && (key === 'special' ? styles.specialFilterPillActive : styles.filterPillActive)]}>
                  <Text style={[styles.filterPillLabel, key === 'special' && styles.specialFilterLabel, shownType === key && styles.filterPillLabelActive]}>{label}</Text>
                </View>
              ))}
              <View style={styles.filterDivider} />
              {visibleFilters.map((filter) => (
                <View
                  key={filter.key}
                  style={[
                    styles.filterPill,
                    activeFilter === filter.key && styles.filterPillActive,
                  ]}>
                  <Text
                    style={[
                      styles.filterPillLabel,
                      activeFilter === filter.key && styles.filterPillLabelActive,
                    ]}>
                    {filter.label}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>

          <View style={styles.loadingCards}>
            <View style={styles.loadingStampCard}>
              <SkeletonBlock height={64} radius={14} width={64} />
              <View style={styles.loadingStampBody}>
                <SkeletonBlock height={18} radius={9} tone="strong" width="68%" />
                <SkeletonBlock height={12} radius={6} width="88%" />
                <SkeletonBlock height={12} radius={6} width="62%" />
              </View>
            </View>
            <View style={styles.loadingStampCard}>
              <SkeletonBlock height={64} radius={14} width={64} />
              <View style={styles.loadingStampBody}>
                <SkeletonBlock height={18} radius={9} tone="strong" width="54%" />
                <SkeletonBlock height={12} radius={6} width="74%" />
                <SkeletonBlock height={12} radius={6} width="66%" />
              </View>
            </View>
            <View style={styles.loadingStampCard}>
              <SkeletonBlock height={64} radius={14} width={64} />
              <View style={styles.loadingStampBody}>
                <SkeletonBlock height={18} radius={9} tone="strong" width="61%" />
                <SkeletonBlock height={12} radius={6} width="78%" />
                <SkeletonBlock height={12} radius={6} width="58%" />
              </View>
            </View>
          </View>

          <SlowLoadingText slow="Deine Verbindung ist gerade schwach. Die Stempelstellen werden weiter geladen …" style={styles.helperText}>
            Stempelstellen werden geladen …
          </SlowLoadingText>
        </View>
      </SafeAreaView>
    );
  }

  if (blockingError) {
    return (
      <SafeAreaView edges={safeEdges} style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Stempelstellen konnten nicht geladen werden</Text>
          <Text accessibilityRole="alert" selectable style={styles.errorBody}>Prüfe deine Verbindung und versuche es noch einmal.</Text>
          <Pressable accessibilityRole="button" onPress={() => void refetch()} style={[styles.filterPill, styles.filterPillActive]}>
            <Text style={styles.filterPillLabelActive}>Erneut versuchen</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={safeEdges}
      onTouchEnd={endEmptySearch}
      style={styles.safeArea}
      // Browsers cancel the touch when they scroll. On phones a cancelled touch only starts a scroll or
      // swipe, where returning cards would move the rows below the finger; onScrollEndDrag follows.
      {...(Platform.OS === 'web' ? { onTouchCancel: endEmptySearch, onWheel: endEmptySearch } : null)}>
      <BuddyBackdrop />
      <StampingSuccessToast key={toastRunId} message={bulkMessage} visible={toastVisible} onHide={() => setToastVisible(false)} topOffset={insets.top + (selectionMode ? fixedHeaderHeight + 10 : 10)} />
      <Modal visible={removalPlan.length > 0} transparent animationType="fade" onRequestClose={() => setRemovalPlan([])}>
        <View style={styles.confirmOverlay}>
          <DialogBackdrop />
          <View accessibilityViewIsModal style={styles.confirmCard}>
            <Text style={styles.selectionCount}>Stempel entfernen?</Text>
            <Text style={styles.errorBody}>{removalVisitCount} {removalVisitCount === 1 ? 'Besuch' : 'Besuche'} {removalTarget} {removalVisitCount === 1 ? 'wird' : 'werden'} entfernt.</Text>
            <View style={styles.selectionActions}>
              <Pressable accessibilityRole="button" onPress={() => setRemovalPlan([])} style={styles.selectionButton}>
                <Text style={styles.selectionButtonText}>Behalten</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={isBulkBusy || !canRemove || removalPlan.some((place) => pendingStampIds.has(place.stampId))} onPress={() => {
                void triggerHaptic('deleteConfirmed');
                setRemovalPlan([]);
                void applyStampAction(removalPlan.map((place) => place.stampId), removalPlan);
              }} style={styles.selectionButton}>
                <Text style={[styles.selectionButtonText, { color: colors.ink('#9a3c30') }]}>Jetzt entfernen</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      {redatePlan ? <RedateVisitsDialog plan={redatePlan} disabled={!canRemove} onCancel={() => setRedatePlan(null)} onSave={(day) => { void saveRedate(day); }} /> : null}
      {renderFixedHeader()}
      <View style={styles.listContainer}>
        <KeyboardViewport>
          <FlatList automaticallyAdjustKeyboardInsets
          testID="stamp-list"
          // Keeps the row renderer stable, so scroll state does not re-render every mounted row.
          strictMode
          keyboardShouldPersistTaps="handled"
          ref={listRef}
          data={listItems}
          keyExtractor={keyExtractor}
          onContentSizeChange={(_, height) => {
            setContentHeight(height);
          }}
          onLayout={(event) => {
            setViewportHeight(event.nativeEvent.layout.height);
          }}
          onMomentumScrollBegin={() => {
            showFastScroller();
            clearFastScrollerHideTimeout();
          }}
          onMomentumScrollEnd={() => {
            endListDrag();
            if (!isThumbDragging) {
              scheduleFastScrollerHide();
            }
          }}
          onScroll={({ nativeEvent }) => {
            listScrollY.current = nativeEvent.contentOffset.y;
            syncStickySearchBar(nativeEvent.contentOffset.y);
            markListScrolling();
            if (!isThumbDragging) {
              updatePreviewFromOffset(nativeEvent.contentOffset.y);
            }
          }}
          onScrollBeginDrag={() => {
            if (Platform.OS !== 'web') isListDragging.current = true;
            markListScrolling();
            setSwipedStampId(null);
            showFastScroller();
          }}
          onScrollEndDrag={() => {
            endListDrag();
            endEmptySearch();
            if (!isThumbDragging) {
              scheduleFastScrollerHide();
            }
          }}
          renderItem={renderListItem}
          getItemLayout={getItemLayout}
          onScrollToIndexFailed={(info) => {
            const fallbackOffset =
              stampStartOffset + Math.max(0, info.index - STAMP_LIST_START_INDEX) * stampRowHeight;
            listRef.current?.scrollToOffset({
              animated: false,
              offset: Math.min(maxScrollY, fallbackOffset),
            });
            setTimeout(() => {
              listRef.current?.scrollToIndex({
                animated: false,
                index: info.index,
                viewOffset: controlsHeight,
              });
            }, 64);
          }}
          // Always one point taller than the screen, so syncStickySearchBar can scroll on large displays too.
          contentContainerStyle={[styles.listContent, Platform.OS !== 'web' && { minHeight: viewportHeight + 1 }]}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          refreshControl={
            <RefreshControl
              onRefresh={handlePullToRefresh}
              refreshing={isPullRefreshing}
              tintColor={colors.app.primary}
            />
          }
          scrollEventThrottle={16}
          // On Android, ScrollView disables subview clipping only while sticky headers are set.
          // Toggling them for the selection mode switched clipping at runtime and crashed the app
          // when leaving the selection. Keep clipping off in both modes.
          removeClippedSubviews={false}
          // ScrollView only follows the scroll position while a sticky header exists. Without one during the
          // selection, the search bar came back at the position from before it. The empty intro takes over.
          stickyHeaderIndices={selectionMode ? STICKY_WHILE_SELECTING : STICKY_CONTROLS}
          updateCellsBatchingPeriod={50}
          windowSize={9}
          scrollIndicatorInsets={{ bottom: 160 }}
          showsVerticalScrollIndicator={false}
          style={styles.list}
        />
        </KeyboardViewport>
        {hasScrollableList && !selectionMode ? (
          <View testID="stamp-fast-scroller" pointerEvents="box-none" style={[styles.fastScrollerOverlay, { top: fastScrollerTopInset }]}>
            <View pointerEvents="box-none" style={styles.fastScrollerRail}>
              <View
                pointerEvents="none"
                style={[styles.fastScrollerTrack, { opacity: scrollerOpacity }]}>
                <View style={[styles.fastScrollerThumb, { height: thumbHeight, top: thumbTop }]} />
              </View>
              {scrollerOpacity > 0 ? (
                <View pointerEvents="none" style={[styles.fastScrollerPreview, { top: previewTop }]}>
                  <Text style={styles.fastScrollerPreviewText}>{previewIndex}</Text>
                </View>
              ) : null}
              <View {...fastScrollerPanResponder.panHandlers} style={styles.fastScrollerTouchArea} />
            </View>
          </View>
        ) : null}
        {isAuthenticated && !selectionMode && !isListScrolling && !isThumbDragging && !isBookletScannerOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stempelheft per Kamera erfassen"
            testID="stamps-booklet-scan-button"
            onPress={() => setIsBookletScannerOpen(true)}
            style={({ pressed }) => [
              styles.bookletScanButton,
              { bottom: getFloatingActionBottomOffset(insets.bottom, duoTabs) - (duoTabs ? 0 : insets.bottom) },
              pressed && { opacity: 0.8 },
            ]}>
            <MaterialIcons name="auto-awesome" size={25} color={colors.ink('#2e6b4b')} />
          </Pressable>
        ) : null}
        <CompletionConfetti visible={isCompletionConfettiVisible} progress={completionConfettiProgress} />
      </View>
      {isAuthenticated && isBookletScannerOpen ? (
        <BookletScanner onClose={() => setIsBookletScannerOpen(false)} />
      ) : null}
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  confirmOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  confirmCard: { width: '100%', maxWidth: 420, padding: 24, borderRadius: 22, ...dialogSurface(colors, colors.fill('#f5f3ee')), gap: 20 },
  headerTitleGroup: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  headerSelectionButton: { minHeight: 40, minWidth: 86, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: colors.line('#d9e2d9'), borderRadius: 999 },
  headerSelectionLabel: { color: colors.app.textMuted, fontSize: 12, fontWeight: '600' },
  selectionToolbar: { padding: 12, gap: 6, justifyContent: 'center', borderRadius: 22, backgroundColor: colors.fill('#e2eee6'), zIndex: 20 },
  selectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  fixedHeader: { width: '100%', maxWidth: Design.contentWidth, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 4 },
  stampPrimary: { backgroundColor: colors.fill('#2e6b4b'), minHeight: 48, overflow: 'hidden', justifyContent: 'center', flexGrow: 1, alignItems: 'center' },
  stampPrimaryText: { color: colors.ink('#ffffff') },
  selectionCount: { color: colors.ink('#1e2a1e'), fontSize: 18, fontWeight: '700' },
  selectionActions: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  selectionButton: { justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.fill('#ffffff') },
  selectionButtonText: { color: colors.ink('#2e6b4b'), fontWeight: '600', fontSize: 14 },
  selectionDisabled: { opacity: 0.4 },
  safeArea: {
    flex: 1,
    backgroundColor: colors.app.background,
  },
  listContainer: {
    flex: 1,
    width: '100%',
    maxWidth: Design.contentWidth,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  list: {
    flex: 1,
  },
  bookletScanButton: {
    position: 'absolute',
    right: 20,
    zIndex: 12,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill('#e0ecdc'),
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 3,
  },
  listContent: {
    paddingTop: LIST_TOP_PADDING,
    paddingBottom: LIST_BOTTOM_PADDING,
  },
  loadingContent: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 40,
    gap: 14,
  },
  loadingIntro: {
    gap: 12,
  },
  loadingTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  loadingProgressCard: {
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 10,
  },
  loadingControls: {
    gap: 10,
  },
  loadingCards: {
    gap: 12,
  },
  loadingStampCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    backgroundColor: colors.fill('#ffffff'),
    paddingHorizontal: 12,
    paddingVertical: 12,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  loadingStampBody: {
    flex: 1,
    gap: 8,
  },
  introWrap: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  introContent: {
    gap: 12,
  },
  controlsWrap: {
    paddingHorizontal: CONTROLS_INSET,
    paddingTop: 8,
    paddingBottom: 12,
    backgroundColor: colors.buddy.gradient[0],
  },
  // Replaces the bottom padding of the intro, which has no height during the selection.
  controlsWrapSelecting: {
    paddingTop: 20,
  },
  controlsContent: {
    gap: 12,
  },
  stampRow: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: colors.app.text,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
  },
  totalLabel: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  progressSlide: {
    flexGrow: 1,
  },
  progressCard: {
    flexGrow: 1,
    justifyContent: 'center',
    borderRadius: Design.radius.card,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.12)',
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    ...Platform.select({
      web: { boxShadow: '0 1px 2px rgba(20,30,20,0.12), 0 5px 12px rgba(20,30,20,0.10), 0 13px 24px rgba(20,30,20,0.07)' },
      default: { shadowColor: '#141e14', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.18, shadowRadius: 14, elevation: 6 },
    }),
  },
  progressCardWithDots: { paddingBottom: HERO_DOTS_SPACE },
  progressCardPressed: {
    transform: [{ scale: 0.98 }],
  },
  progressCardPressedEdge: {
    borderTopColor: 'rgba(255, 255, 255, 0.60)',
  },
  progressEyebrow: {
    color: OnImage,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  progressTitle: {
    color: OnImage,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  progressTrack: {
    flexGrow: 1,
    minWidth: 32,
    height: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    overflow: 'hidden',
  },
  progressFill: {
    height: 8,
    borderRadius: 999,
    backgroundColor: OnImage,
  },
  progressPercent: {
    color: OnImage,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  progressHint: {
    color: OnImage,
    fontSize: 12,
    lineHeight: 16,
  },
  searchShell: {
    minHeight: Design.touch,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.app.surface,
    borderRadius: 16,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3,
  },
  searchShellFocused: {
    borderColor: colors.app.primary,
    outlineColor: colors.app.primary,
    outlineWidth: 2,
    outlineStyle: 'solid',
  },
  clearSearch: {
    minWidth: Design.touch,
    minHeight: Design.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchIconWrap: {
    width: 16,
    height: 16,
    borderRadius: 6,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInput: {
    outlineWidth: 0,
    flex: 1,
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 22,
    paddingVertical: 0,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  filterScroll: {
    minHeight: 52,
  },
  filterPill: {
    minHeight: Design.touch,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.app.surface,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillActive: {
    backgroundColor: colors.app.primary,
  },
  filterDivider: { width: 1, height: 24, backgroundColor: colors.fill('rgba(46, 107, 75, 0.25)') },
  specialFilterPill: {
    backgroundColor: colors.fill('#f0e9f8'),
  },
  specialFilterPillActive: {
    backgroundColor: colors.fill(SPECIAL_STAMP_COLOR),
  },
  specialFilterLabel: {
    color: colors.ink(SPECIAL_STAMP_COLOR),
    fontWeight: '600',
  },
  filterPillLabel: {
    color: colors.app.text,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 16,
  },
  filterPillLabelActive: {
    color: colors.app.background,
  },
  filterHint: {
    color: colors.app.warning,
    fontSize: 12,
    lineHeight: 16,
    paddingHorizontal: 4,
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
    lineHeight: 22,
    textAlign: 'center',
  },
  errorTitle: {
    color: colors.ink('#3d2a15'),
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    textAlign: 'center',
  },
  errorBody: {
    color: colors.ink('#655d4a'),
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  emptyState: {
    backgroundColor: colors.fill('#fffaf0'),
    borderRadius: 22,
    padding: 20,
    gap: 8,
  },
  emptyStateWrap: {
    paddingHorizontal: 20,
  },
  resetButton: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: Design.touch,
    paddingHorizontal: 16,
    backgroundColor: colors.app.primary,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line('rgba(20, 30, 20, 0.12)'),
    ...Platform.select({
      web: { boxShadow: '0 1px 2px rgba(20,30,20,0.14), 0 4px 10px rgba(20,30,20,0.10)' },
      default: { elevation: 3, shadowColor: '#141e14', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.14, shadowRadius: 6 },
    }),
  },
  resetLabel: { textAlign: 'center', color: colors.app.onPrimary, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  emptyTitle: {
    color: colors.ink('#2e3a2e'),
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyCopy: {
    color: colors.app.textMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyIllustration: {
    width: 80,
    height: 80,
    alignSelf: 'center',
  },
  fastScrollerOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 176,
    width: 74,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  fastScrollerRail: {
    width: 74,
    height: FAST_SCROLLER_TRACK_HEIGHT,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  fastScrollerTrack: {
    width: 4,
    height: FAST_SCROLLER_TRACK_HEIGHT,
    marginRight: 12,
    borderRadius: 999,
    backgroundColor: colors.fill('rgba(46, 107, 75, 0.18)'),
  },
  fastScrollerThumb: {
    position: 'absolute',
    left: -4,
    width: 12,
    borderRadius: 999,
    backgroundColor: colors.app.primary,
  },
  fastScrollerTouchArea: {
    position: 'absolute',
    top: 0,
    // Keep the outermost 4 px free for edge gestures.
    right: 4,
    bottom: 0,
    // Keep the touch area in the gutter so swipes can start at the card's right edge.
    width: 16,
  },
  fastScrollerPreview: {
    position: 'absolute',
    right: 30,
    minWidth: 58,
    height: FAST_SCROLLER_PREVIEW_HEIGHT,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(30, 42, 30, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fastScrollerPreviewText: {
    color: OnImage,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '700',
  },
}));

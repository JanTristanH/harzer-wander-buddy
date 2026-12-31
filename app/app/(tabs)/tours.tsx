import { useDuoTabs, useTabEdges } from '@/hooks/use-duo-tabs';
import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { useSteadyConnectivity } from '@/lib/connectivity';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { KeyboardViewport } from '@/components/keyboard-viewport';
import Feather from '@expo/vector-icons/Feather';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { webKeyDown } from '@/lib/web-key-down';
import { useScrollToTop } from 'expo-router/react-navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { RouteSourceNote } from '@/components/route-source-note';
import { SafeAreaView, useSafeAreaInsets } from '@/components/safe-area';

import { getTourCreator, normalizeUserId } from '@/lib/tour-creator';
import { formatTourElevation } from '@/lib/tour-elevation';
import { TourCreatorName } from '@/components/tour-creator-name';
import { TourFilterChips } from '@/components/tour-filter-chips';
import { TourThumbnail } from '@/components/tour-planner-ui';
import { hasTourFilters, matchesTourFilters, NO_TOUR_FILTERS, type TourFilters } from '@/lib/tour-filters';
import { useTourSuggestions } from '@/lib/tour-suggestions';
import { formatTourDistance, formatTourDuration, routeName } from '@/lib/tour-automation';
import { EmptyState } from '@/components/empty-state';
import { FriendAvatar } from '@/components/friends-list';
import { SwipePagerPages, usePagerChipStyles, useSwipePager } from '@/components/swipe-pager';
import { BuddyBackdrop, GrainOverlay, PageButton } from '@/components/page-shell';
import { AppColors, Layout, Radii } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { ClearableSearchInput } from '@/components/clearable-search-input';
import { GroupSelector } from '@/components/group-selector';
import { SkeletonBlock } from '@/components/skeleton';
import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { NEW_TOUR_DEFAULT_NAME, type HikingRouteResult, type Tour } from '@/lib/api';
import { resetFailedImages } from '@/lib/image-retry';
import { markNewTourDraft } from '@/lib/new-tour-drafts';
import { isStaticWebsite } from '@/lib/static-website';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useRequireSignInAction } from '@/lib/auth-actions';
import { useHikingGroup } from '@/lib/hiking-group';
import {
  isNetworkUnavailableError,
  OFFLINE_REFRESH_MESSAGE,
  requireOnlineForWrite,
} from '@/lib/offline-write';
import { getFloatingActionBottomOffset } from '@/lib/tab-bar-layout';
import { headerNeedsSurface, pagerHeaderShift } from '@/lib/pager-header';
import { showMessage } from '@/lib/confirm-action';
import { useCreateTourMutation, useToursOverviewQuery, usePointsOfInterestQuery } from '@/lib/queries';

type FilterKey = 'mine' | 'buddy' | 'all';
type SortKey = 'newest' | 'oldest' | 'nameAsc' | 'nameDesc';
type ToursPageItem =
  | { type: 'empty'; key: 'empty' }
  | { type: 'tour'; key: string; tour: Tour }
  | { type: 'buddy-intro'; key: string }
  | { type: 'suggestion'; key: string; route: HikingRouteResult; index: number; name: string };

const LIST_PADDING_TOP = 20;
const CONTROLS_INSET = 20;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'mine', label: 'Meine Touren' },
  { key: 'buddy', label: 'Buddy-Empfehlungen' },
  { key: 'all', label: 'Entdecken' },
];

function TourFilterPill({
  active,
  filterKey,
  index,
  label,
  onKeyDown,
  onLayout,
  onPress,
  pillRef,
  position,
}: {
  active: boolean;
  filterKey: FilterKey;
  index: number;
  label: string;
  onKeyDown: (event: KeyboardEvent) => void;
  onLayout: (event: LayoutChangeEvent) => void;
  onPress: () => void;
  pillRef: (element: ViewInstance | null) => void;
  position: SharedValue<number>;
}) {
  const colors = useTheme();
  const styles = useStyles();
  // The green fill follows the finger, so the active filter moves with the swipe.
  const { fill, label: text } = usePagerChipStyles(position, index, {
    active: colors.app.background,
    inactive: colors.ink('#526452'),
  });

  return (
    <Pressable
      ref={pillRef}
      nativeID={`tours-tab-${filterKey}`}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      aria-controls={`tours-panel-${filterKey}`}
      aria-selected={active}
      // One tab stop for the whole filter row; the arrow keys move between the filters.
      {...(Platform.OS === 'web' ? { onKeyDown: webKeyDown(onKeyDown) } : {})}
      tabIndex={Platform.OS === 'web' ? (active ? 0 : -1) : undefined}
      onLayout={onLayout}
      onPress={onPress}
      style={({ pressed }) => [styles.filterPill, pressed && styles.filterPillPressed]}>
      <Animated.View pointerEvents="none" style={[styles.filterPillFill, fill]} />
      <Animated.Text style={[styles.filterPillLabel, active && styles.filterPillLabelActive, text]}>
        {label}
      </Animated.Text>
    </Pressable>
  );
}

/** One virtualized list per filter, so every page scrolls on its own and keeps its position. */
function TourFilterList({
  contentInset,
  footer,
  items,
  listRef,
  offset,
  onRefresh,
  refreshing,
  renderItem,
  testID,
}: {
  contentInset: number;
  footer: React.ReactElement | null;
  items: ToursPageItem[];
  listRef: React.RefObject<FlatList<ToursPageItem> | null>;
  offset: SharedValue<number>;
  onRefresh: () => void;
  refreshing: boolean;
  renderItem: (item: ToursPageItem) => React.ReactElement;
  testID: string;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      offset.set(event.contentOffset.y);
    },
  });

  return (
    <Animated.FlatList
      ref={listRef}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.listContent, { paddingTop: contentInset }]}
      data={items}
      keyExtractor={(item) => item.key}
      ListFooterComponent={footer ?? undefined}
      onScroll={onScroll}
      refreshControl={
        <RefreshControl
          onRefresh={onRefresh}
          progressViewOffset={contentInset}
          refreshing={refreshing}
          tintColor={colors.app.primary}
        />
      }
      renderItem={({ item }) => renderItem(item)}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      testID={testID}
    />
  );
}

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'newest', label: 'Neueste' },
  { key: 'oldest', label: 'Älteste' },
  { key: 'nameAsc', label: 'Name A-Z' },
  { key: 'nameDesc', label: 'Name Z-A' },
];

function formatDistance(distanceMeters: number | null) {
  if (distanceMeters === null || !Number.isFinite(distanceMeters)) {
    return '-- km';
  }

  return `${(distanceMeters / 1000).toFixed(1).replace('.', ',')} km`;
}

function formatDuration(durationSeconds: number | null) {
  if (durationSeconds === null || !Number.isFinite(durationSeconds)) {
    return '--:-- h';
  }

  const totalMinutes = Math.max(1, Math.round(durationSeconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) {
    return `${minutes} min`;
  }

  return `${hours}:${String(minutes).padStart(2, '0')} h`;
}

export function TourCard({
  groupActive,
  item,
  onPress,
  normalizedCurrentUserId,
}: {
  groupActive?: boolean;
  item: Tour;
  onPress: () => void;
  normalizedCurrentUserId: string | null;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const { currentUserProfile } = useAuth();
  const creator = getTourCreator(item, normalizedCurrentUserId, currentUserProfile);

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={item.name}
        onPress={onPress}
        style={({ pressed }) => [styles.cardOpenAction, pressed && styles.cardPressed]}
      />
      <View pointerEvents="box-none" style={{ flexDirection: 'row', gap: 14 }}>
        <View pointerEvents="none">
          <TourThumbnail svg={item.previewSvg} image={item.previewImageUrl} />
        </View>
        <View pointerEvents="box-none" style={{ flex: 1, gap: 5 }}>
          <View pointerEvents="none" style={styles.cardHeaderRow}>
            <Text numberOfLines={1} style={styles.cardTitle}>{item.name}</Text>
            <Feather color={colors.ink('#778277')} name="chevron-right" size={18} style={styles.cardChevronIcon} />
          </View>
          <View pointerEvents="none" style={{ gap: 5 }}>
            <Text style={styles.cardMeta}>
              {`Stempel gesamt: ${item.stampCount ?? 0} • Neue Stempel für mich: ${item.newStampCountForUser ?? 0}`}
            </Text>
            {groupActive ? (
              <Text style={styles.cardGroupProgress}>
                {`Gruppenfortschritt: ${item.averageGroupStampings ?? 0} / ${item.stampCount ?? 0}`}
              </Text>
            ) : null}
          </View>
          <View pointerEvents="none" style={styles.cardCreatorRow}>
            <View aria-hidden>
              <FriendAvatar
                image={creator.picture}
                name={creator.name}
                index={0}
                size={20}
                radius={10}
                testID="tour-card-creator-avatar"
              />
            </View>
            <TourCreatorName creator={creator} linked={false} style={styles.cardCreatorText} />
          </View>
          <View pointerEvents="none">
            <Text style={styles.cardMeta}>
              {`${formatDistance(item.distance)} • ${formatDuration(item.duration)}`}
            </Text>
          </View>
        </View>
      </View>
      <View pointerEvents="none" style={styles.cardFooterRow}>
        <Text style={styles.cardFooterText}>
          {formatTourElevation(item)}
        </Text>
        <Text style={styles.cardFooterDate}>
          {item.createdAt ? new Date(item.createdAt).toLocaleDateString('de-DE') : ''}
        </Text>
      </View>
    </View>
  );
}

function BuddyRoutePreview({ svg }: { svg?: string }) {
  const colors = useTheme();
  // createTourPreview already projects the route into a 320 × 240 viewBox.
  // Draw only its line, without the grid or an SVG data URI in expo-image.
  const points = svg?.match(/<polyline\b[^>]*\bpoints="(\d+,\d+(?: \d+,\d+)+)"/)?.[1];
  if (!points) return <TourThumbnail />;

  const [x, y] = points.split(' ', 1)[0].split(',');
  return (
    <Svg width={100} height={100} viewBox="0 0 320 240" accessibilityLabel="Routenverlauf">
      <Polyline points={points} fill="none" stroke={colors.buddy.icon} strokeWidth={8}
        strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={x} cy={y} r={13} fill={colors.buddy.primary} stroke={colors.fill('#ffffff')} strokeWidth={4} />
    </Svg>
  );
}

function BuddySuggestionCard({ route, name, saved, onPress }: { route: HikingRouteResult; name: string; saved: boolean; onPress: () => void }) {
  const colors = useTheme();
  const styles = useStyles();
  return <View style={styles.cardRow}><Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
      <BuddyRoutePreview svg={route.previewSvg} />
      <View style={{ flex: 1, gap: 7 }}>
        <Text style={styles.cardTitle}>{name}</Text>
        <Text style={styles.cardMeta}>{formatTourDuration(route.duration)} · {formatTourDistance(route.distance)}</Text>
        <Text style={styles.cardGroupProgress}>{route.matchingStampCount} passende Stempel · Für dich {route.newStampCountForUser ?? 0} neu</Text>
        <Text style={styles.cardMeta}>{saved ? '✓ Gespeichert · Details ansehen' : 'Vorschlag ansehen und speichern'}</Text>
      </View><Feather name="chevron-right" size={20} color={colors.ink('#2e6b4b')} />
    </View>
  </Pressable></View>;
}

export default function ToursTabScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const { confirmedOffline } = useSteadyConnectivity();
  const mineListRef = useRef<FlatList<ToursPageItem>>(null);
  const buddyListRef = useRef<FlatList<ToursPageItem>>(null);
  const allListRef = useRef<FlatList<ToursPageItem>>(null);
  const listRefs: Record<FilterKey, React.RefObject<FlatList<ToursPageItem> | null>> = {
    mine: mineListRef,
    buddy: buddyListRef,
    all: allListRef,
  };
  const activeIndexRef = useRef(0);
  // Tapping the tab bar icon again scrolls the visible filter page back to the top.
  const scrollToTopRef = useRef({
    scrollToTop: () =>
      [mineListRef, buddyListRef, allListRef][activeIndexRef.current]?.current?.scrollToOffset({
        offset: 0,
        animated: true,
      }),
  });
  useScrollToTop(scrollToTopRef);
  const pillRefs = useRef<(ViewInstance | null)[]>([]);
  const filterScrollRef = useRef<ScrollViewInstance>(null);
  const filterScrollWidth = useRef(0);
  const buddyPillLayout = useRef({ x: 0, width: 0 });
  const router = useRouter();
  const requireSignIn = useRequireSignInAction();
  const duoTabs = useDuoTabs();
  const safeEdges = useTabEdges();
  const insets = useSafeAreaInsets();
  const floatingActionBottom = getFloatingActionBottomOffset(insets.bottom, duoTabs);
  const { width: windowWidth } = useWindowDimensions();
  const { canPerformWrites, isAuthenticated, isOffline } = useAuth();
  const { groupUserIds, selectedFriendIds } = useHikingGroup();
  const isGroupActive = selectedFriendIds.length > 0;
  const claims = useIdTokenClaims<{ sub?: string }>();
  const currentUserId = claims?.sub;
  const normalizedCurrentUserId = useMemo(() => normalizeUserId(currentUserId), [currentUserId]);
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterKey>('mine');
  const [tourFilters, setTourFilters] = useState<TourFilters>(NO_TOUR_FILTERS);
  const [activeSort, setActiveSort] = useState<SortKey>('newest');
  const [isSortOpen, setIsSortOpen] = useState(false);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);
  // How far the header scrolls away before the controls pin; measured from the header layout.
  const collapsible = useSharedValue(0);
  const mineOffset = useSharedValue(0);
  const buddyOffset = useSharedValue(0);
  const allOffset = useSharedValue(0);
  const scrollOffsets: Record<FilterKey, SharedValue<number>> = {
    mine: mineOffset,
    buddy: buddyOffset,
    all: allOffset,
  };
  const { data, error, isPending, isFetching, refetch } = useToursOverviewQuery({
    groupUserIds,
  });
  const { suggestions } = useTourSuggestions();
  const { data: pointsOfInterest = [] } = usePointsOfInterestQuery();
  const createTourMutation = useCreateTourMutation({ groupUserIds });
  const isCreateDisabled = createTourMutation.isPending || !canPerformWrites;
  const tours = useMemo(() => data ?? [], [data]);
  const sortPopoverWidth = useMemo(() => Math.min(300, Math.max(windowWidth - 32, 0)), [windowWidth]);

  const matchingTours = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return tours.filter(
      (tour) => matchesTourFilters(tour, tourFilters) && (!normalized || tour.name.toLowerCase().includes(normalized))
    );
  }, [query, tourFilters, tours]);

  const sortedTours = useMemo(() => {
    const byCreatedAtDesc = (left: Tour, right: Tour) => {
      const leftTime = left.createdAt ? Date.parse(left.createdAt) : Number.NaN;
      const rightTime = right.createdAt ? Date.parse(right.createdAt) : Number.NaN;
      const leftHasTime = Number.isFinite(leftTime);
      const rightHasTime = Number.isFinite(rightTime);

      if (leftHasTime && rightHasTime) {
        return rightTime - leftTime;
      }

      if (leftHasTime) {
        return -1;
      }

      if (rightHasTime) {
        return 1;
      }

      return left.name.localeCompare(right.name, 'de-DE');
    };

    const byNameAsc = (left: Tour, right: Tour) => left.name.localeCompare(right.name, 'de-DE');

    const sorted = [...matchingTours];

    sorted.sort((left, right) => {
      if (activeSort === 'oldest') {
        return byCreatedAtDesc(right, left);
      }

      if (activeSort === 'nameAsc') {
        return byNameAsc(left, right);
      }

      if (activeSort === 'nameDesc') {
        return byNameAsc(right, left);
      }

      return byCreatedAtDesc(left, right);
    });

    return sorted;
  }, [activeSort, matchingTours]);
  const myTours = useMemo(
    () =>
      normalizedCurrentUserId
        ? sortedTours.filter((tour) => normalizeUserId(tour.createdBy) === normalizedCurrentUserId)
        : sortedTours,
    [normalizedCurrentUserId, sortedTours]
  );
  const visibleSuggestions = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    // Keep the original index: it addresses the proposal in the suggestion session.
    const named = (suggestions?.results ?? []).map((route, index) => ({
      route,
      index,
      name: routeName(route, pointsOfInterest),
    }));
    const matching = named.filter(
      ({ name, route }) => matchesTourFilters(route, tourFilters) && (!normalized || name.toLowerCase().includes(normalized))
    );
    // Suggestions share one creation time, so "newest" keeps Buddy's order and "oldest" reverses it.
    if (activeSort === 'oldest') return [...matching].reverse();
    if (activeSort === 'nameAsc') return [...matching].sort((left, right) => left.name.localeCompare(right.name, 'de-DE'));
    if (activeSort === 'nameDesc') return [...matching].sort((left, right) => right.name.localeCompare(left.name, 'de-DE'));
    return matching;
  }, [activeSort, pointsOfInterest, query, suggestions, tourFilters]);

  const pageItems = useMemo<Record<FilterKey, ToursPageItem[]>>(() => {
    const tourItems = (list: Tour[]): ToursPageItem[] =>
      list.length === 0
        ? [{ type: 'empty', key: 'empty' }]
        : list.map((tour) => ({ type: 'tour' as const, key: tour.ID, tour }));
    const buddy: ToursPageItem[] = [{ type: 'buddy-intro', key: 'buddy-intro' }];
    if (suggestions?.results.length && visibleSuggestions.length === 0) {
      buddy.push({ type: 'empty', key: 'empty' });
    } else {
      buddy.push(
        ...visibleSuggestions.map(({ route, index, name }) => ({
          type: 'suggestion' as const,
          key: route.id,
          route,
          index,
          name,
        }))
      );
    }
    return { mine: tourItems(myTours), buddy, all: tourItems(sortedTours) };
  }, [myTours, sortedTours, suggestions, visibleSuggestions]);

  const blockingError = !data ? error : null;
  const isSearching = query.trim().length > 0;
  const activeIndex = FILTERS.findIndex((filter) => filter.key === activeFilter);
  const pager = useSwipePager({
    count: FILTERS.length,
    index: activeIndex,
    onIndexChange: (index) => setActiveFilter(FILTERS[index].key),
    testID: 'tours-filter-swipe',
  });
  activeIndexRef.current = activeIndex;
  // On narrow screens the filter row scrolls; keep the active pill in view after a swipe or tap.
  useEffect(() => {
    const row = filterScrollRef.current;
    if (activeFilter === 'mine') row?.scrollTo({ x: 0 });
    else if (activeFilter === 'all') row?.scrollToEnd();
    else {
      const { x, width } = buddyPillLayout.current;
      row?.scrollTo({ x: Math.max(0, x + width / 2 - filterScrollWidth.current / 2) });
    }
  }, [activeFilter]);
  const headerStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: pagerHeaderShift(
          [mineOffset.get(), buddyOffset.get(), allOffset.get()],
          pager.position.get(),
          collapsible.get()
        ),
      },
    ],
  }));
  // At rest the header sits on the backdrop. It only needs its own surface where rows would show through.
  const surfaceStyle = useAnimatedStyle(() => ({
    opacity: headerNeedsSurface(
      [mineOffset.get(), buddyOffset.get(), allOffset.get()],
      pager.position.get(),
      collapsible.get()
    )
      ? 1
      : 0,
  }));

  const handleFilterKey = (event: KeyboardEvent, current: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const last = FILTERS.length - 1;
    const next =
      event.key === 'ArrowLeft'
        ? (current + last) % FILTERS.length
        : event.key === 'ArrowRight'
          ? (current + 1) % FILTERS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    pager.goTo(next);
    pillRefs.current[next]?.focus();
  };

  const changeTourFilters = (update: React.SetStateAction<TourFilters>) => {
    setTourFilters(update);
    // Show the new results from their start, but keep the pinned controls where they were tapped.
    for (const { key } of FILTERS) {
      listRefs[key].current?.scrollToOffset({
        offset: Math.max(0, Math.min(scrollOffsets[key].get(), collapsible.get())),
        animated: false,
      });
    }
  };
  const resetSearchAndFilters = () => {
    setQuery('');
    changeTourFilters(NO_TOUR_FILTERS);
  };

  const handleRefresh = () => {
    void (async () => {
      setIsPullRefreshing(true);
      try {
        if (isOffline) {
          showMessage('Offline', OFFLINE_REFRESH_MESSAGE);
          return;
        }
        resetFailedImages();
        await refetch();
      } finally {
        setIsPullRefreshing(false);
      }
    })();
  };

  const handleOpenTour = useCallback(
    (tour: Tour) => {
      router.push(`/tours/${encodeURIComponent(tour.ID)}` as never);
    },
    [router]
  );
  const handleOpenTourInEditMode = useCallback(
    (tour: Tour) => {
      router.push({
        pathname: '/tours/[id]',
        params: {
          id: tour.ID,
          edit: '1',
        },
      } as never);
    },
    [router]
  );

  const handleQuickstart = async (options?: { startInEditMode?: boolean }) => {
    if (!isAuthenticated) {
      requireSignIn('Melde dich an, um eigene Touren zu planen und zu speichern.');
      return;
    }

    try {
      requireOnlineForWrite(canPerformWrites);
      const created = await createTourMutation.mutateAsync({
        name: NEW_TOUR_DEFAULT_NAME,
        idListTravelTimes: '',
      });

      if (options?.startInEditMode) {
        markNewTourDraft(created.ID);
        handleOpenTourInEditMode(created);
        return;
      }

      handleOpenTour(created);
    } catch (nextError) {
      void triggerHaptic('error');
      if (isNetworkUnavailableError(nextError)) {
        showMessage('Offline', nextError.message);
        return;
      }

      showMessage(
        'Tour konnte nicht erstellt werden',
        nextError instanceof Error ? nextError.message : 'Unbekannter Fehler'
      );
    }
  };

  if (!isAuthenticated) {
    return (
      <SignInRequiredScreen
        body={isStaticWebsite
          ? 'Melde dich an, um Touren zu planen, zu speichern und deine eigenen Routen zu verwalten.'
          : 'Sieh dir an, wie Buddy eine Stempelrunde nach deinem Zeitbudget vorbereitet. Mit einem Konto kannst du Touren berechnen und speichern.'}
        onSignIn={() => router.push('/login' as never)}
        title={isStaticWebsite ? 'Touren sind mit Konto verfügbar' : 'Deine erste Stempelrunde'}
        previewAction={isStaticWebsite ? undefined : {
          label: 'Tourenplanung ausprobieren',
          disabledReason: confirmedOffline ? 'Nur mit Internetverbindung' : undefined,
          onPress: () => router.push('/onboarding'),
        }}
      />
    );
  }

  if (isPending && !data) {
    return (
      <SafeAreaView edges={safeEdges} style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.loadingContent}>
          <View style={styles.headerWrap}>
            <View style={styles.loadingTitleRow} testID="tours-title-row">
              <View style={styles.titleCopy}>
                <Text style={styles.title}>Touren</Text>
                <Text style={styles.totalLabel}>-- gesamt</Text>
              </View>
              <GroupSelector testID="tours-header-group-selector" />
            </View>

            <Pressable
              accessibilityLabel="Neue Tour planen"
              accessibilityRole="button"
              disabled={isCreateDisabled}
              onPress={() => void handleQuickstart({ startInEditMode: true })}
              style={({ pressed }) => [
                isCreateDisabled && styles.quickstartCardDisabled,
                pressed && styles.pressed,
              ]}>
              <LinearGradient colors={[colors.app.primaryStrong, colors.app.primary]} style={styles.quickstartCard}>
                <Text style={styles.quickstartEyebrow}>Schnellstart</Text>
                <Text style={styles.quickstartTitle}>Neue Tour planen</Text>
                <Text style={styles.quickstartBody}>Stempel und Orte auswählen und deine Route planen.</Text>
              </LinearGradient>
            </Pressable>

            <View style={styles.loadingSearchRow}>
              <View style={styles.searchShell}>
                <Feather color={colors.ink('#6d7d6e')} name="search" size={14} />
                <ClearableSearchInput
                  editable={false}
                  placeholder="Suche nach Tourname"
                  placeholderTextColor={colors.app.textMuted}
                  style={styles.searchInput}
                  value=""
                />
              </View>
              <View style={[styles.sortButton, styles.loadingDisabledControl]}>
                <MaterialIcons name="sort" size={24} color={colors.ink('#000000')} />
                <Text style={styles.sortButtonLabel}>Sortieren</Text>
              </View>
            </View>

            <ScrollView
              contentContainerStyle={styles.filterRow}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.filterScroll}>
              {FILTERS.map((filter) => (
                <View
                  key={filter.key}
                  style={[styles.filterPill, activeFilter === filter.key && styles.filterPillActive]}>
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
            <TourFilterChips bleed={CONTROLS_INSET} filters={tourFilters} onChange={setTourFilters} />
          </View>

          <View style={styles.loadingCards}>
            <View style={styles.loadingTourCard}>
              <SkeletonBlock height={20} radius={10} tone="strong" width="58%" />
              <SkeletonBlock height={12} radius={6} width="92%" />
              <SkeletonBlock height={12} radius={6} width="42%" />
              <SkeletonBlock height={12} radius={6} width="64%" />
              <SkeletonBlock height={12} radius={6} width="54%" />
            </View>
            <View style={styles.loadingTourCard}>
              <SkeletonBlock height={20} radius={10} tone="strong" width="46%" />
              <SkeletonBlock height={12} radius={6} width="88%" />
              <SkeletonBlock height={12} radius={6} width="38%" />
              <SkeletonBlock height={12} radius={6} width="58%" />
              <SkeletonBlock height={12} radius={6} width="48%" />
            </View>
          </View>

          <Text style={styles.helperText}>Lade Touren...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (blockingError) {
    return (
      <SafeAreaView edges={safeEdges} style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Touren konnten nicht geladen werden</Text>
          <Text style={styles.errorBody}>{blockingError.message}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const renderPageItem = (filter: FilterKey, item: ToursPageItem) => {
    if (item.type === 'buddy-intro') {
      return <View style={styles.cardRow}><View style={[styles.card, { gap: 12 }]}>
          <Text style={styles.cardTitle}>Empfehlungen von Buddy</Text>
          <Text style={[styles.cardMeta, { fontSize: 15, lineHeight: 22 }]}>{suggestions?.results.length
            ? `Deine ${suggestions.results.length} Vorschläge vom ${new Date(suggestions.generatedAt).toLocaleDateString('de-DE')}. Jeder Vorschlag lässt sich einzeln ansehen und speichern.`
            : 'Wie viel Zeit hast du? Buddy findet passende Stempelrunden für dich oder deine Wandergruppe.'}</Text>
          <Pressable accessibilityRole="button" accessibilityHint={confirmedOffline ? 'Nur mit Internetverbindung' : undefined} disabled={confirmedOffline} accessibilityState={{ disabled: confirmedOffline }}
            onPress={() => router.push('/tours/automatic' as never)}
            style={[styles.buddyAction, confirmedOffline && styles.automationDisabled]}><MaterialIcons name="auto-awesome" size={18} color={colors.ink('#2e6b4b')} /><Text style={styles.buddyActionLabel}>Neue Vorschläge finden</Text></Pressable>
          {confirmedOffline && <Text style={styles.cardMeta}>Nur mit Internetverbindung</Text>}
      </View></View>;
    }
    if (item.type === 'suggestion') {
      return <BuddySuggestionCard route={item.route} name={item.name} saved={Boolean(suggestions?.savedTourIds[item.route.id])}
        onPress={() => router.push({ pathname: '/tours/proposal', params: { session: suggestions?.sessionId, index: String(item.index) } } as never)} />;
    }

    if (item.type === 'empty') {
      const isMineFilter = filter === 'mine';
      const isBuddyFilter = filter === 'buddy';
      // Resetting only helps if this page has tours without the search and filters.
      const canReset =
        (isSearching || hasTourFilters(tourFilters)) &&
        (isBuddyFilter ||
          (isMineFilter && normalizedCurrentUserId
            ? tours.some((tour) => normalizeUserId(tour.createdBy) === normalizedCurrentUserId)
            : tours.length > 0));
      const title = isBuddyFilter
        ? 'Keine passenden Empfehlungen gefunden'
        : isMineFilter ? 'Keine eigenen Touren gefunden' : 'Keine Touren gefunden';
      const body = canReset && hasTourFilters(tourFilters)
        ? 'Zu deiner Auswahl passt gerade keine Tour. Wähle andere Filter oder setze sie zurück.'
        : isBuddyFilter
        ? 'Passe die Suche an oder lass dir neue Vorschläge finden.'
        : isMineFilter
        ? isSearching
          ? 'Passe die Suche an oder wechsle zu Entdecken.'
          : 'Erstelle eine neue Tour oder wechsle zu Entdecken.'
        : 'Passe die Suche an oder erstelle eine neue Tour.';
      return (
        <View style={styles.emptyStateWrap}>
          <EmptyState
            title={title}
            body={body}
            image={isMineFilter && !isSearching && !canReset ? 'emptyNotebook' : 'telescope'}
            variant="discovery"
          />
          {canReset ? (
            <PageButton
              label="Suche und Filter zurücksetzen"
              onPress={resetSearchAndFilters}
              style={styles.resetButton}
              variant="secondary"
            />
          ) : null}
        </View>
      );
    }

    return (
      <View style={styles.cardRow}>
        <TourCard
          groupActive={isGroupActive}
          item={item.tour}
          normalizedCurrentUserId={normalizedCurrentUserId}
          onPress={() => handleOpenTour(item.tour)}
        />
      </View>
    );
  };

  const mapAttribution = tours.some((tour) => tour.previewImageUrl) ? (
    <Text
      accessibilityRole="link"
      onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
      style={styles.mapAttribution}>
      Kartenvorschau: OpenFreeMap © OpenMapTiles, Daten © OpenStreetMap-Mitwirkende
    </Text>
  ) : null;

  const buddySource = (
    <View style={styles.cardRow}>
      <RouteSourceNote sources={(suggestions?.results ?? []).flatMap(({ path }) => path.map((entry) => entry.travelTime?.source))} />
    </View>
  );

  return (
    <SafeAreaView edges={safeEdges} style={styles.safeArea}>
      <BuddyBackdrop />
      <View style={styles.pagerArea}>
        <KeyboardViewport>
          {/* Only the results take the swipe; gestures that start in the header, such as in the search field, stay there. */}
          <GestureDetector gesture={pager.gesture} touchAction="pan-y">
            <SwipePagerPages
              fill
              index={activeIndex}
              pagePanelProps={(pageIndex) => ({
                nativeID: `tours-panel-${FILTERS[pageIndex].key}`,
                role: 'tabpanel',
                'aria-labelledby': `tours-tab-${FILTERS[pageIndex].key}`,
              })}
              position={pager.position}
              width={pager.width}
              pages={FILTERS.map((filter) => (
                <TourFilterList
                  key={filter.key}
                  contentInset={headerHeight}
                  footer={filter.key === 'buddy' ? <>{buddySource}{mapAttribution}</> : mapAttribution}
                  items={pageItems[filter.key]}
                  listRef={listRefs[filter.key]}
                  offset={scrollOffsets[filter.key]}
                  onRefresh={handleRefresh}
                  refreshing={isPullRefreshing}
                  renderItem={(item) => renderPageItem(filter.key, item)}
                  testID={`tours-list-${filter.key}`}
                />
              ))}
            />
          </GestureDetector>
        </KeyboardViewport>

        {/* The header floats above the lists: its upper part scrolls away with the visible list, the controls stay pinned. */}
        <Animated.View
          onLayout={({ nativeEvent }) => setHeaderHeight(nativeEvent.layout.height)}
          pointerEvents="box-none"
          style={[styles.headerOverlay, headerStyle]}
          testID="tours-header">
          <Animated.View pointerEvents="none" style={[styles.headerSurface, surfaceStyle]}>
            <GrainOverlay />
          </Animated.View>
          <View pointerEvents="box-none" style={styles.headerColumn}>
            <View
              onLayout={({ nativeEvent }) => collapsible.set(LIST_PADDING_TOP + nativeEvent.layout.height)}
              pointerEvents="box-none"
              style={styles.headerWrap}>
              <View style={styles.titleRow} testID="tours-title-row">
                <View style={styles.titleCopy}>
                  <Text style={styles.title}>Touren</Text>
                  <Text style={styles.totalLabel}>{`${tours.length} gesamt`}</Text>
                </View>
                <GroupSelector testID="tours-header-group-selector" />
              </View>

              <Pressable
                accessibilityLabel="Neue Tour planen"
                accessibilityRole="button"
                disabled={isCreateDisabled}
                onPress={() => void handleQuickstart({ startInEditMode: true })}
                style={({ pressed }) => [
                  isCreateDisabled && styles.quickstartCardDisabled,
                  pressed && styles.pressed,
                ]}>
                <LinearGradient colors={[colors.app.primaryStrong, colors.app.primary]} style={styles.quickstartCard}>
                  <Text style={styles.quickstartEyebrow}>Schnellstart</Text>
                  <Text style={styles.quickstartTitle}>Neue Tour planen</Text>
                  <Text style={styles.quickstartBody}>Stempel und Orte auswählen und deine Route planen.</Text>
                </LinearGradient>
              </Pressable>
            </View>

            <View style={styles.stickyControlsWrap}>
              <View style={styles.searchRow}>
                <View style={styles.searchShell}>
                  <Feather color={colors.ink('#6d7d6e')} name="search" size={14} />
                  <ClearableSearchInput
                    onChangeText={setQuery}
                    placeholder="Suche nach Tourname"
                    placeholderTextColor={colors.app.textMuted}
                    style={styles.searchInput}
                    value={query}
                  />
                </View>

                <Pressable
                  onPress={() => setIsSortOpen(true)}
                  style={({ pressed }) => [styles.sortButton, pressed && styles.pressed]}>
                  <MaterialIcons name="sort" size={24} color={colors.ink('#000000')} />
                  <Text style={styles.sortButtonLabel}>Sortieren</Text>
                </Pressable>
              </View>

              <ScrollView
                ref={filterScrollRef}
                horizontal
                keyboardShouldPersistTaps="handled"
                onLayout={({ nativeEvent }) => {
                  filterScrollWidth.current = nativeEvent.layout.width;
                }}
                showsHorizontalScrollIndicator={false}
                style={styles.filterScroll}
                testID="tours-filter-scroll">
                <View accessibilityLabel="Tourenfilter" accessibilityRole="tablist" style={styles.filterRow}>
                  {FILTERS.map((filter, index) => (
                    <TourFilterPill
                      key={filter.key}
                      active={activeFilter === filter.key}
                      filterKey={filter.key}
                      index={index}
                      label={filter.label}
                      onKeyDown={(event) => handleFilterKey(event, index)}
                      onLayout={({ nativeEvent }) => {
                        if (filter.key === 'buddy') buddyPillLayout.current = nativeEvent.layout;
                      }}
                      onPress={() => pager.goTo(index)}
                      pillRef={(element) => {
                        pillRefs.current[index] = element;
                      }}
                      position={pager.position}
                    />
                  ))}
                </View>
              </ScrollView>

              <TourFilterChips bleed={CONTROLS_INSET} filters={tourFilters} onChange={changeTourFilters} />

              {isFetching ? <Text style={styles.refreshHint}>Aktualisiere Touren im Hintergrund...</Text> : null}
            </View>
          </View>
        </Animated.View>
      </View>

      <View pointerEvents="box-none" style={[styles.floatingActions, { bottom: floatingActionBottom }]}>
        <View style={styles.automationRow} pointerEvents="box-none">
          {confirmedOffline && (
            <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" style={styles.automationHint}>
              <Text style={{ color: colors.app.textMuted }}>Nur mit Internetverbindung</Text>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            disabled={confirmedOffline}
            accessibilityState={{ disabled: confirmedOffline }}
            accessibilityLabel={confirmedOffline ? 'Tour automatisch planen · Nur mit Internetverbindung' : 'Tour automatisch planen'}
            testID="tour-automation-button"
            onPress={() => router.push('/tours/automatic' as never)}
            style={({ pressed }) => [
              styles.floatingAddButton,
              { borderRadius: 26, backgroundColor: colors.fill('#e0ecdc') },
              confirmedOffline && styles.automationDisabled,
              pressed && styles.pressed,
            ]}>
            <MaterialIcons name="auto-awesome" size={25} color={colors.ink('#2e6b4b')} />
          </Pressable>
        </View>
        {tours.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Neue Tour erstellen"
            disabled={isCreateDisabled}
            onPress={() => void handleQuickstart({ startInEditMode: true })}
            style={({ pressed }) => [
              styles.floatingAddButton,
              isCreateDisabled && styles.floatingAddButtonDisabled,
              pressed && styles.pressed,
            ]}>
            <Feather color={colors.app.background} name="plus" size={24} />
          </Pressable>
        ) : null}
      </View>

      <Modal animationType="fade" onRequestClose={() => setIsSortOpen(false)} transparent visible={isSortOpen}>
        <View style={styles.modalBackdrop}>
          <DialogBackdrop popover />
          <Pressable accessibilityLabel="Schließen" accessibilityRole="button" onPress={() => setIsSortOpen(false)} style={StyleSheet.absoluteFill} />
          <View style={[styles.sortPopover, { top: insets.top + 72, width: sortPopoverWidth }]}>
            <Text style={styles.sortTitle}>Sortieren</Text>
            <Text style={styles.sortSectionLabel}>Reihenfolge</Text>
            <View style={styles.sortChipRow}>
              {SORT_OPTIONS.map((sort) => {
                const isActive = activeSort === sort.key;

                return (
                  <Pressable
                    key={sort.key}
                    onPress={() => {
                      setActiveSort(sort.key);
                      setIsSortOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.sortChip,
                      isActive && styles.sortChipActive,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.sortChipLabel, isActive && styles.sortChipLabelActive]}>
                      {sort.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// Android draws `elevation` from the view outline. In the tour list that outline sometimes
// stays rectangular, so the cards showed square shadow corners. `boxShadow` is drawn with the
// card's border radius, so Android and web use it; iOS keeps the classic shadow properties.
const tourCardShadow = Platform.select({
  ios: {
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  default: { boxShadow: '0 6px 18px rgba(20,30,20,0.08)' },
});

const tourCardPressedShadow = Platform.select({
  ios: { shadowOpacity: 0.18 },
  default: { boxShadow: '0 6px 18px rgba(20,30,20,0.18)' },
});

const useStyles = themedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.app.background,
  },
  listContent: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingTop: LIST_PADDING_TOP,
    paddingBottom: 220,
  },
  loadingContent: {
    flex: 1,
    paddingTop: 20,
    paddingBottom: 40,
    gap: 14,
  },
  headerWrap: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 12,
  },
  stickyControlsWrap: {
    paddingHorizontal: CONTROLS_INSET,
    paddingBottom: 12,
    gap: 12,
  },
  loadingTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  loadingSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  loadingDisabledControl: {
    opacity: 0.8,
  },
  loadingCards: {
    gap: 12,
    paddingHorizontal: 20,
  },
  loadingTourCard: {
    backgroundColor: colors.app.surface,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    ...tourCardShadow,
    gap: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  titleCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    color: colors.app.text,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
  },
  totalLabel: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  quickstartCard: {
    borderRadius: Radii.card,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 10,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 6,
  },
  quickstartCardDisabled: {
    opacity: 0.7,
  },
  quickstartEyebrow: {
    color: colors.app.background,
    fontSize: 12,
    lineHeight: 16,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  quickstartTitle: {
    color: colors.app.background,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
  },
  quickstartBody: {
    color: colors.app.background,
    fontSize: 12,
    lineHeight: 16,
    opacity: 0.9,
  },
  searchShell: {
    minHeight: Layout.touchTarget,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.app.surface,
    borderRadius: 16,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: colors.app.textSecondary,
    fontSize: 16,
    lineHeight: 22,
    paddingVertical: 0,
  },
  // Bleeds to the screen edges, so a cut-off pill shows that the row scrolls.
  filterScroll: {
    flexGrow: 0,
    marginHorizontal: -20,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
  },
  filterPill: {
    minHeight: Layout.touchTarget,
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.fill('#ebe5d7'),
    overflow: 'hidden',
  },
  filterPillFill: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.app.primary,
  },
  pagerArea: {
    flex: 1,
  },
  headerOverlay: {
    left: 0,
    paddingTop: LIST_PADDING_TOP,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  headerColumn: {
    alignSelf: 'center',
    maxWidth: 720,
    width: '100%',
  },
  headerSurface: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.buddy.gradient[0],
  },
  filterPillActive: {
    backgroundColor: colors.app.primary,
  },
  filterPillPressed: {
    opacity: 0.85,
  },
  filterPillLabel: {
    color: colors.ink('#526452'),
    fontSize: 12,
    lineHeight: 16,
  },
  filterPillLabelActive: {
    color: colors.app.background,
    fontWeight: '700',
  },
  sortButton: {
    width: 108,
    flexShrink: 0,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.app.surface,
    borderRadius: 16,
    minHeight: Layout.touchTarget,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
  sortButtonLabel: {
    color: colors.app.text,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
  },
  sortPopover: {
    position: 'absolute',
    right: 16,
    width: 300,
    ...dialogSurface(colors),
    borderRadius: Radii.card,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.16,
    shadowRadius: 28,
    elevation: 6,
  },
  sortTitle: {
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  sortSectionLabel: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  sortChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sortChip: {
    borderRadius: 999,
    backgroundColor: colors.fill('#f2f0ea'),
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  sortChipActive: {
    backgroundColor: colors.app.primary,
  },
  sortChipLabel: {
    color: colors.ink('#4a574a'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  sortChipLabelActive: {
    color: colors.app.background,
  },
  automationRow: { paddingLeft: 20, flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  automationHint: { flexShrink: 1, backgroundColor: colors.app.surface, padding: 8, borderRadius: 12 },
  automationDisabled: { opacity: 0.5 },
  floatingActions: {
    position: 'absolute',
    alignSelf: 'center',
    alignItems: 'flex-end',
    gap: 14,
    paddingRight: 20,
    width: '100%',
    maxWidth: Layout.contentWidth,
  },
  floatingAddButton: {
    alignItems: 'center',
    backgroundColor: colors.app.primary,
    borderRadius: 18,
    height: 52,
    justifyContent: 'center',
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    width: 52,
  },
  floatingAddButtonDisabled: {
    opacity: 0.7,
  },
  buddyAction: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10 },
  buddyActionLabel: { color: colors.ink('#2e6b4b'), fontSize: 16, fontWeight: '600' },
  cardRow: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  card: {
    backgroundColor: colors.app.surface,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    ...tourCardShadow,
    gap: 6,
  },
  cardOpenAction: { ...StyleSheet.absoluteFill, borderRadius: 18 },
  cardPressed: {
    backgroundColor: colors.fill('#ecf2ea'),
    borderColor: colors.app.primary,
    borderWidth: 1,
    ...tourCardPressedShadow,
    transform: [{ scale: 0.99 }],
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardTitle: {
    flex: 1,
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  cardChevronIcon: {
    marginLeft: 8,
    alignSelf: 'center',
  },
  cardMeta: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  cardGroupProgress: {
    alignSelf: 'flex-start',
    color: colors.ink('#805f12'),
    backgroundColor: colors.fill('#fff1cc'),
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  cardCreatorText: {
    color: colors.ink('#5d6f5d'),
    fontSize: 12,
    lineHeight: 16,
    paddingVertical: 6,
    flexShrink: 1,
  },
  cardCreatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardFooterDate: {
    color: colors.ink('#445244'),
    fontSize: 11,
    lineHeight: 14,
  },
  mapAttribution: {
    color: colors.app.textMuted,
    fontSize: 11,
    lineHeight: 15,
    paddingHorizontal: 20,
    paddingTop: 8,
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
  cardFooterText: {
    color: colors.ink('#445244'),
    fontSize: 12,
    lineHeight: 16,
  },
  cardFooterTextMuted: {
    color: colors.ink('#667260'),
    fontSize: 11,
    lineHeight: 14,
  },
  refreshHint: {
    color: colors.ink('#4d6d56'),
    fontSize: 13,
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
  // Only as wide as its label, so the floating actions do not cover it.
  resetButton: { alignSelf: 'center' },
  emptyStateWrap: {
    gap: 12,
    paddingHorizontal: 20,
    marginTop: 8,
  },
  pressed: {
    opacity: 0.85,
  },
}));

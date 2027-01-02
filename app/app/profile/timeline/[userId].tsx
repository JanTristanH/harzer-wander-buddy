import { Layout, OnImage } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { IconSwap } from '@/components/ui/feedback';
import Feather from '@expo/vector-icons/Feather';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from '@/components/safe-area';

import { BadgeButton } from '@/components/badge-ui';
import { ProfileErrorState, ProfileLoadingState } from '@/components/profile-view';
import { BackButton, BuddyBackdrop, PageButton } from '@/components/page-shell';
import { RedateVisitsDialog } from '@/components/redate-visits-dialog';
import { StampingSuccessToast } from '@/components/stamping-success-toast';
import { TimelineVisitRow } from '@/components/timeline-visit-row';
import { HttpStatusError, updateStampingDates, type ProfileOverviewData, type ProfileVisitEntry } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { showMessage } from '@/lib/confirm-action';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useOfflineStampResolver } from '@/lib/offline-stamp-images';
import { useOfflineVisits } from '@/lib/offline-visits';
import { groupTimelineEntriesByDay, trimTimelineEntries, updateTimelineEntryDates, type TimelineDayGroup } from '@/lib/profile-timeline';
import { queryKeys, useAuthorizedRequest, useProfileOverviewQuery, useUserProfileOverviewQuery } from '@/lib/queries';
import { invalidateVisitQueries } from '@/lib/query-invalidation';
import { formatVisitDay, redateVisits, type RedatePlan } from '@/lib/redate-visits';

type TimelineClaims = {
  sub?: string;
};

const FAST_SCROLLER_HIDE_DELAY_MS = 850;
const FAST_SCROLLER_THUMB_HEIGHT = 44;
const FAST_SCROLLER_PREVIEW_HEIGHT = 44;

function toRedateVisits(visits: readonly ProfileVisitEntry[]): RedatePlan['visits'] {
  return visits.map(({ id, visitedAt }) => ({ id, visitedAt: visitedAt || new Date().toISOString() }));
}

/** The batch is atomic, so a refusal leaves every visit unchanged. Only a lost answer leaves the outcome open. */
function describeRedateError(error: unknown) {
  if (error instanceof HttpStatusError && error.status === 404) {
    return 'Ein ausgewählter Besuch wurde inzwischen gelöscht. Deshalb wurde kein Datum geändert. Bitte versuche es erneut.';
  }
  if (error instanceof HttpStatusError && error.status <= 500) {
    return 'Das hat nicht geklappt. Alle ausgewählten Besuche behalten ihr bisheriges Datum. Bitte versuche es erneut.';
  }
  return 'Es kam keine Bestätigung. Sobald die Verbindung wieder steht, zeigt der Verlauf, welches Datum gespeichert ist.';
}

function toDayKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dayKeyToDate(dayKey: string) {
  const [yearRaw, monthRaw, dayRaw] = dayKey.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);

  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }

  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatJumpDate(date: Date) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function findClosestDayKey(targetDate: Date, keys: string[]) {
  let closestKey = '';
  let closestDistance = Number.POSITIVE_INFINITY;
  const targetTime = targetDate.getTime();

  for (const key of keys) {
    const keyDate = dayKeyToDate(key);
    if (!keyDate) {
      continue;
    }

    const distance = Math.abs(keyDate.getTime() - targetTime);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestKey = key;
    }
  }

  return closestKey || null;
}

export default function ProfileTimelineScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const params = useLocalSearchParams<{ userId?: string | string[] }>();
  const userIdParam = Array.isArray(params.userId) ? params.userId[0] : params.userId;
  const requestedUserId = userIdParam ? decodeURIComponent(userIdParam) : '';
  const claims = useIdTokenClaims<TimelineClaims>();
  const { accessToken, canPerformWrites, isOffline } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { entries: offlineVisits, uploaded: uploadedVisits } = useOfflineVisits();
  /** New dates the server has not confirmed yet. They cover every reload that still brings the old ones. */
  const [unconfirmedDates, setUnconfirmedDates] = useState<RedatePlan['visits']>([]);
  const offlineUri = useOfflineStampResolver(isOffline);
  const isSelf = requestedUserId === 'self' || (Boolean(claims?.sub) && requestedUserId === claims?.sub);
  const selfProfileQuery = useProfileOverviewQuery();
  const userProfileQuery = useUserProfileOverviewQuery(
    !isSelf && requestedUserId ? requestedUserId : undefined
  );

  const activeData = isSelf ? selfProfileQuery.data : userProfileQuery.data;
  const isPending = isSelf ? selfProfileQuery.isPending : userProfileQuery.isPending;
  const isFetching = isSelf ? selfProfileQuery.isFetching : userProfileQuery.isFetching;
  const activeError = isSelf ? selfProfileQuery.error : userProfileQuery.error;
  const refetch = isSelf ? selfProfileQuery.refetch : userProfileQuery.refetch;
  const profileName = activeData?.name || 'Profil';
  const timelineEntries = useMemo(
    () => trimTimelineEntries(updateTimelineEntryDates(activeData?.stampings, unconfirmedDates)),
    [activeData?.stampings, unconfirmedDates]
  );
  const groupedTimeline = useMemo(
    () => groupTimelineEntriesByDay(timelineEntries),
    [timelineEntries]
  );
  const groupedDayKeys = useMemo(() => groupedTimeline.map((group) => group.dayKey), [groupedTimeline]);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [jumpHint, setJumpHint] = useState('');
  const [pendingJumpDayKey, setPendingJumpDayKey] = useState<string | null>(null);
  const [previewDayIndex, setPreviewDayIndex] = useState(1);
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [trackHeight, setTrackHeight] = useState(0);
  const [topControlsHeight, setTopControlsHeight] = useState(0);
  const [isFastScrollerVisible, setIsFastScrollerVisible] = useState(false);
  const [isThumbDragging, setIsThumbDragging] = useState(false);
  const [thumbRatioOverride, setThumbRatioOverride] = useState<number | null>(null);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const dayOffsetMapRef = useRef<Record<string, number>>({});
  const hideFastScrollerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [isRedating, setIsRedating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  // False as well while another page lies on top of the history.
  const isFocused = useIsFocused();
  const visible = useRef(true);
  React.useEffect(() => {
    visible.current = isFocused;
    return () => { visible.current = false; };
  }, [isFocused]);

  // Visits that wait for their upload are unknown to the server, just uploaded ones are missing in the loaded data.
  const pendingIds = useMemo(
    () => new Set([...offlineVisits, ...(uploadedVisits ?? [])].map((entry) => entry.id)),
    [offlineVisits, uploadedVisits]
  );
  const selectableIds = useMemo(
    () => timelineEntries.filter((visit) => !pendingIds.has(visit.id)).map((visit) => visit.id),
    [pendingIds, timelineEntries]
  );
  // A reload can remove selected visits, so only those still shown count.
  const selectedVisits = useMemo(
    () => timelineEntries.filter((visit) => selectedIds.has(visit.id) && !pendingIds.has(visit.id)),
    [pendingIds, selectedIds, timelineEntries]
  );
  // Follows every reload, so the open dialog never decides on outdated dates.
  const redatePlan = useMemo<RedatePlan | null>(
    () => isRedating && selectedVisits.length > 0
      ? { visits: toRedateVisits(selectedVisits), unvisitedCount: 0, repeatedCount: 0 }
      : null,
    [isRedating, selectedVisits]
  );
  const allSelected = selectableIds.length > 0 && selectedVisits.length === selectableIds.length;

  const startSelection = useCallback((visitId?: string) => {
    setSaveError('');
    setIsSelecting(true);
    setSelectedIds(new Set(visitId ? [visitId] : []));
    if (visitId) void triggerHaptic('selectionChange');
    if (Platform.OS !== 'web') {
      AccessibilityInfo.announceForAccessibility(`Auswahl gestartet. ${visitId ? '1 Besuch' : 'Kein Besuch'} ausgewählt.`);
    }
  }, []);

  const cancelSelection = useCallback(() => {
    setIsSelecting(false);
    setIsRedating(false);
    setSelectedIds(new Set());
    setSaveError('');
  }, []);

  /** Selects all given visits, or clears them when all of them are selected already. */
  const toggleVisits = useCallback((ids: readonly string[]) => {
    void triggerHaptic('selectionChange');
    setIsRedating(false);
    setSelectedIds((current) => {
      const next = new Set(current);
      const clear = ids.every((id) => current.has(id));
      for (const id of ids) {
        if (clear) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, []);
  const toggleVisit = useCallback((visitId: string) => toggleVisits([visitId]), [toggleVisits]);
  const openStamp = useCallback((stampId: string) => router.push(`/stamps/${stampId}` as never), [router]);

  React.useEffect(() => {
    // A page on top of the history handles "back" itself.
    if (!isSelecting || !isFocused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      cancelSelection();
      return true;
    });
    return () => subscription.remove();
  }, [cancelSelection, isFocused, isSelecting]);

  // Shows the new dates at once and takes them back when the server does not confirm.
  const saveRedate = async (day: Date) => {
    if (!redatePlan || isSaving || !canPerformWrites) return;
    const { visits } = redatePlan;
    const changes = redateVisits(visits, day);
    const changedIds = new Set(changes.map((change) => change.id));
    const previous = visits.filter((visit) => changedIds.has(visit.id));
    const previousSelection = selectedIds;
    const queryKey = queryKeys.profileOverview(claims?.sub);
    const showDates = (dates: RedatePlan['visits']) =>
      queryClient.setQueryData<ProfileOverviewData>(queryKey, (current) => {
        if (!current) return current;
        const stampings = updateTimelineEntryDates(current.stampings, dates);
        return { ...current, stampings, latestVisits: stampings.slice(0, 3) };
      });

    setIsRedating(false);
    if (changes.length === 0) return;
    setIsSaving(true);
    setUnconfirmedDates(changes);
    cancelSelection();
    setJumpHint('');
    try {
      // A reload that started earlier would bring the old dates back.
      await queryClient.cancelQueries({ queryKey });
      showDates(changes);
      void triggerHaptic('success');
      setSavedMessage(`${changes.length} ${changes.length === 1 ? 'Besuch' : 'Besuche'} auf den ${formatVisitDay(day)} umdatiert.`);
      await authorizedRequest((token) => updateStampingDates(token, changes));
      // Once more, in case a reload brought the old dates back meanwhile.
      showDates(changes);
    } catch (error) {
      showDates(previous);
      // The session ended: the app shows the login.
      if (error instanceof Error && error.name === 'UnauthorizedError') return;
      void triggerHaptic('error');
      const message = describeRedateError(error);
      setSavedMessage('');
      setSaveError(message);
      setIsSelecting(true);
      setSelectedIds((current) => current.size ? current : previousSelection);
      if (!visible.current) showMessage('Besuchsdatum ändern', message);
      else if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
    } finally {
      setUnconfirmedDates([]);
      setIsSaving(false);
    }
    // Also after a failure: a lost answer may hide a saved change.
    await invalidateVisitQueries(queryClient);
  };

  const dateRange = useMemo(() => {
    if (groupedDayKeys.length === 0) {
      return { min: undefined, max: undefined };
    }

    const parsedDates = groupedDayKeys
      .map((key) => dayKeyToDate(key))
      .filter((value): value is Date => value instanceof Date);

    if (parsedDates.length === 0) {
      return { min: undefined, max: undefined };
    }

    const sortedByTime = [...parsedDates].sort((a, b) => a.getTime() - b.getTime());
    return {
      min: sortedByTime[0],
      max: sortedByTime[sortedByTime.length - 1],
    };
  }, [groupedDayKeys]);

  const maxScrollY = Math.max(0, contentHeight - viewportHeight);
  // While selecting, the date scroller would cover the checkboxes on the right.
  const hasScrollableTimeline = !isSelecting && groupedTimeline.length > 0 && maxScrollY > 0;
  const previewRatio =
    groupedDayKeys.length > 1 ? (previewDayIndex - 1) / (groupedDayKeys.length - 1) : 0;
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
  const scrollerOpacity = isFastScrollerVisible || isThumbDragging ? 1 : 0;
  const fastScrollerTopInset = 14 + topControlsHeight;

  const formatPreviewLabel = useCallback((dayKey: string | null | undefined) => {
    if (!dayKey) {
      return '';
    }

    if (dayKey === 'without-date') {
      return 'Ohne Datum';
    }

    const date = dayKeyToDate(dayKey);
    return date ? formatJumpDate(date) : dayKey;
  }, []);
  const previewDayKey =
    groupedDayKeys.length > 0
      ? groupedDayKeys[Math.max(0, Math.min(groupedDayKeys.length - 1, previewDayIndex - 1))]
      : null;
  const previewLabel = formatPreviewLabel(previewDayKey);

  const clearFastScrollerHideTimeout = useCallback(() => {
    if (!hideFastScrollerTimeoutRef.current) {
      return;
    }

    clearTimeout(hideFastScrollerTimeoutRef.current);
    hideFastScrollerTimeoutRef.current = null;
  }, []);

  const showFastScroller = useCallback(() => {
    if (!hasScrollableTimeline) {
      return;
    }

    clearFastScrollerHideTimeout();
    setIsFastScrollerVisible(true);
  }, [clearFastScrollerHideTimeout, hasScrollableTimeline]);

  const scheduleFastScrollerHide = useCallback(() => {
    clearFastScrollerHideTimeout();
    hideFastScrollerTimeoutRef.current = setTimeout(() => {
      setIsFastScrollerVisible(false);
    }, FAST_SCROLLER_HIDE_DELAY_MS);
  }, [clearFastScrollerHideTimeout]);

  const scrollToDayKey = useCallback((dayKey: string, animated = true) => {
    const y = dayOffsetMapRef.current[dayKey];
    if (!Number.isFinite(y)) {
      return false;
    }

    scrollRef.current?.scrollTo({ y: Math.max(0, y - 6), animated });
    const nextDayIndex = groupedDayKeys.indexOf(dayKey);
    if (nextDayIndex >= 0) {
      const nextPreviewIndex = nextDayIndex + 1;
      setPreviewDayIndex((current) => (current === nextPreviewIndex ? current : nextPreviewIndex));
    }
    return true;
  }, [groupedDayKeys]);

  const updatePreviewFromOffset = useCallback(
    (offsetY: number) => {
      if (groupedDayKeys.length === 0) {
        setPreviewDayIndex(1);
        return;
      }

      const anchor = Math.max(0, offsetY + 12);
      let nextDayIndex = 0;
      let hasMeasuredOffsets = false;

      for (const [dayIndex, dayKey] of groupedDayKeys.entries()) {
        const y = dayOffsetMapRef.current[dayKey];
        if (!Number.isFinite(y)) {
          continue;
        }
        hasMeasuredOffsets = true;

        if (y <= anchor) {
          nextDayIndex = dayIndex;
          continue;
        }

        break;
      }

      if (!hasMeasuredOffsets && maxScrollY > 0) {
        const ratio = Math.max(0, Math.min(1, offsetY / maxScrollY));
        nextDayIndex = Math.min(groupedDayKeys.length - 1, Math.floor(ratio * groupedDayKeys.length));
      }

      const nextPreviewIndex = nextDayIndex + 1;
      setPreviewDayIndex((current) => (current === nextPreviewIndex ? current : nextPreviewIndex));
    },
    [groupedDayKeys, maxScrollY]
  );

  const updateScrollFromTouch = useCallback(
    (touchY: number) => {
      if (!hasScrollableTimeline || trackHeight <= 0 || groupedDayKeys.length === 0) {
        return;
      }

      const clampedTouchY = Math.max(0, Math.min(trackHeight, touchY));
      const ratio = clampedTouchY / trackHeight;
      const targetIndex = Math.max(
        0,
        Math.min(groupedDayKeys.length - 1, Math.round(ratio * (groupedDayKeys.length - 1)))
      );
      const targetDayKey = groupedDayKeys[targetIndex];

      if (targetDayKey && !scrollToDayKey(targetDayKey, false)) {
        scrollRef.current?.scrollTo({ y: maxScrollY * ratio, animated: false });
      }

      const nextPreviewIndex = targetIndex + 1;
      setPreviewDayIndex((current) => (current === nextPreviewIndex ? current : nextPreviewIndex));
      setThumbRatioOverride(ratio);
    },
    [groupedDayKeys, hasScrollableTimeline, maxScrollY, scrollToDayKey, trackHeight]
  );

  const fastScrollerDragStart = useRef({ touchY: 0, dy: 0 });

  const fastScrollerPanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) =>
          hasScrollableTimeline &&
          (Platform.OS === 'android'
            ? Math.abs(gestureState.dy) > 6 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx)
            : Math.abs(gestureState.dy) > 1 || Math.abs(gestureState.dx) > 1),
        onPanResponderGrant: (event, gestureState) => {
          if (!hasScrollableTimeline) {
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
        // Wait for a vertical drag on Android so a back swipe cannot jump the timeline on touch-down.
        onStartShouldSetPanResponder: () => hasScrollableTimeline && Platform.OS !== 'android',
      }),
    [hasScrollableTimeline, scheduleFastScrollerHide, showFastScroller, updateScrollFromTouch]
  );

  const jumpToDate = useCallback(
    (nextDate: Date) => {
      if (groupedDayKeys.length === 0) {
        setJumpHint('Keine Besuche vorhanden.');
        return;
      }

      const requestedDayKey = toDayKey(nextDate);
      const exactMatch = groupedDayKeys.includes(requestedDayKey) ? requestedDayKey : null;
      const targetDayKey = exactMatch || findClosestDayKey(nextDate, groupedDayKeys);
      if (!targetDayKey) {
        setJumpHint('Kein passender Eintrag gefunden.');
        return;
      }

      if (!scrollToDayKey(targetDayKey)) {
        setPendingJumpDayKey(targetDayKey);
      }

      if (targetDayKey === requestedDayKey) {
        setJumpHint(`Gesprungen zu ${formatJumpDate(nextDate)}.`);
      } else {
        const resolvedDate = dayKeyToDate(targetDayKey);
        setJumpHint(
          `Kein Eintrag am ${formatJumpDate(nextDate)}. Gesprungen zu ${
            resolvedDate ? formatJumpDate(resolvedDate) : targetDayKey
          }.`
        );
      }
    },
    [groupedDayKeys, scrollToDayKey]
  );

  const handleDateChange = useCallback(
    (event: DateTimePickerEvent, value?: Date) => {
      if (Platform.OS === 'android') {
        setShowDatePicker(false);
      }

      if (event.type === 'dismissed' || !value) {
        return;
      }

      setSelectedDate(value);
      jumpToDate(value);
    },
    [jumpToDate]
  );

  React.useEffect(() => {
    return () => {
      clearFastScrollerHideTimeout();
    };
  }, [clearFastScrollerHideTimeout]);

  React.useEffect(() => {
    if (groupedDayKeys.length === 0) {
      setPreviewDayIndex(1);
      return;
    }

    setPreviewDayIndex((current) => Math.max(1, Math.min(groupedDayKeys.length, current)));
  }, [groupedDayKeys.length]);

  React.useEffect(() => {
    if (hasScrollableTimeline) {
      return;
    }

    clearFastScrollerHideTimeout();
    setIsFastScrollerVisible(false);
    setIsThumbDragging(false);
    setThumbRatioOverride(null);
  }, [clearFastScrollerHideTimeout, hasScrollableTimeline]);

  const renderDayHeader = useCallback((group: TimelineDayGroup) => {
    const count = `${group.items.length} ${group.items.length === 1 ? 'Besuch' : 'Besuche'}`;
    const label = <Text style={styles.dayLabel}>{group.title} {'\u2022'} {count}</Text>;
    if (!isSelecting) return <View style={styles.dayHeader}>{label}</View>;
    const ids = group.items.filter((visit) => !pendingIds.has(visit.id)).map((visit) => visit.id);
    const selectedCount = ids.filter((id) => selectedIds.has(id)).length;
    const checked = selectedCount === 0 ? false : selectedCount === ids.length ? true : 'mixed';
    return (
      <Pressable
        accessibilityLabel={`Ganzer Tag: ${group.title}, ${count}`}
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: ids.length === 0 }}
        aria-checked={checked}
        disabled={ids.length === 0}
        onPress={() => toggleVisits(ids)}
        style={({ pressed }) => [styles.dayHeader, pressed && styles.pressed]}
        testID={`timeline-day-${group.dayKey}`}>
        {label}
        <IconSwap
          color={colors.ink(checked ? '#2e6b4b' : '#778277')}
          name={checked === true ? 'check-square' : checked ? 'minus-square' : 'square'}
          size={24}
        />
      </Pressable>
    );
  }, [colors, isSelecting, pendingIds, selectedIds, styles, toggleVisits]);

  // Scrolling updates the date preview; keep the day rows out of those re-renders.
  const timelineDays = useMemo(
    () =>
      groupedTimeline.map((group) => (
        <View
          key={group.dayKey}
          onLayout={(event) => {
            dayOffsetMapRef.current[group.dayKey] = event.nativeEvent.layout.y;
            if (pendingJumpDayKey === group.dayKey && scrollToDayKey(group.dayKey)) {
              setPendingJumpDayKey(null);
            }
          }}
          style={styles.daySection}>
          {renderDayHeader(group)}
          {group.items.map((visit) => (
            <TimelineVisitRow
              key={visit.id}
              accessToken={accessToken}
              imageUrl={visit.heroImageUrl ? offlineUri(visit.heroImageUrl) ?? visit.heroImageUrl : undefined}
              onLongPress={isSelf ? startSelection : undefined}
              onOpen={openStamp}
              onToggle={toggleVisit}
              pendingSync={pendingIds.has(visit.id)}
              selected={isSelecting && selectedIds.has(visit.id)}
              selecting={isSelecting}
              visit={visit}
            />
          ))}
        </View>
      )),
    [accessToken, groupedTimeline, isSelecting, isSelf, offlineUri, openStamp, pendingIds, pendingJumpDayKey, renderDayHeader, scrollToDayKey, selectedIds, startSelection, styles, toggleVisit]
  );

  if (!requestedUserId) {
    return (
      <ProfileErrorState
        body="Keine Benutzer-ID übergeben."
        title="Besuche konnten nicht geladen werden"
      />
    );
  }

  if (isPending && !activeData) {
    return <ProfileLoadingState label="Besuche werden geladen…" />;
  }

  if (!activeData) {
    return (
      <ProfileErrorState
        body={activeError?.message || 'Keine Daten verfügbar.'}
        title="Besuche konnten nicht geladen werden"
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <BuddyBackdrop />
      <StampingSuccessToast
        durationMs={4000}
        message={savedMessage}
        onHide={() => setSavedMessage('')}
        topOffset={insets.top + 10}
        visible={Boolean(savedMessage)}
      />
      {redatePlan ? (
        <RedateVisitsDialog
          disabled={!canPerformWrites || isSaving}
          onCancel={() => setIsRedating(false)}
          onSave={(day) => { void saveRedate(day); }}
          plan={redatePlan}
        />
      ) : null}
      <View style={styles.timelineContainer}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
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
            if (!isThumbDragging) {
              scheduleFastScrollerHide();
            }
          }}
          onScroll={({ nativeEvent }) => {
            const nextY = Math.max(0, nativeEvent.contentOffset.y);
            if (!isThumbDragging) {
              updatePreviewFromOffset(nextY);
            }
          }}
          onScrollBeginDrag={() => {
            showFastScroller();
          }}
          onScrollEndDrag={() => {
            if (!isThumbDragging) {
              scheduleFastScrollerHide();
            }
          }}
          refreshControl={
            <RefreshControl
              onRefresh={() => {
                void refetch();
              }}
              refreshing={isFetching && !isPending}
              tintColor={colors.ink('#2e6b4b')}
            />
          }
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}>
          <View
            onLayout={(event) => {
              const nextHeight = event.nativeEvent.layout.height;
              setTopControlsHeight((current) => (Math.abs(current - nextHeight) < 0.5 ? current : nextHeight));
            }}
            style={styles.topControlsWrap}>
            <View style={[styles.headerCard, fontScale >= 1.4 && styles.headerCardLargeText]}>
              <BackButton onPress={() => router.back()} />
              <View style={styles.headerBody}>
                <Text style={styles.title}>Besuchsverlauf</Text>
                <Text style={styles.subtitle}>{profileName} • Alle Besuche</Text>
              </View>
              {isSelf && !isSelecting && selectableIds.length > 0 ? (
                <PageButton
                  accessibilityLabel="Besuche auswählen"
                  label="Auswählen"
                  onPress={() => startSelection()}
                  style={styles.selectButton}
                  variant="secondary"
                />
              ) : null}
            </View>

            {/* Same height in both modes, so the visits stay in place when a long press starts the selection. */}
            {isSelf && isSelecting ? (
              <BadgeButton onPress={() => toggleVisits(selectableIds)} secondary>
                {allSelected ? 'Alle abwählen' : 'Alle auswählen'}
              </BadgeButton>
            ) : isSelf ? (
              <BadgeButton onPress={() => router.push('/profile/badges')}>
                Alle Abzeichen entdecken
              </BadgeButton>
            ) : null}
            <View style={styles.jumpCard}>
              <Text style={styles.jumpTitle}>Zu einem Datum springen</Text>
              <Pressable
                accessibilityLabel={`Zu einem Datum springen: ${formatJumpDate(selectedDate)}`}
                accessibilityRole="button"
                accessibilityState={{ disabled: groupedTimeline.length === 0, expanded: showDatePicker }}
                disabled={groupedTimeline.length === 0}
                onPress={() => setShowDatePicker((current) => !current)}
                style={({ pressed }) => [
                  styles.jumpButton,
                  groupedTimeline.length === 0 && styles.jumpButtonDisabled,
                  pressed && groupedTimeline.length > 0 && styles.pressed,
                ]}>
                <View style={styles.jumpButtonContent}>
                  <Feather color={colors.ink('#2e6b4b')} name="calendar" size={15} />
                  <Text style={styles.jumpButtonLabel}>{formatJumpDate(selectedDate)}</Text>
                </View>
                <IconSwap color={colors.ink('#2e6b4b')} name={showDatePicker ? 'chevron-up' : 'chevron-down'} size={16} />
              </Pressable>
              {showDatePicker ? (
                <DateTimePicker
                  display={Platform.OS === 'ios' ? 'inline' : 'default'}
                  maximumDate={dateRange.max}
                  minimumDate={dateRange.min}
                  mode="date"
                  onChange={handleDateChange}
                  value={selectedDate}
                />
              ) : null}
              {jumpHint ? <Text style={styles.jumpHint}>{jumpHint}</Text> : null}
            </View>
          </View>

          {groupedTimeline.length > 0 ? (
            timelineDays
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>Noch keine Besuche gespeichert.</Text>
            </View>
          )}
        </ScrollView>
        {hasScrollableTimeline ? (
          <View pointerEvents="box-none" style={[styles.fastScrollerOverlay, { top: fastScrollerTopInset }]}>
            <View pointerEvents="box-none" style={styles.fastScrollerRail}>
              <View
                onLayout={(event) => {
                  setTrackHeight(event.nativeEvent.layout.height);
                }}
                pointerEvents="none"
                style={[styles.fastScrollerTrack, { opacity: scrollerOpacity }]}>
                <View style={[styles.fastScrollerThumb, { height: thumbHeight, top: thumbTop }]} />
              </View>
              {scrollerOpacity > 0 ? (
                <View pointerEvents="none" style={[styles.fastScrollerPreview, { top: previewTop }]}>
                  <Text numberOfLines={1} style={styles.fastScrollerPreviewText}>
                    {previewLabel}
                  </Text>
                </View>
              ) : null}
              <View {...fastScrollerPanResponder.panHandlers} style={styles.fastScrollerTouchArea} />
            </View>
          </View>
        ) : null}
      </View>
      {isSelecting ? (
        <View style={styles.selectionBar} testID="timeline-selection-bar">
          <View style={styles.selectionBarInner}>
            <View style={styles.selectionTitleRow}>
              <Text accessibilityLiveRegion="polite" style={styles.selectionCount}>{selectedVisits.length} ausgewählt</Text>
              <PageButton accessibilityLabel="Auswahl abbrechen" label="Abbrechen" onPress={cancelSelection} variant="secondary" />
            </View>
            {saveError ? <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.selectionError}>{saveError}</Text> : null}
            {!canPerformWrites ? (
              <Text style={styles.selectionHint}>Das Datum lässt sich nur mit Internetverbindung ändern.</Text>
            ) : null}
            <PageButton
              accessibilityLabel={`${isSaving ? 'Wird gespeichert' : 'Datum ändern'}, ${selectedVisits.length} ausgewählt`}
              disabled={selectedVisits.length === 0 || !canPerformWrites || isSaving}
              icon="calendar"
              label={isSaving ? 'Wird gespeichert…' : 'Datum ändern'}
              onPress={() => setIsRedating(true)}
            />
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.fill('#f2efe8'),
  },
  timelineContainer: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
    paddingBottom: 120,
  },
  topControlsWrap: {
    gap: 12,
  },
  headerCard: {
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  headerCardLargeText: {
    flexWrap: 'wrap',
  },
  selectButton: {
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 14,
  },
  headerBody: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 120,
    gap: 2,
  },
  title: {
    color: colors.ink('#1e2a1e'),
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.ink('#4d6d56'),
    fontSize: 12,
    lineHeight: 16,
  },
  jumpCard: {
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  jumpTitle: {
    color: colors.ink('#1e2a1e'),
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
  },
  jumpButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.fill('#f0e9dd'),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  jumpButtonDisabled: {
    opacity: 0.65,
  },
  jumpButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  jumpButtonLabel: {
    color: colors.ink('#2e6b4b'),
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
  },
  jumpHint: {
    color: colors.ink('#4d6d56'),
    fontSize: 12,
    lineHeight: 16,
  },
  daySection: {
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  // 48 high to tap, without moving the visits below compared to the plain label.
  dayHeader: {
    minHeight: 48,
    marginTop: -12,
    marginBottom: -8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 2,
    // In line with the checkboxes of the rows.
    paddingRight: 10,
  },
  dayLabel: {
    flex: 1,
    color: colors.ink('#4d6d56'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  selectionBar: {
    backgroundColor: colors.fill('#f3efe6'),
    borderTopWidth: 1,
    borderTopColor: colors.buddy.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  selectionBarInner: {
    width: '100%',
    maxWidth: Layout.contentWidth,
    alignSelf: 'center',
    gap: 10,
  },
  selectionTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectionCount: {
    color: colors.buddy.titleText,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
  },
  selectionError: {
    color: colors.buddy.error,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
  },
  selectionHint: {
    color: colors.buddy.hint,
    fontSize: 13,
    lineHeight: 20,
  },
  emptyCard: {
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  emptyText: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  fastScrollerOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 18,
    width: 118,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  fastScrollerRail: {
    width: 118,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  fastScrollerTrack: {
    width: 4,
    height: '100%',
    marginRight: 18,
    borderRadius: 999,
    backgroundColor: colors.fill('rgba(46, 107, 75, 0.2)'),
  },
  fastScrollerThumb: {
    position: 'absolute',
    left: -4,
    width: 12,
    borderRadius: 999,
    backgroundColor: colors.fill('#2e6b4b'),
  },
  fastScrollerTouchArea: {
    position: 'absolute',
    top: 0,
    // Keep the outermost 4 px free for edge gestures.
    right: 4,
    bottom: 0,
    width: 38,
  },
  fastScrollerPreview: {
    position: 'absolute',
    right: 34,
    minWidth: 140,
    height: FAST_SCROLLER_PREVIEW_HEIGHT,
    borderRadius: 11,
    backgroundColor: 'rgba(30, 42, 30, 0.92)',
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fastScrollerPreviewText: {
    color: OnImage,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.84,
  },
}));

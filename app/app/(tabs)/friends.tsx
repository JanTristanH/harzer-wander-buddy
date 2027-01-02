import { showMessage } from '@/lib/confirm-action';
import { filterChip, filterChipLabel, tabTitle } from '@/constants/text-styles';
import { useDuoTabs, useTabEdges } from '@/hooks/use-duo-tabs';
import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useScrollToTop } from 'expo-router/react-navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  Share,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { type SharedValue } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from '@/components/safe-area';

import { EmptyState } from '@/components/empty-state';
import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { FriendsList } from '@/components/friends-list';
import { CompanionBookletCard } from '@/components/more-booklets-entry';
import { SkeletonBlock, SkeletonCircle } from '@/components/skeleton';
import { StampingSuccessToast } from '@/components/stamping-success-toast';
import { FriendSearchModal } from '@/components/friend-search-modal';
import { useFriendSearch } from '@/lib/use-friend-search';
import { BuddyBackdrop } from '@/components/page-shell';
import { SwipePagerPages, usePagerChipStyles, useSwipePager } from '@/components/swipe-pager';
import { AppColors, Fonts, Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { acceptPendingFriendshipRequest } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useRequireSignInAction } from '@/lib/auth-actions';
import {
  isNetworkUnavailableError,
  OFFLINE_REFRESH_MESSAGE,
  requireOnlineForWrite,
} from '@/lib/offline-write';
import { getFloatingActionBottomOffset } from '@/lib/tab-bar-layout';
import { queryKeys, useFriendsOverviewQuery } from '@/lib/queries';
import { friendProgressText } from '@/lib/stamp-progress';

const FILTERS = ['friends', 'requests', 'sent'] as const;
type FriendFilter = (typeof FILTERS)[number];

const FILTER_LABELS: Record<FriendFilter, string> = {
  friends: 'Meine Freunde',
  requests: 'Anfragen',
  sent: 'Gesendet',
};
const appInviteUrl = 'https://app.harzer-wander-buddy.de/app/pbc/einladung/';

function FriendFilterChip({
  active,
  index,
  label,
  onPress,
  position,
}: {
  active: boolean;
  index: number;
  label: string;
  onPress: () => void;
  position: SharedValue<number>;
}) {
  const colors = useTheme();
  const styles = useStyles();
  // The green fill follows the finger, so the active tab moves with the swipe.
  const { fill, label: text } = usePagerChipStyles(position, index, {
    active: colors.app.background,
    inactive: colors.app.text,
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => pressed && styles.pressed}>
      <View style={styles.filterChip}>
        <Animated.View pointerEvents="none" style={[styles.filterChipFill, fill]} />
        <Animated.Text style={[styles.filterChipLabel, active && styles.filterChipLabelActive, text]}>
          {label}
        </Animated.Text>
      </View>
    </Pressable>
  );
}

export default function FriendsScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);
  const router = useRouter();
  const duoTabs = useDuoTabs();
  const tabEdges = useTabEdges();
  const insets = useSafeAreaInsets();
  const requireSignIn = useRequireSignInAction();
  const { accessToken, canPerformWrites, isAuthenticated, isOffline, logout } = useAuth();
  const claims = useIdTokenClaims<{ sub?: string }>();
  const queryClient = useQueryClient();
  const [activeFilter, setActiveFilter] = useState<FriendFilter>('friends');
  const [acceptingPendingRequestId, setAcceptingPendingRequestId] = useState<string | null>(null);
  const [acceptedRequest, setAcceptedRequest] = useState<{ id: string; name: string } | null>(null);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const { data, error, isFetching, isPending, refetch } = useFriendsOverviewQuery();
  const friendSearch = useFriendSearch(data, (userId) => {
    friendSearch.closeSearchModal();
    requestAnimationFrame(() => router.push(`/profile/${encodeURIComponent(userId)}` as never));
  });
  const { setIsSearchModalVisible } = friendSearch;
  const isRefreshing = isFetching && !isPending;
  const blockingError = !data ? error : null;
  const floatingActionBottom = getFloatingActionBottomOffset(insets.bottom, duoTabs);

  const activeIndex = FILTERS.indexOf(activeFilter);
  const filterScrollRef = useRef<ScrollViewInstance>(null);
  // Swiping can reach a filter whose chip is still outside the screen.
  useEffect(() => {
    if (activeIndex === 0) filterScrollRef.current?.scrollTo({ x: 0 });
    else if (activeIndex === FILTERS.length - 1) filterScrollRef.current?.scrollToEnd();
  }, [activeIndex]);
  const pager = useSwipePager({
    count: FILTERS.length,
    index: activeIndex,
    onIndexChange: (index) => {
      setActiveFilter(FILTERS[index]);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    },
    testID: 'friends-tab-swipe',
  });
  // Scrolling the filters must not turn the page below them.
  const filterGesture = Gesture.Native().blocksExternalGesture(pager.gesture);

  const requestsLabel = `Anfragen (${data?.incomingRequestCount ?? 0})`;
  const sentLabel = `Gesendet${data && data.outgoingRequestCount > 0 ? ` (${data.outgoingRequestCount})` : ''}`;

  const handleAcceptRequest = useCallback(
    async (pendingRequestId: string, name: string) => {
      if (!isAuthenticated) {
        requireSignIn('Melde dich an, um Freundschaftsanfragen zu verwalten.');
        return;
      }

      if (!accessToken) {
        return;
      }

      try {
        requireOnlineForWrite(canPerformWrites);
        setAcceptingPendingRequestId(pendingRequestId);
        await acceptPendingFriendshipRequest(accessToken, pendingRequestId);
        setAcceptedRequest({ id: pendingRequestId, name });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.friendsOverview(claims?.sub) }),
          queryClient.invalidateQueries({ queryKey: queryKeys.profileOverview(claims?.sub) }),
        ]);
      } catch (nextError) {
        if (isNetworkUnavailableError(nextError)) {
          showMessage('Offline', nextError.message);
          return;
        }

        if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
          await logout();
          return;
        }

        showMessage(
          'Anfrage konnte nicht bestätigt werden',
          nextError instanceof Error ? nextError.message : 'Unknown error'
        );
      } finally {
        setAcceptingPendingRequestId(null);
      }
    },
    [accessToken, canPerformWrites, claims?.sub, isAuthenticated, logout, queryClient, requireSignIn]
  );

  const handleInviteFriends = useCallback(async () => {
    try {
      await Share.share({
        message: `Komm mit in den Harz! Lass uns gemeinsam Stempel für die Harzer Wandernadel sammeln.\n${appInviteUrl}`,
        title: 'Komm mit in den Harz! | Harzer Wanderbuddy',
        url: appInviteUrl,
      });
    } catch (nextError) {
      showMessage(
        'Teilen nicht möglich',
        nextError instanceof Error ? nextError.message : 'Unknown error'
      );
    }
  }, []);

  if (!isAuthenticated) {
    return (
      <SignInRequiredScreen
        body="Melde dich an, um Freunde zu suchen, Anfragen zu senden und gemeinsamen Fortschritt zu sehen."
        onSignIn={() => router.push('/login' as never)}
        title="Freunde sind mit Konto verfügbar"
      />
    );
  }

  return (
    <GestureDetector gesture={pager.gesture} touchAction="pan-y">
      <SafeAreaView edges={tabEdges ?? ['top']} style={styles.safeArea}>
        <BuddyBackdrop />
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              onRefresh={() => {
                void (async () => {
                  setIsPullRefreshing(true);
                  try {
                    if (isOffline) {
                      showMessage('Offline', OFFLINE_REFRESH_MESSAGE);
                      return;
                    }
                    await refetch();
                  } finally {
                    setIsPullRefreshing(false);
                  }
                })();
              }}
              refreshing={isPullRefreshing}
              tintColor={colors.app.primary}
            />
          }
          showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>Freunde</Text>

          <GestureDetector gesture={filterGesture}>
            <ScrollView
              contentContainerStyle={styles.filterRow}
              horizontal
              ref={filterScrollRef}
              showsHorizontalScrollIndicator={false}
              style={styles.filterScroll}
              testID="friends-filter-scroll">
              {FILTERS.map((filter, index) => (
                <FriendFilterChip
                  key={filter}
                  active={activeFilter === filter}
                  index={index}
                  label={filter === 'requests' ? requestsLabel : filter === 'sent' ? sentLabel : FILTER_LABELS[filter]}
                  onPress={() => pager.goTo(index)}
                  position={pager.position}
                />
              ))}
            </ScrollView>
          </GestureDetector>

          {isRefreshing ? <Text style={styles.refreshHint}>Aktualisiere Daten im Hintergrund...</Text> : null}

          {isPending && !data ? (
            <View style={styles.loadingShell}>
              <View style={styles.loadingCardsColumn}>
                <View style={styles.loadingFriendCard}>
                  <SkeletonCircle size={44} tone="muted" />
                  <View style={styles.loadingFriendCopy}>
                    <SkeletonBlock height={16} radius={8} tone="strong" width="58%" />
                    <SkeletonBlock height={12} radius={6} width="44%" />
                  </View>
                </View>
                <View style={styles.loadingFriendCard}>
                  <SkeletonCircle size={44} tone="muted" />
                  <View style={styles.loadingFriendCopy}>
                    <SkeletonBlock height={16} radius={8} tone="strong" width="52%" />
                    <SkeletonBlock height={12} radius={6} width="38%" />
                  </View>
                </View>
                <View style={styles.loadingFriendCard}>
                  <SkeletonCircle size={44} tone="muted" />
                  <View style={styles.loadingFriendCopy}>
                    <SkeletonBlock height={16} radius={8} tone="strong" width="62%" />
                    <SkeletonBlock height={12} radius={6} width="41%" />
                  </View>
                </View>
              </View>

              <Text style={styles.helperText}>Freunde werden geladen...</Text>
            </View>
          ) : null}

          {!isPending && blockingError ? (
            <EmptyState title="Freunde konnten nicht geladen werden" body={blockingError.message} />
          ) : null}

          {!isPending && !blockingError ? (
            <SwipePagerPages
              index={activeIndex}
              pageStyle={styles.pagerPage}
              position={pager.position}
              style={styles.pager}
              width={pager.width}
              pages={[
                <React.Fragment key="friends">
                  {data && data.friends.length > 0 ? (
                    <FriendsList
                      items={data.friends.map((friend) => ({
                        id: friend.id,
                        image: friend.picture,
                        name: friend.name,
                        onPress: () => router.push(`/profile/${encodeURIComponent(friend.id)}` as never),
                        subtitle: friendProgressText(friend),
                      }))}
                    />
                  ) : (
                    <EmptyState
                      title="Noch keine Freunde"
                      body="Sobald du Freunde verbunden hast, erscheinen sie hier mit ihrem Fortschritt."
                      ctaLabel="Freunde hinzufügen"
                      image="waitingOnBench"
                      onCtaPress={() => setIsSearchModalVisible(true)}
                    />
                  )}
                  <CompanionBookletCard />
                </React.Fragment>,
                data && data.incomingRequests.length > 0 ? (
                  <FriendsList
                    items={data.incomingRequests.map((request) => ({
                      id: request.id,
                      image: request.picture,
                      name: request.name,
                      onPress: () => router.push(`/profile/${encodeURIComponent(request.userId)}` as never),
                      subtitle: 'Möchte mit dir wandern',
                      actionLabel: acceptingPendingRequestId === request.pendingRequestId ? '...' : 'Annehmen',
                      actionDisabled:
                        acceptingPendingRequestId === request.pendingRequestId || !canPerformWrites,
                      onActionPress: () => void handleAcceptRequest(request.pendingRequestId, request.name),
                    }))}
                  />
                ) : (
                  <EmptyState
                    title="Keine offenen Anfragen"
                    body="Zurzeit liegen keine eingehenden Freundschaftsanfragen vor. Lade Freunde ein und startet gemeinsam."
                    ctaLabel="Freunde einladen"
                    ctaIconName="share-2"
                    image="checkingEmptyMail"
                    onCtaPress={() => void handleInviteFriends()}
                  />
                ),
                data && data.outgoingRequests.length > 0 ? (
                  <FriendsList
                    items={friendSearch.sentRequestItems}
                  />
                ) : (
                  <EmptyState
                    title="Nichts ausstehend"
                    body="Du hast aktuell keine gesendeten Freundschaftsanfragen."
                    image="onBenchWithLetter"
                  />
                ),
              ]}
            />
          ) : null}
        </ScrollView>

        {!(activeFilter === 'friends' && data && data.friends.length === 0) ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center', bottom: 0 }}>
      <Pressable
          accessibilityLabel="Freunde suchen"
                  accessibilityRole="button"
          disabled={!canPerformWrites}
          onPress={() => setIsSearchModalVisible(true)}
          style={({ pressed }) => [
            styles.searchButton,
            { bottom: floatingActionBottom },
            !canPerformWrites && styles.searchButtonDisabled,
            pressed && styles.pressed,
          ]}>
          <Feather color={colors.app.background} name="search" size={24} />
        </Pressable>
        </View>
      ) : null}

        {acceptedRequest ? (
          <StampingSuccessToast
            key={acceptedRequest.id}
            message={`Anfrage von ${acceptedRequest.name} angenommen.`}
            onHide={() => setAcceptedRequest(null)}
            topOffset={10}
            visible
          />
        ) : null}
        <FriendSearchModal search={friendSearch} />
      </SafeAreaView>
    </GestureDetector>
  );
}

const useStyles = themedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.app.background,
  },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 160,
  },
  title: { ...tabTitle(colors), marginBottom: 12 },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
  },
  // Reaches the screen edges, so chips that do not fit visibly continue there.
  filterScroll: { flexGrow: 0, marginBottom: 24, marginHorizontal: -20 },
  pager: {
    // Pages span the full content width including its gutters and are clipped at its edges.
    marginHorizontal: -20,
    marginBottom: -24,
  },
  pagerPage: {
    // Room for the card shadows inside the clipped area.
    paddingBottom: 24,
    paddingHorizontal: 20,
  },
  filterChip: { ...filterChip(colors), overflow: 'hidden' },
  filterChipFill: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.app.primary,
  },
  filterChipLabel: filterChipLabel(colors),
  filterChipLabelActive: {
    color: colors.app.background,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 64,
  },
  loadingShell: {
    gap: 14,
    paddingTop: 12,
  },
  loadingCardsColumn: {
    gap: 16,
  },
  loadingFriendCard: {
    alignItems: 'center',
    backgroundColor: colors.app.surface,
    borderRadius: 18,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3,
  },
  loadingFriendCopy: {
    flex: 1,
    gap: 8,
  },
  helperText: {
    color: colors.app.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 12,
  },
  refreshHint: {
    color: colors.app.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  inlineActionButtonDisabled: {
    opacity: 0.7,
  },
  searchButton: {
    alignItems: 'center',
    backgroundColor: colors.app.primary,
    borderRadius: 18,
    height: 52,
    justifyContent: 'center',
    position: 'absolute',
    right: 20,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    width: 52,
  },
  searchButtonDisabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.88,
  },
}));

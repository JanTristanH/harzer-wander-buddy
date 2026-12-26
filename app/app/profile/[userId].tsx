import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from 'react-native';

import {
  ProfileErrorState,
  ProfileLoadingState,
  ProfileView,
  type ProfileViewModel,
} from '@/components/profile-view';
import {
  acceptPendingFriendshipRequest,
  createFriendRequest,
  removeFriendship,
  updateFriendshipPermission,
} from '@/lib/api';
import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { DetailOverflowMenu } from '@/components/detail-overflow-menu';
import { useAdminAccess, useAuth, useIdTokenClaims } from '@/lib/auth';
import { useHikingGroup } from '@/lib/hiking-group';
import {
  isNetworkUnavailableError,
  OFFLINE_REFRESH_MESSAGE,
  requireOnlineForWrite,
} from '@/lib/offline-write';
import { buildTimelinePreview } from '@/lib/profile-timeline';
import { queryKeys, useStampBookletsQuery, useUserProfileOverviewQuery } from '@/lib/queries';

type ComparisonFilter = 'visited' | 'shared' | 'friendOnly' | 'meOnly' | 'neither';

export default function FriendProfileScreen() {
  const { isAdmin, isResolved } = useAdminAccess();
  const router = useRouter();
  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/friends');
  }, [router]);
  const params = useLocalSearchParams<{ userId?: string | string[] }>();
  const userIdParam = Array.isArray(params.userId) ? params.userId[0] : params.userId;
  const userId = userIdParam ? decodeURIComponent(userIdParam) : '';
  const { accessToken, canPerformWrites, isAuthenticated, isLoading, isOffline, logout } = useAuth();
  const { addFriend, removeFriend, selectedFriendIds } = useHikingGroup();
  const claims = useIdTokenClaims<{ sub?: string }>();
  const queryClient = useQueryClient();
  const [activeFilter, setActiveFilter] = useState<ComparisonFilter>('visited');
  const [isMutating, setIsMutating] = useState(false);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const { data, error, isFetching, isPending, isPlaceholderData, refetch } =
    useUserProfileOverviewQuery(userId);
  const { data: booklets } = useStampBookletsQuery(userId, data?.relationship === 'friend');
  const blockingError = !data ? error : null;

  useEffect(() => {
    if (data?.relationship === 'self') {
      router.replace('/own-profile' as never);
    }
  }, [data?.relationship, router]);

  const handleMutationError = useCallback(
    async (nextError: unknown, title: string) => {
      if (isNetworkUnavailableError(nextError)) {
        Alert.alert('Offline', nextError.message);
        return;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return;
      }

      Alert.alert(title, nextError instanceof Error ? nextError.message : 'Unknown error');
    },
    [logout]
  );

  const invalidateRelationshipQueries = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.friendsOverview(claims?.sub) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.profileOverview(claims?.sub) }),
    ]);
  }, [claims?.sub, queryClient]);

  const viewModel = useMemo<ProfileViewModel | null>(() => {
    if (!data) {
      return null;
    }

    const comparisonTotalCount = data.stampComparisons.length;
    const comparisonVisitedCount = data.stampComparisons.reduce(
      (count, item) => count + (item.userVisited ? 1 : 0),
      0
    );
    const comparisonSharedCount = data.stampComparisons.reduce(
      (count, item) => count + (item.meVisited && item.userVisited ? 1 : 0),
      0
    );
    const comparisonBuckets = {
      shared: comparisonSharedCount,
      friendOnly: data.stampComparisons.filter((item) => !item.meVisited && item.userVisited).length,
      meOnly: data.stampComparisons.filter((item) => item.meVisited && !item.userVisited).length,
      neither: data.stampComparisons.filter((item) => !item.meVisited && !item.userVisited).length,
    };
    const visitedCount = comparisonTotalCount > 0 ? comparisonVisitedCount : data.visitedCount;
    const completionPercent =
      comparisonTotalCount > 0 ? Math.round((comparisonVisitedCount / comparisonTotalCount) * 100) : data.completionPercent;
    const sharedVisitedCount = comparisonTotalCount > 0 ? comparisonSharedCount : data.sharedVisitedCount;
    const stampBuckets = comparisonTotalCount > 0 ? comparisonBuckets : data.stampBuckets;

    const filteredStamps = data.stampComparisons.filter((item) => {
      if (activeFilter === 'visited') {
        return item.userVisited;
      }

      if (activeFilter === 'shared') {
        return item.meVisited && item.userVisited;
      }

      if (activeFilter === 'friendOnly') {
        return !item.meVisited && item.userVisited;
      }

      if (activeFilter === 'meOnly') {
        return item.meVisited && !item.userVisited;
      }

      return !item.meVisited && !item.userVisited;
    });

    const firstName = data.name.split(' ')[0] || data.name;
    // The backend shares visits only between mutual friends (admins keep operator access).
    const visitsHidden = data.relationship !== 'friend' && !isAdmin;
    const timelinePreview = buildTimelinePreview(data.stampings ?? []);
    const subtitleBase = data.collectorSinceYear
      ? `Wandert seit ${data.collectorSinceYear}`
      : 'Harz Wanderbuddy';
    const subtitleSuffix =
      data.relationship === 'friend'
        ? 'Freund'
        : data.relationship === 'incoming_request'
          ? 'Anfrage erhalten'
          : data.relationship === 'outgoing_request'
            ? 'Anfrage gesendet'
            : 'Noch nicht verbunden';

    return {
      mode: 'user',
      footerButtons: [{ key: 'report-block', label: 'Melden oder blockieren', onPress: () => router.push(`/community-safety?userId=${encodeURIComponent(userId)}` as never) }],
      name: data.name,
      visitsHiddenText: visitsHidden ? 'Besuche sind nur für Freunde sichtbar.' : undefined,
      badgeUserId: data.userId,
      subtitle: `${subtitleBase} • ${subtitleSuffix}`,
      headerAction: {
        type: 'back',
        onPress: goBack,
      },
      avatarColor: '#dde9df',
      avatarImage: data.picture,
      stats: [
        { label: 'Besucht', value: String(visitedCount) },
        { label: 'Abschluss', value: `${completionPercent}%` },
        { label: 'Gemeinsam', value: String(sharedVisitedCount) },
      ],
      actionCard:
        data.relationship === 'friend'
          ? {
              type: 'friendship',
              toggleLabel: 'Darf für mich stempeln',
              value: data.isAllowedToStampForMe,
              busy: isMutating || !canPerformWrites,
              groupLabel: selectedFriendIds.includes(data.userId)
                ? 'Aus Gruppe entfernen'
                : 'Zur Gruppe hinzufügen',
              groupSelected: selectedFriendIds.includes(data.userId),
              onGroupToggle: () => {
                if (selectedFriendIds.includes(data.userId)) {
                  removeFriend(data.userId);
                  return;
                }

                addFriend(data.userId);
              },
              onToggle: (value) => {
                void (async () => {
                  if (!accessToken || !data.friendshipId) {
                    return;
                  }

                  try {
                    requireOnlineForWrite(canPerformWrites);
                    setIsMutating(true);
                    await updateFriendshipPermission(accessToken, data.friendshipId, value);
                    await refetch();
                    await invalidateRelationshipQueries();
                  } catch (nextError) {
                    await handleMutationError(nextError, 'Freundschaft konnte nicht aktualisiert werden');
                  } finally {
                    setIsMutating(false);
                  }
                })();
              },
              removeLabel: 'Freund entfernen',
              onRemove: () => {
                if (!accessToken || !data.friendshipId) {
                  return;
                }

                Alert.alert(
                  'Freund entfernen?',
                  'Diese Freundschaft wird getrennt. Du kannst später erneut eine Anfrage senden.',
                  [
                    {
                      text: 'Abbrechen',
                      style: 'cancel',
                    },
                    {
                      text: 'Entfernen',
                      style: 'destructive',
                      onPress: () => {
                        void (async () => {
                          try {
                            requireOnlineForWrite(canPerformWrites);
                            setIsMutating(true);
                            await removeFriendship(accessToken, data.friendshipId!);
                            await refetch();
                            await invalidateRelationshipQueries();
                          } catch (nextError) {
                            await handleMutationError(nextError, 'Freundschaft konnte nicht entfernt werden');
                          } finally {
                            setIsMutating(false);
                          }
                        })();
                      },
                    },
                  ]
                );
              },
            }
          : data.relationship === 'incoming_request'
            ? {
                type: 'button',
                label: 'Anfrage annehmen',
                busy: isMutating,
                disabled: !canPerformWrites,
                onPress: () => {
                  void (async () => {
                    if (!accessToken || !data.pendingRequestId) {
                      return;
                    }

                    try {
                      requireOnlineForWrite(canPerformWrites);
                      setIsMutating(true);
                      await acceptPendingFriendshipRequest(accessToken, data.pendingRequestId);
                      await refetch();
                      await invalidateRelationshipQueries();
                    } catch (nextError) {
                      await handleMutationError(nextError, 'Anfrage konnte nicht bestaetigt werden');
                    } finally {
                      setIsMutating(false);
                    }
                  })();
                },
              }
            : data.relationship === 'outgoing_request'
              ? {
                  type: 'button',
                  label: 'Zurückrufen',
                  muted: true,
                  busy: isMutating,
                  disabled: !canPerformWrites,
                  onPress: () => {
                    if (!accessToken || !data.friendshipId) {
                      return;
                    }

                    Alert.alert(
                      'Anfrage zurueckrufen?',
                      'Diese gesendete Freundschaftsanfrage wird zurueckgezogen.',
                      [
                        {
                          text: 'Abbrechen',
                          style: 'cancel',
                        },
                        {
                          text: 'Zurückrufen',
                          style: 'destructive',
                          onPress: () => {
                            void (async () => {
                              try {
                                requireOnlineForWrite(canPerformWrites);
                                setIsMutating(true);
                                await removeFriendship(accessToken, data.friendshipId!);
                                await refetch();
                                await invalidateRelationshipQueries();
                              } catch (nextError) {
                                await handleMutationError(
                                  nextError,
                                  'Anfrage konnte nicht zurueckgerufen werden'
                                );
                              } finally {
                                setIsMutating(false);
                              }
                            })();
                          },
                        },
                      ]
                    );
                  },
                }
              : {
                  type: 'button',
                  label: 'Als Freund hinzufügen',
                  busy: isMutating,
                  disabled: !canPerformWrites,
                  onPress: () => {
                    void (async () => {
                      if (!accessToken) {
                        return;
                      }

                      try {
                        requireOnlineForWrite(canPerformWrites);
                        setIsMutating(true);
                        await createFriendRequest(accessToken, data.userId);
                        await refetch();
                        await invalidateRelationshipQueries();
                      } catch (nextError) {
                        await handleMutationError(nextError, 'Anfrage konnte nicht gesendet werden');
                      } finally {
                        setIsMutating(false);
                      }
                    })();
                },
              },
      booklets,
      onBookletPress: (id) => router.push({ pathname: '/profile/booklets/[id]', params: { id, userId } } as never),
      latestVisits: data.latestVisits,
      latestVisitsEmptyText: 'Dieses Profil hat noch keine Besuche.',
      onVisitPress: (stampId) => router.push(`/stamps/${stampId}` as never),
      timeline: {
        thisWeek: timelinePreview.thisWeek,
        thisMonth: timelinePreview.thisMonth,
        onOpenAll: () => router.push(`/profile/timeline/${encodeURIComponent(data.userId)}` as never),
      },
      friendsList: visitsHidden && data.friends.length === 0 ? undefined : {
        items: data.friends.map((friend) => ({
          id: friend.id,
          name: friend.name,
          image: friend.picture,
          subtitle: `${friend.visitedCount} Stempel • ${friend.completionPercent}%`,
          onPress: () => router.push(`/profile/${encodeURIComponent(friend.id)}` as never),
        })),
        emptyText: 'Dieses Profil zeigt noch keine Freunde.',
      },
      stampChips: [
        { key: 'visited', label: `Besucht ${visitedCount}`, tone: 'success' },
        { key: 'shared', label: `Gemeinsam ${stampBuckets.shared}`, tone: 'success' },
        { key: 'neither', label: `Keiner ${stampBuckets.neither}`, tone: 'subtle' },
        { key: 'friendOnly', label: `Nur ${firstName} ${stampBuckets.friendOnly}`, tone: 'sand' },
        { key: 'meOnly', label: `Nur du ${stampBuckets.meOnly}`, tone: 'rose' },
      ],
      activeStampChip: activeFilter,
      onSelectStampChip: (key) => setActiveFilter(key as ComparisonFilter),
      stampItems: filteredStamps.map((item) => ({
        kind: 'compare' as const,
        stamp: item.stamp,
        meVisited: item.meVisited,
        otherVisited: item.userVisited,
      })),
      onStampPress: (stampId) => router.push(`/stamps/${stampId}` as never),
      emptyStampText: 'Für diesen Vergleich gibt es gerade keine Stempelstellen.',
      onRefresh: () => {
        void (async () => {
          setIsPullRefreshing(true);
          try {
            if (isOffline) {
              Alert.alert('Offline', OFFLINE_REFRESH_MESSAGE);
              return;
            }
            await refetch();
          } finally {
            setIsPullRefreshing(false);
          }
        })();
      },
      refreshing: isPullRefreshing,
      refreshHint:
        isFetching && !isPending ? 'Aktualisiere Profildaten im Hintergrund...' : undefined,
      showDeferredSkeletons: isPlaceholderData,
    };
  }, [accessToken, activeFilter, addFriend, booklets, canPerformWrites, data, goBack, handleMutationError, invalidateRelationshipQueries, isAdmin, isFetching, isMutating, isOffline, isPending, isPlaceholderData, isPullRefreshing, refetch, removeFriend, router, selectedFriendIds, userId]);

  if (!userId) {
    return <ProfileErrorState body="Keine Benutzer-ID uebergeben." onBack={goBack} title="Profil konnte nicht geladen werden" />;
  }

  if (!isAuthenticated && !isLoading) {
    return (
      <SignInRequiredScreen
        body="Melde dich an, um andere Wanderbuddies und ihre Abzeichen zu sehen."
        fallbackHref="/(tabs)/friends"
        onSignIn={() => router.push('/login' as never)}
        showBack
        title="Profil ist mit Konto verfügbar"
      />
    );
  }

  if (isPending && !data) {
    return <ProfileLoadingState label="Freundesprofil wird geladen..." onBack={goBack} />;
  }

  if (blockingError || !viewModel) {
    return (
      <ProfileErrorState
        body={blockingError?.message || 'Keine Daten verfügbar.'}
        onBack={goBack}
        title="Freundesprofil konnte nicht geladen werden"
      />
    );
  }

  return (
    <ProfileView key={viewModel.badgeUserId} data={viewModel}>
      {isResolved && isAdmin && !isPlaceholderData && data?.relationship !== 'self' && (
        <DetailOverflowMenu
          key={userId}
          actions={[{
            key: 'manage-admin',
            label: 'Adminrechte verwalten',
            icon: 'shield',
            onPress: () => router.push({ pathname: '/admin/roles', params: { userId } } as never),
          }]}
        />
      )}
    </ProfileView>
  );
}

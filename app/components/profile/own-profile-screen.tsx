import { showMessage } from '@/lib/confirm-action';
import { BookletScanner } from '@/components/booklet-scanner';
import { useIsFocused, useScrollToTop } from 'expo-router/react-navigation';
import { useRouter } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { Platform, Text, View, type ScrollViewInstance } from 'react-native';

import { LegalLinks } from '@/components/legal-links';
import { SignInRequiredScreen } from '@/components/auth-locked-state';
import {
  ProfileErrorState,
  ProfileLoadingState,
  ProfileView,
  type ProfileViewModel,
} from '@/components/profile-view';
import { AppearanceSettings } from '@/components/profile/appearance-settings';
import { BuddyBackdrop, PageCard, useBuddyBack } from '@/components/page-shell';
import { themedStyles } from '@/hooks/use-theme';
import { useAdminAccess, useAuth, useIdTokenClaims } from '@/lib/auth';
import {
  DEFAULT_HAPTIC_STRENGTH,
  type HapticStrength,
  loadHapticStrengthPreference,
  setHapticStrengthPreference,
  triggerHaptic,
} from '@/lib/haptics-preferences';
import { OFFLINE_REFRESH_MESSAGE } from '@/lib/offline-write';
import { buildTimelinePreview } from '@/lib/profile-timeline';
import { usePendingNoticeBadge, useProfileOverviewQuery, useStampBookletsQuery } from '@/lib/queries';
import { formatPassEnd, usePremiumStatus } from '@/lib/premium';
import { friendProgressText, stampListCounts } from '@/lib/stamp-progress';

type StampFilter = 'visited' | 'missing' | 'all';
type ProfileClaims = {
  sub?: string;
  name?: string;
  picture?: string;
};

const emptyVisitedIllustration = require('@/assets/images/buddy/emptyNotebook.png');

export default function OwnProfileScreen({ showBack = false }: { showBack?: boolean }) {
  const styles = useStyles();
  const router = useRouter();
  const back = useBuddyBack('/(tabs)/tours');
  const onBack = showBack ? back : undefined;
  const [scanning, setScanning] = useState(false);
  const { currentUserProfile, isAuthenticated, isOffline, logoutEverywhere, resetApp } = useAuth();
  const { isAdmin, isResolved } = useAdminAccess();
  const claims = useIdTokenClaims<ProfileClaims & { sub?: string }>();
  const focused = useIsFocused();
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);
  const pendingNoticeBadge = usePendingNoticeBadge(isAdmin && isResolved && focused);
  const matchingCurrentUserProfile =
    claims?.sub && currentUserProfile?.id === claims.sub ? currentUserProfile : null;
  const [activeStampFilter, setActiveStampFilter] = useState<StampFilter>('visited');
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [hapticStrength, setHapticStrength] = useState<HapticStrength>(DEFAULT_HAPTIC_STRENGTH);
  const { data, error, isFetching, isPending, isPlaceholderData, refetch } = useProfileOverviewQuery();
  const { data: booklets } = useStampBookletsQuery();
  const { data: premium } = usePremiumStatus();
  const primaryBooklet = booklets && booklets.length > 1 ? booklets.find((booklet) => booklet.isPrimary) : undefined;
  const blockingError = !data ? error : null;

  React.useEffect(() => {
    if (Platform.OS === 'web') {
      return undefined;
    }

    let isCancelled = false;
    void (async () => {
      const storedStrength = await loadHapticStrengthPreference();
      if (!isCancelled) {
        setHapticStrength(storedStrength);
      }
    })();
    return () => {
      isCancelled = true;
    };
  }, []);

  const updateHapticStrength = React.useCallback((nextStrength: HapticStrength) => {
    setHapticStrength(nextStrength);
    void (async () => {
      try {
        await setHapticStrengthPreference(nextStrength);
        if (nextStrength !== 'off') {
          await triggerHaptic('poiAdded');
        }
      } catch {
        // Ignore haptic setting persistence errors to keep profile usable.
      }
    })();
  }, []);

  const viewModel = useMemo<ProfileViewModel | null>(() => {
    if (!data) {
      return null;
    }

    const profileName =
      matchingCurrentUserProfile?.name || data.name || claims?.name || claims?.sub || 'Profil';
    const profilePicture = matchingCurrentUserProfile?.picture || data.picture || claims?.picture;

    // Filter labels count list rows, including specials. The header tracks regular progress.
    const counts = stampListCounts(data.stamps);
    const filteredStamps = data.stamps.filter((stamp) => {
      if (activeStampFilter === 'visited') {
        return !!stamp.hasVisited;
      }

      if (activeStampFilter === 'missing') {
        return !stamp.hasVisited;
      }

      return true;
    });
    const isVisitedEmptyState = activeStampFilter === 'visited' && counts.visited === 0;
    const timelinePreview = buildTimelinePreview(data.stampings);
    const timelineTargetUserId = claims?.sub || 'self';
    const bookletsButton = {
      key: 'booklets', tab: 'stamps' as const, icon: 'book' as const, label: 'Meine Hefte',
      hint: primaryBooklet ? `${booklets?.length} Hefte · Primär: ${primaryBooklet.name}` : 'Optional: weitere Stempelhefte führen',
      onPress: () => router.push('/booklets' as never),
    };

    return {
      mode: 'self',
      name: profileName,
      subtitle: primaryBooklet ? `Fortschritt aus „${primaryBooklet.name}“` : '',
      headerAction: {
        type: 'edit',
        label: 'Profil bearbeiten',
        onPress: () => router.push('/profile/edit' as never),
      },
      avatarColor: '#dde9df',
      avatarImage: profilePicture,
      installAppBanner: {
        visible: true,
      },
      stats: [
        { label: 'Besucht', value: String(data.visitedCount) },
        { label: 'Abschluss', value: `${data.completionPercent}%` },
        { label: 'Freunde', value: String(data.friendCount) },
      ],
      latestVisits: data.latestVisits,
      latestVisitsEmptyText: 'Noch keine Besuche.',
      onVisitPress: (stampId) => router.push(`/stamps/${stampId}` as never),
      timeline: {
        thisWeek: timelinePreview.thisWeek,
        thisMonth: timelinePreview.thisMonth,
        onOpenAll: () =>
          router.push(`/profile/timeline/${encodeURIComponent(timelineTargetUserId)}` as never),
      },
      friendsList: {
        items: data.friends.map((friend) => ({
          id: friend.id,
          name: friend.name,
          image: friend.picture,
          subtitle: friendProgressText(friend),
          onPress: () => router.push(`/profile/${encodeURIComponent(friend.id)}` as never),
        })),
        emptyText: 'Noch keine Freunde.',
      },
      stampChips: [
        { key: 'visited', label: `Besucht: ${counts.visited}`, tone: 'success' },
        { key: 'missing', label: `Unbesucht: ${counts.missing}`, tone: 'rose' },
        { key: 'all', label: `Alle: ${counts.all}`, tone: 'sand' },
      ],
      activeStampChip: activeStampFilter,
      onSelectStampChip: (key) => setActiveStampFilter(key as StampFilter),
      stampItems: filteredStamps.map((stamp) => ({ kind: 'simple' as const, stamp })),
      onStampPress: (stampId) => router.push(`/stamps/${stampId}` as never),
      emptyStampText: isVisitedEmptyState
        ? 'Sobald du deine erste Stempelstelle besuchst, erscheint sie hier.'
        : 'Hier gibt es gerade keine passenden Stempelstellen.',
      emptyStampIllustration: isVisitedEmptyState ? emptyVisitedIllustration : undefined,
      onRefresh: () => {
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
      },
      refreshing: isPullRefreshing,
      refreshHint: isFetching && !isPending ? 'Aktualisiere Daten im Hintergrund...' : undefined,
      showDeferredSkeletons: isPlaceholderData,
      footerButtons: [
        ...(Platform.OS !== 'web' ? [{ key: 'offline-maps', tab: 'settings' as const, icon: 'download-cloud' as const, label: 'Offline-Karten',
          onPress: () => router.push('/offline-maps' as never) }] : []),
        ...(primaryBooklet ? [bookletsButton] : []),
        { key: 'booklet-scan', tab: 'stamps' as const, icon: 'camera' as const, label: 'Stempelheft per Kamera erfassen', onPress: () => setScanning(true) },
        { key: 'theme-booklets', tab: 'stamps' as const, icon: 'book-open' as const, label: 'Themenhefte & Themenwege', onPress: () => router.push('/theme-booklets' as never) },
        // Most people have one booklet: offered last and marked as optional.
        ...(primaryBooklet ? [] : [bookletsButton]),
        ...(premium?.enabled ? [{ key: 'premium', tab: 'settings' as const, icon: 'compass' as const, label: 'Premium',
          hint: premium.passExpiresAt ? `Urlaubspass bis ${formatPassEnd(premium.passExpiresAt)}`
            : premium.premium ? 'Aktiv' : 'Touren ohne Monatslimit und mit Anfahrt',
          onPress: () => router.push('/premium' as never) }] : []),
        { key: 'privacy', tab: 'settings' as const, icon: 'shield' as const, label: 'Konto und Datenschutz', onPress: () => router.push('/account-privacy' as never) },
        { key: 'legal', tab: 'settings' as const, icon: 'file-text' as const, label: 'Impressum und Rechtliches', onPress: () => router.push('/legal/imprint' as never) },
        ...(isAdmin
          ? [
              {
                // Stays on the first tab so the badge for open notices is visible right away.
                key: 'admin', tab: 'overview' as const, icon: 'settings' as const,
                label: 'Admin',
                badge: pendingNoticeBadge,
                onPress: () => {
                  router.push('/admin' as never);
                },
              },
            ]
          : []),
        {
          key: 'reset-app', tab: 'settings' as const, icon: 'refresh-cw' as const,
          label: 'Onboarding neu starten',
          onPress: () => {
            void resetApp();
          },
        },
        {
          key: 'logout',
          tab: 'settings' as const,
          icon: 'log-out' as const,
          tone: 'danger' as const,
          label: 'Ausloggen',
          onPress: () => {
            void logoutEverywhere();
          },
        },
      ],
      ...(Platform.OS === 'web'
        ? {}
        : {
            hapticSettings: {
              value: hapticStrength,
              options: [
                { key: 'strong', label: 'An' },
                { key: 'off', label: 'Aus' },
              ],
              onChange: updateHapticStrength,
            },
          }),
    };
  }, [
    activeStampFilter,
    booklets,
    premium,
    primaryBooklet,
    claims?.name,
    claims?.picture,
    claims?.sub,
    matchingCurrentUserProfile?.name,
    matchingCurrentUserProfile?.picture,
    data,
    isFetching,
    isAdmin,
    pendingNoticeBadge,
    isOffline,
    isPending,
    isPlaceholderData,
    isPullRefreshing,
    hapticStrength,
    logoutEverywhere,
    refetch,
    resetApp,
    router,
    updateHapticStrength,
  ]);

  if (!isAuthenticated) {
    return (
      <SignInRequiredScreen
        body="Melde dich an, um deinen Fortschritt, deine Besuche und deine Freunde zu sehen."
        fallbackHref="/(tabs)/tours"
        // Guests choose the design in the onboarding too and have to be able to change it.
        footer={<>
          <PageCard style={styles.guestDesign}>
            <Text style={styles.guestDesignTitle}>Design</Text>
            <AppearanceSettings />
          </PageCard>
          <LegalLinks />
        </>}
        onSignIn={() => router.push('/login' as never)}
        showBack={showBack}
        title="Profil ist mit Konto verfügbar"
      />
    );
  }

  if (isPending && !data) {
    return <View style={styles.stateWrap}><BuddyBackdrop /><ProfileLoadingState label="Profil wird geladen..." onBack={onBack} /><View style={styles.legalWrap}><LegalLinks /></View></View>;
  }

  if (blockingError || !viewModel) {
    return (
      <View style={styles.stateWrap}><BuddyBackdrop /><ProfileErrorState
        body={blockingError?.message || 'Keine Daten verfügbar.'}
        onBack={onBack}
        title="Profil konnte nicht geladen werden"
      /><View style={styles.legalWrap}><LegalLinks /></View></View>
    );
  }

  return <><ProfileView data={viewModel} onBack={onBack} scrollRef={scrollRef} />{scanning && <BookletScanner onClose={() => setScanning(false)} />}</>;
}

const useStyles = themedStyles((colors) => ({
  stateWrap: { flex: 1, backgroundColor: colors.app.background },
  guestDesign: { width: '100%', maxWidth: 420, marginTop: 8 },
  guestDesignTitle: { color: colors.buddy.cardTitle, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  legalWrap: { paddingHorizontal: 24, paddingBottom: 100 },
}));

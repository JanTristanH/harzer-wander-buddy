import { showMessage } from '@/lib/confirm-action';
import { StampNoticeBadge } from '@/components/stamp-notice-badge';
import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import {
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from '@/components/safe-area';

import { useOpenTab } from '@/hooks/use-open-tab';
import { RouteSourceNote } from '@/components/route-source-note';
import { SectionCard } from '@/components/section-card';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { BackButton, BuddyBackdrop } from '@/components/page-shell';
import { LockedGuestRows } from '@/components/auth-locked-state';
import { CurrentPositionDistanceSection } from '@/components/current-position-distance-section';
import { DetailOverflowMenu } from '@/components/detail-overflow-menu';
import { SkeletonBlock } from '@/components/skeleton';
import { StampImage } from '@/components/stamp-image';
import { useAdminAccess, useAuth } from '@/lib/auth';
import { useRequireSignInAction } from '@/lib/auth-actions';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { useOfflineStampResolver } from '@/lib/offline-stamp-images';
import { useParkingDetailQuery, useRouteToStampFromPositionQuery } from '@/lib/queries';

const WEBSITE_BASE_URL = 'https://www.harzer-wander-buddy.de';
const emptyNearbyStampsIllustration = require('@/assets/images/buddy/telescope.png');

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

function ParkingDetailLoadingState({ isGuest, onBack }: { isGuest: boolean; onBack: () => void }) {
  const styles = useStyles();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <BuddyBackdrop />
      <ScrollView contentContainerStyle={styles.loadingContent} showsVerticalScrollIndicator={false}>
        <View style={styles.loadingHero}>
          <BackButton onPress={onBack} />
          <View style={styles.heroBadge}>
            <Text style={styles.heroBadgeText}>Parkplatz</Text>
          </View>
        </View>

        <View style={styles.body}>
          <SkeletonBlock height={34} radius={12} tone="strong" width="58%" />
          <View style={styles.descriptionSkeleton}>
            <SkeletonLine width="100%" />
            <SkeletonLine width="82%" />
            <SkeletonLine width="56%" />
          </View>

          {isGuest ? null : (
            <>
              <SectionCard title="Stempel in der Nähe">
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
              </SectionCard>

              <SectionCard title="Parkplätze in der Nähe">
                <SkeletonRow />
                <SkeletonRow />
              </SectionCard>
            </>
          )}
        </View>

        <Text style={styles.helperText}>Lade Parkplatz-Details...</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function ParkingDetailContent() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const openTab = useOpenTab();
  const params = useLocalSearchParams<{
    id?: string | string[];
  }>();
  const insets = useSafeAreaInsets();
  const { accessToken, isAuthenticated, isOffline } = useAuth();
  const offlineUri = useOfflineStampResolver(isOffline);
  const requireSignIn = useRequireSignInAction();
  const { isAdmin } = useAdminAccess();
  const parkingId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { data: detail, error, isFetching, isPending, isPlaceholderData, refetch } =
    useParkingDetailQuery(parkingId);
  const [locationState, setLocationState] = React.useState<'idle' | 'loading' | 'granted' | 'denied'>(
    'idle'
  );
  const [userLocation, setUserLocation] = React.useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const routeToCurrentPositionQuery = useRouteToStampFromPositionQuery(
    parkingId,
    userLocation?.latitude,
    userLocation?.longitude
  );
  const isGuest = !isAuthenticated;
  const promptSignIn = React.useCallback(
    (message?: string) => {
      requireSignIn(message);
    },
    [requireSignIn]
  );

  function handleBack() {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace('/(tabs)/map' as never);
  }

  async function handleStartNavigation() {
    if (!detail?.parking.latitude || !detail?.parking.longitude) {
      showMessage('Navigation nicht möglich', 'Dieser Parkplatz hat keine Koordinaten.');
      return;
    }

    const url = `https://www.google.com/maps/search/?api=1&query=${detail.parking.latitude},${detail.parking.longitude}`;
    await Linking.openURL(url);
  }

  async function handleRequestRouteToParking() {
    if (isGuest) {
      promptSignIn('Melde dich an, um Distanz, Höhenmeter und Reisezeiten zu berechnen.');
      return;
    }

    if (!detail?.parking.latitude || !detail?.parking.longitude) {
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

  function handleShowOnMap() {
    if (!detail?.parking.ID) {
      return;
    }

    openTab({
      pathname: '/(tabs)/map',
      params: { parkingId: detail.parking.ID, mapRequest: String(Date.now()) },
    } as never);
  }

  async function handleShareParking() {
    if (!detail?.parking.ID) {
      return;
    }

    const shareParams = new URLSearchParams({
      id: detail.parking.ID,
      title: detail.parking.name?.trim() || 'Parkplatz',
      description: detail.parking.description?.trim() || 'Parkplatz im Harz teilen.',
      image: detail.parking.image?.trim() || '',
    });
    const shareUrl = `${WEBSITE_BASE_URL}/share/parking/?${shareParams.toString()}`;

    try {
      await Share.share({
        message: `${detail.parking.name?.trim() || 'Parkplatz'}\n${shareUrl}`,
        title: detail.parking.name?.trim() || 'Parkplatz',
        url: shareUrl,
      });
    } catch (nextError) {
      showMessage(
        'Teilen nicht möglich',
        nextError instanceof Error ? nextError.message : 'Unknown error'
      );
    }
  }

  if (isPending && !detail) {
    return <ParkingDetailLoadingState isGuest={isGuest} onBack={handleBack} />;
  }

  if (error && !detail) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Details konnten nicht geladen werden</Text>
          <Text style={styles.helperText}>{error.message}</Text>
          <Pressable
            onPress={() => void refetch()}
            style={({ pressed }) => [styles.retryButton, pressed && styles.retryButtonPressed]}>
            <Text style={styles.retryButtonLabel}>Erneut versuchen</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!detail) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
        <BuddyBackdrop />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Keine Detaildaten gefunden</Text>
          <Text style={styles.helperText}>Für diesen Parkplatz liegen aktuell keine Daten vor.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const { parking } = detail;
  const heroImageUri = parking.image?.trim();
  const showDeferredSkeletons = isFetching && isPlaceholderData;
  const isPullRefreshing = isFetching && !isPending;
  const hasParkingCoordinates =
    typeof parking.latitude === 'number' &&
    Number.isFinite(parking.latitude) &&
    typeof parking.longitude === 'number' &&
    Number.isFinite(parking.longitude);
  const offlineRouteToCurrentPosition =
    !isOffline || !userLocation || !hasParkingCoordinates
      ? null
      : (() => {
          const distanceKm = haversineDistanceKm(userLocation, parking);
          const distanceMeters =
            typeof distanceKm === 'number' && Number.isFinite(distanceKm)
              ? Math.max(0, Math.round(distanceKm * 1000))
              : 0;

          return {
            distanceMeters,
            elevationGainMeters: null,
            elevationLossMeters: null,
            isStraightLine: true,
          };
        })();
  const routeToCurrentPosition = routeToCurrentPositionQuery.data ?? offlineRouteToCurrentPosition;
  const hasOfflineRouteFallback =
    routeToCurrentPositionQuery.data == null && offlineRouteToCurrentPosition !== null;
  const isRouteToCurrentPositionLoading =
    locationState === 'loading' ||
    (hasParkingCoordinates &&
      locationState === 'granted' &&
      routeToCurrentPositionQuery.isPending &&
      !hasOfflineRouteFallback);
  const routeToCurrentPositionError = hasOfflineRouteFallback ? null : routeToCurrentPositionQuery.error;
  const routeToCurrentPositionErrorMessage =
    routeToCurrentPositionError instanceof Error
      ? routeToCurrentPositionError.message
      : 'Route konnte noch nicht geladen werden.';
  const bottomInset = Math.max(insets.bottom, 0);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <BuddyBackdrop />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            onRefresh={() => {
              void refetch();
            }}
            refreshing={isPullRefreshing}
            tintColor={colors.ink('#2666b0')}
          />
        }
        showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#4e88cc', '#78b2e8', '#ddeaf7']} style={[styles.hero, !heroImageUri && styles.heroWithoutImage]}>
          {heroImageUri ? (
            <>
              <Image
                cachePolicy="disk"
                contentFit="cover"
                source={buildAuthenticatedImageSource(heroImageUri, accessToken, { width: 1024 })}
                style={styles.heroImage}
              />
              <View style={styles.heroImageOverlay} />
            </>
          ) : null}

          <BackButton onPress={handleBack} />

          {isAdmin ? (
            <View style={styles.topRightActions}>
              <DetailOverflowMenu
                actions={[
                  {
                    key: 'edit-parking',
                    label: 'Bearbeiten',
                    icon: 'edit-2',
                    onPress: () => router.push(`/admin/parking/${parking.ID}` as never),
                  },
                ]}
              />
            </View>
          ) : null}

          <View style={styles.heroBadge}>
            <Text style={styles.heroBadgeText}>Parkplatz</Text>
          </View>
        </LinearGradient>

        <View style={styles.body}>
          <Text style={styles.title}>{parking.name?.trim() || 'Parkplatz'}</Text>
          {parking.description?.trim() ? (
            <Text style={styles.description}>{parking.description.trim()}</Text>
          ) : showDeferredSkeletons ? (
            <View style={styles.descriptionSkeleton}>
              <SkeletonLine width="100%" />
              <SkeletonLine width="82%" />
              <SkeletonLine width="56%" />
            </View>
          ) : (
            <Text style={styles.description}>Keine Beschreibung für diesen Parkplatz verfügbar.</Text>
          )}

          {isGuest ? (
            <SectionCard title="Mehr mit Anmeldung">
              <LockedGuestRows
                body="Angemeldet siehst du Stempelstellen und Parkplätze in der Nähe und berechnest Distanz, Höhenmeter und Reisezeit von deinem Standort."
                onSignIn={() => router.push('/login' as never)}
              />
            </SectionCard>
          ) : (
            <>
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
                      onPress={() => router.push(`/stamps/${neighbor.ID}` as never)}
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
                          <Text style={[styles.rowBadgeLabel, styles.rowBadgeLabelStamp]}>
                            {neighbor.number || '--'}
                          </Text>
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

              <SectionCard title="Parkplätze in der Nähe">
                {showDeferredSkeletons && detail.nearbyParking.length === 0 ? (
                  <>
                    <SkeletonRow />
                    <SkeletonRow />
                    <SkeletonRow />
                  </>
                ) : detail.nearbyParking.length > 0 ? (
                  detail.nearbyParking.map((nearbyParking) => (
                    <Pressable
                      key={nearbyParking.ID}
                      onPress={() => router.push(`/parking/${nearbyParking.ID}` as never)}
                      style={({ pressed }) => [styles.rowItem, pressed && styles.rowItemPressed]}>
                      <View style={[styles.rowBadge, styles.rowBadgeParking]}>
                        <Text style={[styles.rowBadgeLabel, styles.rowBadgeLabelParking]}>P</Text>
                      </View>
                      <View style={styles.rowBody}>
                        <Text style={styles.rowTitle}>{nearbyParking.name}</Text>
                        <Text style={styles.rowMeta}>
                          {formatDistance(nearbyParking.distanceKm, nearbyParking.isStraightLine)}
                          {nearbyParking.durationMinutes ? ` • ${formatDuration(nearbyParking.durationMinutes)}` : ''}
                          {formatElevationSummary(
                            nearbyParking.elevationGainMeters,
                            nearbyParking.elevationLossMeters
                          )}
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

              <CurrentPositionDistanceSection
                actionLabel="Distanz berechnen"
                errorText={routeToCurrentPositionErrorMessage}
                loadingLineWidths={['72%', '56%']}
                noCoordinatesText="Für diesen Parkplatz liegen keine Koordinaten vor."
                onRequestDistance={() => {
                  void handleRequestRouteToParking();
                }}
                promptText="Tippe auf den Button, um die Distanz zu Fuß und die Höhenmeter von deinem aktuellen Standort zum Parkplatz zu berechnen."
                retryLabel="Erneut versuchen"
                title="Von aktueller Position"
                status={
                  !hasParkingCoordinates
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
                          return;
                        }

                        void routeToCurrentPositionQuery.refetch();
                      }}
                      style={({ pressed }) => [
                        styles.routeRefreshButton,
                        (routeToCurrentPositionQuery.isFetching || isOffline) && styles.routeRefreshButtonDisabled,
                        pressed && styles.sectionActionPressed,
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
              <RouteSourceNote sources={[routeToCurrentPositionQuery.data, ...detail.nearbyParking, ...detail.nearbyStamps].map((route) => route?.source)} />
            </>
          )}
        </View>
      </ScrollView>

      <View pointerEvents="box-none" style={[styles.bottomDock, { paddingBottom: Math.max(12, bottomInset) }]}>
        <View style={styles.bottomActions}>
          <View style={styles.secondaryButtonRow}>
            <Pressable
              accessibilityRole="button"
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
          <Pressable
            onPress={() => void handleShareParking()}
            style={({ pressed }) => [
              styles.secondaryButton,
              styles.secondaryButtonWithIcon,
              pressed && styles.secondaryButtonPressed,
            ]}>
            <Feather color={colors.app.textSecondary} name="share-2" size={16} />
            <Text style={styles.secondaryButtonLabel}>Parkplatz teilen</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

export default function ParkingDetailScreen() {
  return <ParkingDetailContent />;
}

const useStyles = themedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.app.background,
  },
  scrollContent: {
    paddingBottom: 24,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  loadingContent: {
    paddingBottom: 40,
  },
  loadingHero: {
    height: 240,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    backgroundColor: colors.fill('#cad6e3'),
    overflow: 'hidden',
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  helperText: {
    color: colors.app.textMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  errorTitle: {
    color: colors.app.text,
    fontSize: 18,
    lineHeight: 22,
    textAlign: 'center',
    fontWeight: '700',
  },
  retryButton: {
    marginTop: 6,
    borderRadius: 999,
    backgroundColor: colors.app.primary,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  retryButtonPressed: {
    opacity: 0.85,
  },
  retryButtonLabel: {
    color: colors.app.background,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
  },
  heroWithoutImage: {
    height: 144,
  },
  hero: {
    height: 240,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  heroImage: {
    ...StyleSheet.absoluteFill,
  },
  heroImageOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(22, 28, 22, 0.22)',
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
  heroBadge: {
    position: 'absolute',
    left: 20,
    bottom: 16,
    backgroundColor: colors.app.background,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  heroBadgeText: {
    color: colors.app.text,
    fontSize: 12,
    lineHeight: 16,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 12,
  },
  descriptionSkeleton: {
    gap: 8,
  },
  title: {
    color: colors.app.text,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
  },
  description: {
    color: colors.ink('#445244'),
    fontSize: 14,
    lineHeight: 22,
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
    backgroundColor: colors.fill('#d9e8d3'),
  },
  rowBadgeLabel: {
    fontSize: 12,
    lineHeight: 16,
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
  rowTitle: {
    color: colors.ink('#111111'),
    fontSize: 13,
    lineHeight: 16,
  },
  rowMeta: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  emptySectionText: {
    color: colors.app.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  sectionActionPressed: {
    opacity: 0.85,
  },
  routeSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 20,
    backgroundColor: colors.fill('#fff'),
    padding: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  routeRefreshButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill('#eef2ea'),
  },
  routeRefreshButtonDisabled: {
    opacity: 0.55,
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
  bottomDock: {
    paddingHorizontal: 18,
    paddingTop: 12,
    backgroundColor: colors.fill('#f5f3ee'),
    borderTopWidth: 1,
    borderColor: colors.line('#d7dfd3'),
  },
  bottomActions: {
    // In line with the cards above on an iPad.
    width: '100%',
    maxWidth: Platform.OS === 'ios' ? 680 : undefined,
    alignSelf: 'center',
    gap: 8,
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
    color: colors.app.textSecondary,
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
  },
}));

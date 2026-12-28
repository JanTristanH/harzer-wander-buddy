import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BuddyIllustration } from '@/components/buddy-illustration';
import { MotionButton } from '@/components/ui/motion';
import { AppColors, Fonts, Layout, Radii, Spacing } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { linkLegacyAccount, type LegacyAccountCandidate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLegacyAccountOffer } from '@/lib/legacy-account';
import { useOfflineNotes } from '@/lib/offline-notes';
import { useOfflineVisits } from '@/lib/offline-visits';
import { clearVerifiedAuthScopes } from '@/lib/odata-etag-cache';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { clearPersistedQueryCache } from '@/lib/query-persistence';
import { resetTo } from '@/lib/reset-navigation';
import { GrainOverlay } from '@/components/page-shell';

const buddyCelebrating = require('@/assets/images/buddy/stamp-success-badge.png');

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Stat({ icon, label }: { icon: ComponentProps<typeof Feather>['name']; label: string }) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Feather color={colors.app.primary} name={icon} size={15} />
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function LegacyAvatar({ name, picture }: { name?: string | null; picture?: string | null }) {
  const styles = useStyles();
  const { accessToken } = useAuth();
  const [failedPicture, setFailedPicture] = useState<string | null>(null);
  const showPicture = !!picture && failedPicture !== picture;
  return (
    <View style={styles.avatar}>
      {showPicture ? (
        <Image
          accessible={false}
          cachePolicy="none"
          contentFit="cover"
          onError={() => setFailedPicture(picture)}
          source={buildAuthenticatedImageSource(picture, accessToken, { width: 128 })}
          style={styles.avatarImage}
          testID="legacy-account-picture"
        />
      ) : (
        <Text style={styles.avatarLetter}>{(name || '?').trim().charAt(0).toUpperCase()}</Text>
      )}
    </View>
  );
}

function Button({ label, onPress, variant, disabled, busy }: {
  label: string; onPress: () => void; variant: 'primary' | 'secondary'; disabled?: boolean; busy?: boolean;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const primary = variant === 'primary';
  return (
    <MotionButton
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: !!busy, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, primary ? styles.buttonPrimary : styles.buttonSecondary, disabled && styles.buttonDisabled]}>
      {busy ? <ActivityIndicator color={colors.app.onPrimary} size="small" /> : null}
      <Text style={[styles.buttonLabel, primary ? styles.buttonLabelPrimary : styles.buttonLabelSecondary]}>{label}</Text>
    </MotionButton>
  );
}

export default function AccountLinkScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const fromProfile = from === 'profile';
  const { canPerformWrites, currentUserProfile, getValidAccessToken, isAuthenticated, isLoading, preloadCurrentUserProfile } = useAuth();
  const { offer, isResolved, dismiss } = useLegacyAccountOffer({ active: true });
  const snapshot = useRef<LegacyAccountCandidate | null>(null);
  if (offer) snapshot.current = offer;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState<{ onboardingCompleted: boolean } | null>(null);
  // Set once the server confirmed the takeover; a retry then only reloads the profile.
  const linkCommitted = useRef(false);
  // Keep the offer visible only while a takeover resets the caches; a revoked offer must disappear.
  const takeoverStarted = busy || !!linked || linkCommitted.current;
  const shown = offer ?? (takeoverStarted ? snapshot.current : null);
  // Offline queues are keyed by the current profile ID; sync them before it changes.
  const offlineVisits = useOfflineVisits();
  const offlineNotes = useOfflineNotes();
  // Native queues must be loaded before an empty snapshot can be trusted.
  const offlineQueuesReady = (!offlineVisits.isNative || offlineVisits.canRecord)
    && (!offlineNotes.isNative || offlineNotes.ready);
  const hasUnsyncedOfflineData = !offlineQueuesReady
    || offlineVisits.entries.length > 0 || offlineNotes.entries.length > 0;

  if (!isLoading && !isAuthenticated) return <Redirect href="/login" />;

  const leave = () => {
    if (fromProfile) router.replace('/account-privacy' as never);
    else router.replace('/onboarding' as never);
  };

  async function takeOver() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte melde dich erneut an.');
      const sourceProfileId = currentUserProfile?.id;
      if (!sourceProfileId) throw new Error('Dein Profil wird noch geladen. Bitte versuche es gleich erneut.');
      if (!linkCommitted.current) {
        try {
          await linkLegacyAccount(token);
        } catch (cause) {
          // The response may have been lost after the server committed the takeover.
          const profile = await preloadCurrentUserProfile().catch(() => null);
          if (!profile || profile.id === sourceProfileId) throw cause;
        }
        linkCommitted.current = true;
      }
      // Cached data belongs to the replaced profile; load everything for the old account.
      clearVerifiedAuthScopes();
      await queryClient.cancelQueries();
      queryClient.clear();
      await clearPersistedQueryCache();
      const profile = await preloadCurrentUserProfile();
      if (!profile) throw new Error('Dein Konto wurde übernommen, das Profil konnte aber nicht geladen werden. Bitte versuche es erneut.');
      setLinked({ onboardingCompleted: profile.onboardingCompleted === true });
    } catch (cause) {
      setError(cause instanceof Error && cause.message
        ? cause.message
        : 'Die Übernahme hat nicht geklappt. Bitte prüfe deine Verbindung und versuche es erneut.');
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    if (busy) return;
    await dismiss();
    leave();
  }

  const name = shown?.name;
  let body: React.ReactNode;
  if (linked) {
    body = (
      <>
        <Image accessible={false} contentFit="contain" source={buddyCelebrating} style={styles.buddy} />
        <Text accessibilityRole="header" style={styles.title}>Schön, dass du wieder da bist!</Text>
        {name ? <Text numberOfLines={2} style={styles.welcomeName}>{name}</Text> : null}
        <Text style={styles.copy}>
          Dein bisheriges Konto ist jetzt mit deinem neuen Login verbunden. Stempel, Touren und Wanderbuddies sind wieder da.
        </Text>
        <Text style={styles.copy}>
          Du kannst die alte App jetzt von deinem Gerät löschen. Dein Konto bleibt erhalten.
        </Text>
        <Button
          label="Weiter wandern"
          onPress={() => resetTo(router, (linked.onboardingCompleted ? '/(tabs)' : '/onboarding') as never)}
          variant="primary"
        />
      </>
    );
  } else if (!shown) {
    body = isResolved ? (
      <>
        <BuddyIllustration pose="onBenchWithLetter" style={styles.buddy} />
        <Text accessibilityRole="header" style={styles.title}>Kein bisheriges Konto gefunden</Text>
        <Text style={styles.copy}>
          Zu deiner E-Mail-Adresse gibt es kein älteres Konto, das du übernehmen kannst. Bei Fragen hilft dir info@harzer-wander-buddy.de.
        </Text>
        <Button label="Zurück" onPress={leave} variant="primary" />
      </>
    ) : (
      <>
        <BuddyIllustration pose="telescope" style={styles.buddy} />
        <ActivityIndicator accessibilityLabel="Konto wird gesucht" color={colors.app.primary} />
      </>
    );
  } else {
    const newData = shown.currentStampCount + shown.currentTourCount > 0;
    body = (
      <>
        <BuddyIllustration pose="onBenchWithLetter" style={styles.buddy} />
        <Text style={styles.eyebrow}>Altes Konto gefunden</Text>
        <Text accessibilityRole="header" style={styles.title}>Hey, bist du das?</Text>
        <Text style={styles.copy}>
          Unter deiner E-Mail-Adresse haben wir ein bestehendes Konto aus der Zeit vor unserem neuen Login gefunden.
          Möchtest du es mit deinem neuen Login weiterführen?
        </Text>
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <LegacyAvatar name={name} picture={shown.picture} />
            <View style={styles.cardHeaderText}>
              <Text numberOfLines={1} style={styles.cardName}>{name || 'Dein bisheriges Profil'}</Text>
              <Text style={styles.cardHint}>Bisheriges Konto</Text>
            </View>
          </View>
          <View style={styles.stats}>
            <Stat icon="award" label={plural(shown.stampCount, 'Stempelstelle', 'Stempelstellen')} />
            <Stat icon="map" label={plural(shown.tourCount, 'Tour', 'Touren')} />
            <Stat icon="users" label={plural(shown.friendCount, 'Wanderbuddy', 'Wanderbuddies')} />
          </View>
        </View>
        {newData ? (
          <Text style={styles.note}>
            Was du mit dem neuen Login schon gesammelt hast, nehmen wir mit: Es wird in dein bisheriges Konto übertragen.
          </Text>
        ) : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {!canPerformWrites ? (
          <Text style={styles.note}>Für die Übernahme brauchst du eine Internetverbindung.</Text>
        ) : null}
        {hasUnsyncedOfflineData ? (
          <Text style={styles.note}>
            Auf diesem Gerät warten noch offline gespeicherte Stempel oder Notizen. Synchronisiere sie zuerst, dann kannst du dein Konto übernehmen.
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Button
            busy={busy}
            disabled={busy || !canPerformWrites || (hasUnsyncedOfflineData && !linkCommitted.current)}
            label={busy ? 'Wird übernommen…' : 'Ja, das bin ich – Konto weiterführen'}
            onPress={() => void takeOver()}
            variant="primary"
          />
          <Button
            disabled={busy}
            label={fromProfile ? 'Jetzt nicht' : 'Nein, ich starte neu'}
            onPress={() => void decline()}
            variant="secondary"
          />
        </View>
        {!fromProfile ? (
          <Text style={styles.footnote}>Du kannst das Konto auch später unter „Konto und Datenschutz“ übernehmen.</Text>
        ) : null}
      </>
    );
  }

  return (
    <LinearGradient colors={[colors.fill('#f7f5ef'), colors.fill('#f1eee5'), colors.fill('#ece7dc')]} style={styles.gradient}>
      <GrainOverlay />
      <StatusBar style={colors.scheme === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
        <ScrollView bounces={false} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {body}
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const useStyles = themedStyles((colors) => ({
  gradient: { flex: 1 },
  safeArea: { flex: 1 },
  content: {
    alignItems: 'center',
    alignSelf: 'center',
    flexGrow: 1,
    gap: Spacing.lg,
    justifyContent: 'center',
    maxWidth: 480,
    paddingHorizontal: Spacing.xxl,
    paddingVertical: 32,
    width: '100%',
  },
  buddy: { height: 200, width: 200 },
  eyebrow: {
    color: colors.ink('#61705f'),
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2.2,
    lineHeight: 16,
    textTransform: 'uppercase',
  },
  title: {
    color: colors.ink('#11100d'),
    fontFamily: Fonts.sans,
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 36,
    textAlign: 'center',
  },
  welcomeName: {
    alignSelf: 'stretch',
    color: colors.app.primaryStrong,
    fontFamily: Fonts.sans,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 24,
    textAlign: 'center',
  },
  copy: {
    color: colors.ink('#5a6655'),
    fontFamily: Fonts.sans,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.app.surface,
    borderRadius: Radii.discovery,
    elevation: 3,
    gap: Spacing.lg,
    padding: Spacing.xl,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  cardHeader: { alignItems: 'center', flexDirection: 'row', gap: Spacing.md },
  avatar: {
    alignItems: 'center',
    backgroundColor: colors.app.subtle,
    borderRadius: Radii.pill,
    height: 48,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 48,
  },
  avatarImage: { height: '100%', width: '100%' },
  avatarLetter: { color: colors.app.primary, fontFamily: Fonts.sans, fontSize: 20, fontWeight: '700' },
  cardHeaderText: { flex: 1, gap: 2, minWidth: 0 },
  cardName: { color: colors.app.text, fontFamily: Fonts.sans, fontSize: 18, fontWeight: '700', lineHeight: 24 },
  cardHint: { color: colors.app.textMuted, fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  stat: {
    alignItems: 'center',
    backgroundColor: colors.app.actionSurface,
    borderRadius: Radii.pill,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  statLabel: { color: colors.app.textSecondary, fontFamily: Fonts.sans, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  note: { color: colors.app.textMuted, fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  error: { color: colors.ink('#932f29'), fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: Spacing.md },
  button: {
    alignItems: 'center',
    borderRadius: Radii.pill,
    flexDirection: 'row',
    gap: Spacing.sm,
    justifyContent: 'center',
    minHeight: Layout.touchTarget + 4,
    paddingHorizontal: Spacing.xl,
  },
  buttonPrimary: { backgroundColor: colors.app.primary },
  buttonSecondary: { backgroundColor: 'transparent', borderColor: colors.app.border, borderWidth: 1 },
  buttonDisabled: { opacity: 0.5 },
  buttonLabel: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: '700', lineHeight: 22, textAlign: 'center' },
  buttonLabelPrimary: { color: colors.app.onPrimary },
  buttonLabelSecondary: { color: colors.app.primaryStrong },
  footnote: { color: colors.ink('#61705f'), fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18, textAlign: 'center' },
}));

import { showMessage } from '@/lib/confirm-action';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { AdminNoticesPanel } from '@/components/admin-notices-panel';
import { AdminSpecialStampsPanel } from '@/components/admin-special-stamps-panel';
import Feather from '@expo/vector-icons/Feather';
import { Link, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AdminImageCompression } from '@/components/admin-image-compression';
import { AdminGuard } from '@/components/admin-guard';
import { AdminScreen } from '@/components/admin-screen';
import { BackButton } from '@/components/page-shell';
import {
  addElevationToAllTravelTimes,
  calculateTravelTimesNNearestNeighbors,
  getMissingTravelTimesCount,
  HttpStatusError,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isNetworkUnavailableError } from '@/lib/offline-write';

function normalizePositiveInteger(value: string) {
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export default function AdminHomeScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { accessToken, canPerformWrites, isOffline, logout } = useAuth();
  const [neighborCountText, setNeighborCountText] = useState('4');
  const [missingCount, setMissingCount] = useState<number | null>(null);
  const [isRefreshingMissingCount, setIsRefreshingMissingCount] = useState(false);
  const [isCalculatingRoutes, setIsCalculatingRoutes] = useState(false);
  const [isAddingElevation, setIsAddingElevation] = useState(false);

  const neighborCount = useMemo(() => normalizePositiveInteger(neighborCountText), [neighborCountText]);

  const handleServiceError = useCallback(
    async (error: unknown) => {
      if (isNetworkUnavailableError(error)) {
        showMessage('Offline', error.message);
        return true;
      }

      if (error instanceof Error && error.name === 'UnauthorizedError') {
        await logout();
        return true;
      }

      if (error instanceof HttpStatusError && error.status === 403) {
        showMessage('Keine Berechtigung', 'Nur Admins dürfen diese Backend-Jobs starten.');
        return true;
      }

      return false;
    },
    [logout]
  );

  const refreshMissingCount = useCallback(async () => {
    if (!accessToken || isOffline || !canPerformWrites) {
      return;
    }

    setIsRefreshingMissingCount(true);
    try {
      const nextCount = await getMissingTravelTimesCount(accessToken, neighborCount ?? undefined);
      setMissingCount(nextCount);
    } catch (error) {
      if (await handleServiceError(error)) {
        return;
      }

      showMessage(
        'Fehler beim Laden',
        error instanceof Error ? error.message : 'Fehlende Routen konnten nicht geladen werden.'
      );
    } finally {
      setIsRefreshingMissingCount(false);
    }
  }, [accessToken, canPerformWrites, handleServiceError, isOffline, neighborCount]);

  useEffect(() => {
    void refreshMissingCount();
  }, [refreshMissingCount]);

  const handleCalculateMissingRoutes = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    if (neighborCount === null) {
      showMessage('Ungültiger Wert', 'Bitte eine positive Anzahl an Nachbarn eingeben.');
      return;
    }

    if (isOffline || !canPerformWrites) {
      showMessage('Offline', 'Admin-Jobs sind nur online verfügbar.');
      return;
    }

    setIsCalculatingRoutes(true);
    try {
      const createdCount = await calculateTravelTimesNNearestNeighbors(accessToken, neighborCount);
      await refreshMissingCount();
      showMessage(
        'Berechnung gestartet',
        `${createdCount} TravelTimes wurden für die ${neighborCount} nächsten Nachbarn berechnet.`
      );
    } catch (error) {
      if (await handleServiceError(error)) {
        return;
      }

      showMessage(
        'Fehler bei der Routenberechnung',
        error instanceof Error ? error.message : 'Der Backend-Call ist fehlgeschlagen.'
      );
    } finally {
      setIsCalculatingRoutes(false);
    }
  }, [accessToken, canPerformWrites, handleServiceError, isOffline, neighborCount, refreshMissingCount]);

  const handleAddElevation = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    if (isOffline || !canPerformWrites) {
      showMessage('Offline', 'Admin-Jobs sind nur online verfügbar.');
      return;
    }

    setIsAddingElevation(true);
    try {
      const responseMessage = await addElevationToAllTravelTimes(accessToken);
      await refreshMissingCount();
      showMessage('Höhenmeter aktualisiert', responseMessage || 'Der Backend-Call wurde ausgeführt.');
    } catch (error) {
      if (await handleServiceError(error)) {
        return;
      }

      showMessage(
        'Fehler beim Elevation-Job',
        error instanceof Error ? error.message : 'Der Backend-Call ist fehlgeschlagen.'
      );
    } finally {
      setIsAddingElevation(false);
    }
  }, [accessToken, canPerformWrites, handleServiceError, isOffline, refreshMissingCount]);

  return (
    <AdminGuard>
      <AdminScreen>
        <Link href={'/admin/moderation' as never} style={{ color: colors.ink('#000000'), padding: 20 }}>Profilbilder und Meldungen prüfen</Link>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.headerRow}>
            <BackButton onPress={() => router.back()} />
            <View style={styles.headerCopy}>
              <Text style={styles.title}>Admin</Text>
              <Text style={styles.subtitle}>Stempelstellen, Parkplätze und Backend-Jobs zentral verwalten.</Text>
            </View>
          </View>

          <AdminSpecialStampsPanel />

          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Daten pflegen</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/admin/roles' as never)}
              style={({ pressed }) => [styles.navCard, pressed && styles.pressed]}>
              <View style={styles.navCopy}>
                <Text style={styles.navTitle}>Admins verwalten</Text>
                <Text style={styles.navBody}>Adminrechte vergeben oder entziehen.</Text>
              </View>
              <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/admin/announcements' as never)}
              style={({ pressed }) => [styles.navCard, pressed && styles.pressed]}>
              <View style={styles.navCopy}>
                <Text style={styles.navTitle}>App-Mitteilungen</Text>
                <Text style={styles.navBody}>Nachrichten und Update-Hinweise veröffentlichen.</Text>
              </View>
              <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/admin/update-prompts' as never)}
              style={({ pressed }) => [styles.navCard, pressed && styles.pressed]}>
              <View style={styles.navCopy}>
                <Text style={styles.navTitle}>Update-Aufforderungen</Text>
                <Text style={styles.navBody}>Optionale oder erzwungene Updates für bestimmte App-Versionen.</Text>
              </View>
              <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} />
            </Pressable>
            <Pressable
              onPress={() => router.push('/admin/stamps' as never)}
              style={({ pressed }) => [styles.navCard, pressed && styles.pressed]}>
              <View style={styles.navCopy}>
                <Text style={styles.navTitle}>Stempelstellen</Text>
                <Text style={styles.navBody}>Anlegen und bestehende Stempelstellen bearbeiten.</Text>
              </View>
              <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} />
            </Pressable>

            <Pressable
              onPress={() => router.push('/admin/parking' as never)}
              style={({ pressed }) => [styles.navCard, pressed && styles.pressed]}>
              <View style={styles.navCopy}>
                <Text style={styles.navTitle}>Parkplätze</Text>
                <Text style={styles.navBody}>Parkplätze anlegen, bearbeiten und mitsamt Routen löschen.</Text>
              </View>
              <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} />
            </Pressable>
          </View>

          <AdminNoticesPanel />

          <AdminImageCompression />

          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>TravelTime Service</Text>
            <Text style={styles.fieldLabel}>Nächste Nachbarn (`n`)</Text>
            <TextInput
              keyboardType="number-pad"
              onChangeText={setNeighborCountText}
              placeholder="4"
              placeholderTextColor={colors.app.textMuted}
              style={styles.input}
              value={neighborCountText}
            />

            <View style={styles.statusRow}>
              <Text style={styles.statusLabel}>Fehlende Routen</Text>
              {isRefreshingMissingCount ? (
                <ActivityIndicator color={colors.ink('#2e6b4b')} size="small" />
              ) : (
                <Text style={styles.statusValue}>{missingCount === null ? 'unbekannt' : String(missingCount)}</Text>
              )}
            </View>

            <Pressable
              onPress={() => {
                void refreshMissingCount();
              }}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
              <Text style={styles.secondaryButtonLabel}>Fehlende Routen neu zählen</Text>
            </Pressable>

            <Pressable
              disabled={isCalculatingRoutes}
              onPress={() => {
                void handleCalculateMissingRoutes();
              }}
              style={({ pressed }) => [
                styles.primaryButton,
                isCalculatingRoutes && styles.primaryButtonDisabled,
                pressed && !isCalculatingRoutes && styles.pressed,
              ]}>
              {isCalculatingRoutes ? (
                <ActivityIndicator color={colors.ink('#f5f3ee')} size="small" />
              ) : (
                <>
                  <Feather color={colors.ink('#f5f3ee')} name="repeat" size={15} />
                  <Text style={styles.primaryButtonLabel}>Fehlende Routen berechnen</Text>
                </>
              )}
            </Pressable>

            <Pressable
              disabled={isAddingElevation}
              onPress={() => {
                void handleAddElevation();
              }}
              style={({ pressed }) => [
                styles.secondaryButton,
                isAddingElevation && styles.secondaryButtonDisabled,
                pressed && !isAddingElevation && styles.pressed,
              ]}>
              {isAddingElevation ? (
                <ActivityIndicator color={colors.ink('#2e6b4b')} size="small" />
              ) : (
                <Text style={styles.secondaryButtonLabel}>Höhenmeter zu allen Routen hinzufügen</Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </AdminScreen>
    </AdminGuard>
  );
}

const useStyles = themedStyles((colors) => ({
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 180,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  headerCopy: {
    flex: 1,
    gap: 4,
  },
  title: {
    color: colors.ink('#1e2a1e'),
    fontSize: 27,
    lineHeight: 33,
    fontWeight: '700',
    fontFamily: Fonts.serif,
  },
  subtitle: {
    color: colors.app.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  sectionCard: {
    borderRadius: 18,
    backgroundColor: colors.fill('#ffffff'),
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
  },
  sectionTitle: {
    color: colors.ink('#1e2a1e'),
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  navCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line('#d8d4cc'),
    backgroundColor: colors.fill('#fbfaf7'),
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  navCopy: {
    flex: 1,
    gap: 4,
  },
  navTitle: {
    color: colors.ink('#1e2a1e'),
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  navBody: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  fieldLabel: {
    color: colors.ink('#2f3f2f'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
    backgroundColor: colors.fill('#fbfaf7'),
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.ink('#1e2a1e'),
    fontSize: 14,
    lineHeight: 20,
  },
  statusRow: {
    borderRadius: 14,
    backgroundColor: colors.fill('#eef2eb'),
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusLabel: {
    color: colors.ink('#2f3f2f'),
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  statusValue: {
    color: colors.ink('#2e6b4b'),
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
  },
  primaryButton: {
    minHeight: 46,
    borderRadius: 999,
    backgroundColor: colors.fill('#2e6b4b'),
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  primaryButtonDisabled: {
    opacity: 0.7,
  },
  primaryButtonLabel: {
    color: colors.ink('#f5f3ee'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  secondaryButton: {
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line('#cfd7cc'),
    backgroundColor: colors.fill('#f6f7f2'),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryButtonDisabled: {
    opacity: 0.7,
  },
  secondaryButtonLabel: {
    color: colors.ink('#2e6b4b'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.84,
  },
}));

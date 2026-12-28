import React, { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { initializeSpecialStamps, type SpecialStampInitialization, type UnlocatedSpecialStamp } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PageButton } from '@/components/page-shell';
import { themedStyles, useTheme } from '@/hooks/use-theme';

const NOTICES_URL = 'https://www.harzer-wandernadel.de/defektmeldungen/';

/** Short German reason why an entry has no confirmed map position. */
export function unlocatedReason(stamp: Pick<UnlocatedSpecialStamp, 'locationStatus' | 'availability'>) {
  if (stamp.locationStatus === 'mobile') return 'Mobiler Stempel ohne festen Ort';
  if (stamp.availability === 'withdrawn') return 'Entfallen';
  if (stamp.availability === 'unknown') return 'Verfügbarkeit und Standort unklar';
  return 'Koordinaten nicht bestätigt';
}

const SOURCE_HOSTS = new Set(['harzer-wandernadel.de', 'www.harzer-wandernadel.de']);

/** Only official HTTPS source pages of the Harzer Wandernadel may be opened from the catalogue. */
export function isTrustedSourceUrl(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && SOURCE_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

/** DB state of an entry when it cannot be opened in the app, otherwise null. */
export function unlocatedDbStatus(stamp: Pick<UnlocatedSpecialStamp, 'stampId'>, conflict: boolean) {
  if (conflict) return 'Konflikt mit bestehendem Eintrag';
  return stamp.stampId ? null : 'Noch nicht in der DB';
}

function UnlocatedList({ stamps, conflictKeys }: { stamps: UnlocatedSpecialStamp[]; conflictKeys: Set<string> }) {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const [linkError, setLinkError] = useState('');
  function openSource(url: string) {
    if (!isTrustedSourceUrl(url)) {
      setLinkError('Die Quelle ist keine geprüfte Seite der Harzer Wandernadel und wird nicht geöffnet.');
      return;
    }
    setLinkError('');
    Linking.openURL(url).catch(() => setLinkError('Die Quellseite konnte nicht geöffnet werden.'));
  }
  return <View style={styles.list}>
    <Text style={styles.hint}>
      Die Liste beschreibt den versionierten Sonderstempel-Katalog, keine aktuelle Aufgabenliste: Standorte, die du in einer Stempelstelle bereits gepflegt hast, erscheinen hier trotzdem. Standorthinweise stehen auf der jeweils verlinkten Quellseite der Harzer Wandernadel, meist bei den dauerhaften Sonderstempeln mit Anschrift oder Öffnungszeiten. Zu entfallenen oder unklaren Stellen informieren die{' '}
      <Text accessibilityRole="link" onPress={() => openSource(NOTICES_URL)} style={styles.inlineLink}>Defektmeldungen</Text>.
      Einen bestätigten Standort trägst du in der Stempelstelle ein.
    </Text>
    {linkError ? <Text accessibilityRole="alert" style={styles.error}>{linkError}</Text> : null}
    {stamps.map(stamp => {
      const label = `${stamp.number === 'S' ? '' : stamp.number + ' · '}${stamp.name}`;
      const dbStatus = unlocatedDbStatus(stamp, conflictKeys.has(stamp.catalogKey));
      const openable = Boolean(stamp.stampId) && !dbStatus;
      const meta = [unlocatedReason(stamp), dbStatus].filter(Boolean).join(' · ');
      return <View key={stamp.catalogKey} style={styles.row}>
        <Pressable
          accessibilityHint={openable ? 'Öffnet die Stempelstelle zum Bearbeiten' : undefined}
          accessibilityLabel={`${label}, ${meta}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: !openable }}
          disabled={!openable}
          onPress={() => openable && router.push(`/admin/stamps/${stamp.stampId}` as never)}
          style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>{label}</Text>
            <Text style={[styles.rowMeta, dbStatus?.startsWith('Konflikt') && styles.rowConflict]}>{meta}</Text>
          </View>
          {openable ? <Feather color={colors.buddy.icon} name="chevron-right" size={18} /> : null}
        </Pressable>
        <Pressable accessibilityLabel={`Quelle zu ${stamp.name} öffnen`} accessibilityRole="link" hitSlop={8} onPress={() => openSource(stamp.sourceUrl)} style={styles.sourceLink}>
          <Feather color={colors.buddy.link} name="external-link" size={14} />
          <Text style={styles.sourceText}>Quelle</Text>
        </Pressable>
      </View>;
    })}
  </View>;
}

export function AdminSpecialStampsPanel() {
  const styles = useStyles();
  const { accessToken, isOffline, canPerformWrites } = useAuth();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SpecialStampInitialization | null>(null);
  const [error, setError] = useState('');
  const [showUnlocated, setShowUnlocated] = useState(false);
  const disabled = busy || isOffline || !canPerformWrites || !accessToken;
  async function run(preview: boolean) {
    if (disabled || !accessToken) return;
    setBusy(true); setError('');
    try {
      setResult(await initializeSpecialStamps(accessToken, preview));
      if (!preview) await client.invalidateQueries();
    } catch (e) { setError(e instanceof Error ? e.message : 'Initialisierung fehlgeschlagen.'); }
    finally { setBusy(false); }
  }
  return <View style={styles.card}>
    <Text style={styles.title}>Sonderstempel initialisieren</Text>
    <Text style={styles.body}>Ergänzt die offiziell belegten Sonder- und Themenstempel. Vorhandene Einträge, Besuche und Meldungen bleiben erhalten. Wiederholung legt keine Duplikate an.</Text>
    <Pressable accessibilityRole="button" disabled={Boolean(disabled)} onPress={() => void run(true)} style={styles.button}>
      <Text style={styles.link}>{busy ? 'Bitte warten …' : 'Katalog prüfen (Vorschau)'}</Text>
    </Pressable>
    {result ? <>
      <Text style={styles.body}>{result.total} im Katalog · {result.existing} vorhanden · {result.preview ? result.pending + ' fehlen' : result.created + ' angelegt'}</Text>
      <Text style={styles.body}>{result.withoutCoordinates} ohne festen bestätigten Kartenstandort. Quellenstand: {result.checkedAt}.</Text>
      {result.unlocated?.length ? <>
        <PageButton
          expanded={showUnlocated}
          icon={showUnlocated ? 'chevron-up' : 'chevron-down'}
          label={showUnlocated ? 'Liste ausblenden' : `${result.unlocated.length} Sonderstempel ohne Standort anzeigen`}
          onPress={() => setShowUnlocated(value => !value)}
          variant="secondary"
        />
        {showUnlocated ? <UnlocatedList conflictKeys={new Set(result.conflicts.map(entry => entry.catalogKey))} stamps={result.unlocated} /> : null}
      </> : null}
      {result.conflicts.map(entry => <Text key={entry.catalogKey} style={styles.error}>Konflikt prüfen: {entry.name}. Bestehender Eintrag wurde nicht verändert.</Text>)}
    </> : null}
    <Pressable accessibilityRole="button" disabled={Boolean(disabled)} onPress={() => void run(false)} style={[styles.button, styles.primary, disabled && styles.disabled]}>
      <Text style={styles.primaryText}>Fehlende Sonderstempel in der DB anlegen</Text>
    </Pressable>
    {isOffline ? <Text style={styles.error}>Nur online verfügbar.</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>;
}
const useStyles = themedStyles((colors) => ({
  card: { borderRadius: 18, padding: 18, backgroundColor: colors.fill('#fff'), gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink('#4c3769') }, body: { color: colors.ink('#525c55'), lineHeight: 21 },
  button: { borderRadius: 12, padding: 14, backgroundColor: colors.fill('#f0eaf7') }, link: { color: colors.ink('#68458f'), fontWeight: '700' },
  primary: { backgroundColor: colors.fill('#7851a9') }, primaryText: { color: colors.ink('#fff'), fontWeight: '700' },
  disabled: { opacity: 0.5 }, error: { color: colors.ink('#a13e36') },
  list: { gap: 8 },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 20 },
  inlineLink: { color: colors.buddy.link, fontWeight: '700', textDecorationLine: 'underline' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.buddy.border, backgroundColor: colors.buddy.tile, paddingRight: 10 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingLeft: 12, minHeight: 48 },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { color: colors.buddy.titleText, fontWeight: '600' },
  rowMeta: { color: colors.buddy.hint, fontSize: 12, lineHeight: 18 },
  rowConflict: { color: colors.buddy.error },
  sourceLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 4 },
  sourceText: { color: colors.buddy.link, fontWeight: '700' },
  pressed: { opacity: 0.88 },
}));

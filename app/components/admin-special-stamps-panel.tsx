import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { initializeSpecialStamps, type SpecialStampInitialization, type UnlocatedSpecialStamp } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const NOTICES_URL = 'https://www.harzer-wandernadel.de/defektmeldungen/';

/** Short German reason why an entry has no confirmed map position. */
export function unlocatedReason(stamp: Pick<UnlocatedSpecialStamp, 'locationStatus' | 'availability'>) {
  if (stamp.locationStatus === 'mobile') return 'Mobiler Stempel ohne festen Ort';
  if (stamp.availability === 'withdrawn') return 'Entfallen';
  if (stamp.availability === 'unknown') return 'Verfügbarkeit und Standort unklar';
  return 'Koordinaten nicht bestätigt';
}

function openUrl(url: string) { void Linking.openURL(url).catch(() => {}); }

function UnlocatedList({ stamps }: { stamps: UnlocatedSpecialStamp[] }) {
  const router = useRouter();
  return <View style={styles.list}>
    <Text style={styles.hint}>
      Standorthinweise stehen auf der jeweils verlinkten Quellseite der Harzer Wandernadel, meist bei den dauerhaften Sonderstempeln mit Anschrift oder Öffnungszeiten. Zu entfallenen oder unklaren Stellen informieren die{' '}
      <Text accessibilityRole="link" onPress={() => openUrl(NOTICES_URL)} style={styles.inlineLink}>Defektmeldungen</Text>.
      Einen bestätigten Standort trägst du in der Stempelstelle ein.
    </Text>
    {stamps.map(stamp => {
      const label = `${stamp.number === 'S' ? '' : stamp.number + ' · '}${stamp.name}`;
      return <View key={stamp.catalogKey} style={styles.row}>
        <Pressable
          accessibilityHint={stamp.stampId ? 'Öffnet die Stempelstelle zum Bearbeiten' : undefined}
          accessibilityLabel={`${label}, ${unlocatedReason(stamp)}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: !stamp.stampId }}
          disabled={!stamp.stampId}
          onPress={() => stamp.stampId && router.push(`/admin/stamps/${stamp.stampId}` as never)}
          style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>{label}</Text>
            <Text style={styles.rowMeta}>{unlocatedReason(stamp)}{stamp.stampId ? '' : ' · noch nicht in der DB'}</Text>
          </View>
          {stamp.stampId ? <Feather color="#68458f" name="chevron-right" size={18} /> : null}
        </Pressable>
        <Pressable accessibilityLabel={`Quelle zu ${stamp.name} öffnen`} accessibilityRole="link" hitSlop={8} onPress={() => openUrl(stamp.sourceUrl)} style={styles.sourceLink}>
          <Feather color="#68458f" name="external-link" size={14} />
          <Text style={styles.link}>Quelle</Text>
        </Pressable>
      </View>;
    })}
  </View>;
}

export function AdminSpecialStampsPanel() {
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
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showUnlocated }}
          onPress={() => setShowUnlocated(value => !value)}
          style={[styles.button, styles.toggle]}>
          <Text style={styles.link}>{showUnlocated ? 'Liste ausblenden' : `${result.unlocated.length} Sonderstempel ohne Standort anzeigen`}</Text>
          <Feather color="#68458f" name={showUnlocated ? 'chevron-up' : 'chevron-down'} size={18} />
        </Pressable>
        {showUnlocated ? <UnlocatedList stamps={result.unlocated} /> : null}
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
const styles = StyleSheet.create({
  card: { borderRadius: 18, padding: 18, backgroundColor: '#fff', gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: '#4c3769' }, body: { color: '#525c55', lineHeight: 21 },
  button: { borderRadius: 12, padding: 14, backgroundColor: '#f0eaf7' }, link: { color: '#68458f', fontWeight: '700' },
  primary: { backgroundColor: '#7851a9' }, primaryText: { color: '#fff', fontWeight: '700' },
  disabled: { opacity: 0.5 }, error: { color: '#a13e36' },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  list: { gap: 8 },
  hint: { color: '#525c55', fontSize: 13, lineHeight: 20 },
  inlineLink: { color: '#68458f', fontWeight: '700', textDecorationLine: 'underline' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: '#e6dff0', paddingRight: 10 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingLeft: 12, minHeight: 48 },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { color: '#2f2a3a', fontWeight: '600' },
  rowMeta: { color: '#5d6755', fontSize: 12, lineHeight: 18 },
  sourceLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 4 },
  pressed: { opacity: 0.88 },
});

import { Image } from 'expo-image';
import { Link } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { PageButton, PageCard, PageShell } from '@/components/page-shell';
import { BuddyColors, Fonts } from '@/constants/theme';
import { useAuth, useAdminAccess } from '@/lib/auth';
import {
  closeReport,
  fetchContentReports,
  fetchPendingProfilePictures,
  moderateReportedUser,
  reviewProfilePicture,
  type PendingProfilePicture,
} from '@/lib/api';
import { buildAuthenticatedImageSource } from '@/lib/images';

type Report = Awaited<ReturnType<typeof fetchContentReports>>[number];
type LoadState = 'loading' | 'loaded' | 'failed';

export default function ModerationScreen() {
  const { getValidAccessToken, isOffline } = useAuth();
  const { isAdmin } = useAdminAccess();
  const [pictures, setPictures] = useState<PendingProfilePicture[]>([]);
  const [rows, setRows] = useState<Report[]>([]);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte erneut anmelden.');
      const [nextPictures, nextRows] = await Promise.all([
        fetchPendingProfilePictures(token), fetchContentReports(token),
      ]);
      setPictures(nextPictures);
      setRows(nextRows);
    } finally {
      setLoading(false);
    }
  }, [getValidAccessToken]);

  useEffect(() => {
    if (!isAdmin || isOffline) return;
    void reload().catch(error => setMessage(String(error)));
  }, [isAdmin, isOffline, reload]);

  async function run(action: (token: string) => Promise<string>) {
    setBusy(true);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte erneut anmelden.');
      setMessage(await action(token));
      setSelected('');
      await reload();
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || isOffline;
  return (
    <PageShell
      title="Moderation"
      eyebrow="Administration"
      fallbackHref="/admin"
      subtitle="Neue Profilbilder sehen andere erst nach deiner Freigabe. Bitte prüfe die Warteschlange und Meldungen mindestens täglich.">
      {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}
      {!isAdmin ? <Text style={styles.body}>Administratorzugang erforderlich.</Text> : (
        <>
          <PageButton label={loading ? 'Wird aktualisiert …' : 'Liste aktualisieren'} icon="refresh-cw"
            disabled={disabled || loading} onPress={() => void reload().catch(error => setMessage(String(error)))} />
          <Text accessibilityRole="header" style={styles.section}>Profilbilder zur Freigabe</Text>
          {pictures.length === 0 ? <Text style={styles.body}>Keine Profilbilder warten auf eine Prüfung.</Text> : null}
          {pictures.map(entry => (
            <PicturePreview key={`${entry.ID}:${entry.pendingPictureHash}`} entry={entry} disabled={disabled}
              onReview={approve => void run(token => reviewProfilePicture(token, entry, approve))} />
          ))}

          <Text accessibilityRole="header" style={styles.section}>Inhaltsmeldungen</Text>
          {rows.length === 0 ? <Text style={styles.body}>Keine Meldungen vorhanden.</Text> : null}
          {rows.map(row => (
            <PageCard key={row.ID} style={styles.card}>
              <Text style={styles.hint}>{row.status} · {row.targetUser}</Text>
              <Text selectable style={styles.body}>{row.reason}</Text>
              <Link href={`/profile/${encodeURIComponent(row.targetUser)}` as never} style={styles.link}>Profil prüfen</Link>
              {row.status === 'open' ? (
                <>
                  <PageButton
                    variant="secondary"
                    disabled={disabled}
                    label={selected === `close:${row.ID}` ? 'Bestätigen: Meldung abschließen' : 'Ohne Maßnahme abschließen'}
                    onPress={() => selected === `close:${row.ID}` ? void run(token => closeReport(token, row.ID)) : setSelected(`close:${row.ID}`)} />
                  <PageButton
                    variant="danger"
                    disabled={disabled}
                    label={selected === row.ID ? 'Bestätigen: Bild und Namen entfernen, Veröffentlichungen sperren' : 'Nach Prüfung Inhalte entfernen'}
                    onPress={() => selected === row.ID ? void run(token => moderateReportedUser(token, row.ID)) : setSelected(row.ID)} />
                </>
              ) : null}
            </PageCard>
          ))}
        </>
      )}
    </PageShell>
  );
}

// Large preview of exactly the submitted image. Approval is possible only after it loaded.
function PicturePreview({ entry, disabled, onReview }: {
  entry: PendingProfilePicture;
  disabled: boolean;
  onReview: (approve: boolean) => void;
}) {
  const { accessToken } = useAuth();
  const [state, setState] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);
  const name = entry.name || entry.ID;
  return (
    <PageCard style={styles.card}>
      <View style={styles.preview}>
        <Image
          key={attempt}
          accessibilityLabel={`Eingereichtes Profilbild von ${name}`}
          cachePolicy="none"
          contentFit="contain"
          source={buildAuthenticatedImageSource(entry.pendingPicture, accessToken, { width: 512 })}
          style={StyleSheet.absoluteFill}
          onLoad={() => setState('loaded')}
          onError={() => setState('failed')}
        />
        {state === 'loading' ? <ActivityIndicator color={BuddyColors.icon} /> : null}
        {state === 'failed' ? (
          <Text accessibilityRole="alert" style={styles.error}>
            Das Bild konnte nicht geladen werden. Ohne geprüftes Bild ist keine Freigabe möglich.
          </Text>
        ) : null}
      </View>
      <Text style={styles.cardTitle}>{name}</Text>
      <Text style={styles.hint}>
        {entry.pendingPictureSince
          ? `Eingereicht am ${new Date(entry.pendingPictureSince).toLocaleString('de-DE')}. `
          : ''}
        {entry.picture ? 'Bis zur Freigabe sehen andere das bisherige Bild.' : 'Bis zur Freigabe sehen andere kein Bild.'}
      </Text>
      {state === 'failed' ? (
        <PageButton label="Erneut laden" variant="secondary" icon="refresh-cw"
          onPress={() => { setState('loading'); setAttempt(value => value + 1); }} />
      ) : null}
      <View style={styles.actions}>
        <PageButton label="Freigeben" variant="secondary" icon="check" disabled={disabled || state !== 'loaded'}
          accessibilityLabel={`Profilbild von ${name} freigeben`} onPress={() => onReview(true)} style={styles.action} />
        <PageButton label="Ablehnen" variant="danger" icon="x" disabled={disabled}
          accessibilityLabel={`Profilbild von ${name} ablehnen und löschen`} onPress={() => onReview(false)} style={styles.action} />
      </View>
    </PageCard>
  );
}

const styles = StyleSheet.create({
  section: { fontFamily: Fonts.serif, fontSize: 22, lineHeight: 28, color: BuddyColors.titleText, marginTop: 8 },
  card: { gap: 12 },
  preview: {
    aspectRatio: 1, width: '100%', maxWidth: 360, alignSelf: 'center', borderRadius: 16, overflow: 'hidden',
    backgroundColor: BuddyColors.illustration, alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  cardTitle: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: BuddyColors.titleText },
  body: { fontSize: 15, lineHeight: 23, color: BuddyColors.body },
  hint: { fontSize: 13, lineHeight: 20, color: BuddyColors.hint },
  error: { fontSize: 14, lineHeight: 20, color: BuddyColors.error, textAlign: 'center' },
  message: { fontSize: 14, lineHeight: 20, color: BuddyColors.titleText },
  link: { fontSize: 14, fontWeight: '600', color: BuddyColors.link },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
});

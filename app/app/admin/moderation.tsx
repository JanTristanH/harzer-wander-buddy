import { Link } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FriendAvatar } from '@/components/friends-list';
import { PageButton, PageCard, PageShell } from '@/components/page-shell';
import { BuddyColors, Fonts } from '@/constants/theme';
import { useAuth, useAdminAccess } from '@/lib/auth';
import {
  fetchContentReports,
  fetchPendingProfilePictures,
  moderateReportedUser,
  reviewProfilePicture,
  type PendingProfilePicture,
} from '@/lib/api';

type Report = Awaited<ReturnType<typeof fetchContentReports>>[number];

export default function ModerationScreen() {
  const { getValidAccessToken, isOffline } = useAuth();
  const { isAdmin } = useAdminAccess();
  const [pictures, setPictures] = useState<PendingProfilePicture[]>([]);
  const [rows, setRows] = useState<Report[]>([]);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const token = await getValidAccessToken();
    if (!token) throw new Error('Bitte erneut anmelden.');
    const [nextPictures, nextRows] = await Promise.all([
      fetchPendingProfilePictures(token), fetchContentReports(token),
    ]);
    setPictures(nextPictures);
    setRows(nextRows);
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
          <Text accessibilityRole="header" style={styles.section}>Profilbilder zur Freigabe</Text>
          {pictures.length === 0 ? <Text style={styles.body}>Keine Profilbilder warten auf eine Prüfung.</Text> : null}
          {pictures.map((row, index) => (
            <PageCard key={`${row.ID}:${row.pendingPicture}`} style={styles.card}>
              <View style={styles.pictureRow}>
                <FriendAvatar image={row.pendingPicture} index={index} name={row.name} size={96} radius={24} />
                <View style={styles.pictureText}>
                  <Text style={styles.cardTitle}>{row.name || row.ID}</Text>
                  <Text style={styles.hint}>
                    {row.pendingPictureSince
                      ? `Eingereicht am ${new Date(row.pendingPictureSince).toLocaleString('de-DE')}`
                      : 'Eingereicht'}
                  </Text>
                  <Text style={styles.hint}>
                    {row.picture ? 'Bis zur Freigabe sehen andere das bisherige Bild.' : 'Bis zur Freigabe sehen andere kein Bild.'}
                  </Text>
                </View>
              </View>
              <View style={styles.actions}>
                <PageButton label="Freigeben" variant="secondary" icon="check" disabled={disabled}
                  accessibilityLabel={`Profilbild von ${row.name || row.ID} freigeben`}
                  onPress={() => void run(token => reviewProfilePicture(token, row.ID, row.pendingPicture, true))}
                  style={styles.action} />
                <PageButton label="Ablehnen" variant="danger" icon="x" disabled={disabled}
                  accessibilityLabel={`Profilbild von ${row.name || row.ID} ablehnen und löschen`}
                  onPress={() => void run(token => reviewProfilePicture(token, row.ID, row.pendingPicture, false))}
                  style={styles.action} />
              </View>
            </PageCard>
          ))}

          <Text accessibilityRole="header" style={styles.section}>Inhaltsmeldungen</Text>
          {rows.length === 0 ? <Text style={styles.body}>Keine Meldungen vorhanden.</Text> : null}
          {rows.map(row => (
            <PageCard key={row.ID} style={styles.card}>
              <Text style={styles.hint}>{row.status} · {row.targetUser}</Text>
              <Text selectable style={styles.body}>{row.reason}</Text>
              <Link href={`/profile/${encodeURIComponent(row.targetUser)}` as never} style={styles.link}>Profil prüfen</Link>
              {row.status === 'open' ? (
                <PageButton
                  variant="danger"
                  disabled={disabled}
                  label={selected === row.ID ? 'Bestätigen: Bild und Namen entfernen, Veröffentlichungen sperren' : 'Nach Prüfung Inhalte entfernen'}
                  onPress={() => selected === row.ID ? void run(token => moderateReportedUser(token, row.ID)) : setSelected(row.ID)} />
              ) : null}
            </PageCard>
          ))}
        </>
      )}
    </PageShell>
  );
}

const styles = StyleSheet.create({
  section: { fontFamily: Fonts.serif, fontSize: 22, lineHeight: 28, color: BuddyColors.titleText, marginTop: 8 },
  card: { gap: 12 },
  pictureRow: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  pictureText: { flex: 1, gap: 4 },
  cardTitle: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: BuddyColors.titleText },
  body: { fontSize: 15, lineHeight: 23, color: BuddyColors.body },
  hint: { fontSize: 13, lineHeight: 20, color: BuddyColors.hint },
  message: { fontSize: 14, lineHeight: 20, color: BuddyColors.titleText },
  link: { fontSize: 14, fontWeight: '600', color: BuddyColors.link },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
});

import { Image } from 'expo-image';
import { Link } from 'expo-router';
import React, { useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { ModerationDecisionForm, ModerationDecisionList, RestrictedProfileList } from '@/components/moderation-decision';
import { PageButton, PageCard, PageShell } from '@/components/page-shell';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useAuth, useAdminAccess } from '@/lib/auth';
import {
  closeReport,
  fetchContentReports,
  fetchModerationDecisions,
  fetchPendingProfilePictures,
  fetchRestrictedProfiles,
  liftContentRestriction,
  moderateReportedUser,
  previewModerationDecision,
  retryModerationDecision,
  reviewProfilePicture,
  type ModerationDecision,
  type PendingProfilePicture,
  type RestrictedProfile,
} from '@/lib/api';
import { buildAuthenticatedImageSource } from '@/lib/images';

type Report = Awaited<ReturnType<typeof fetchContentReports>>[number];
type LoadState = 'loading' | 'loaded' | 'failed';

export default function ModerationScreen() {
  const styles = useStyles();
  const { getValidAccessToken, isOffline } = useAuth();
  const { isAdmin } = useAdminAccess();
  const [pictures, setPictures] = useState<PendingProfilePicture[]>([]);
  const [rows, setRows] = useState<Report[]>([]);
  const [decisions, setDecisions] = useState<ModerationDecision[]>([]);
  const [restricted, setRestricted] = useState<RestrictedProfile[]>([]);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte erneut anmelden.');
      const [nextPictures, nextRows, nextDecisions, nextRestricted] = await Promise.all([
        fetchPendingProfilePictures(token), fetchContentReports(token), fetchModerationDecisions(token),
        fetchRestrictedProfiles(token),
      ]);
      setPictures(nextPictures);
      setRows(nextRows);
      setDecisions(nextDecisions);
      setRestricted(nextRestricted);
    } finally {
      setLoading(false);
    }
  }, [getValidAccessToken]);

  useEffect(() => {
    if (!isAdmin || isOffline) return;
    void reload().catch(error => setMessage(String(error)));
  }, [isAdmin, isOffline, reload]);

  async function requireToken() {
    const token = await getValidAccessToken();
    if (!token) throw new Error('Bitte erneut anmelden.');
    return token;
  }

  // Rejects only if the action itself failed, so a decision form keeps its text.
  async function perform(action: (token: string) => Promise<string>) {
    setBusy(true);
    try {
      setMessage(await action(await requireToken()));
      setSelected('');
      await reload().catch(error => setMessage(String(error)));
    } finally {
      setBusy(false);
    }
  }
  const run = (action: (token: string) => Promise<string>) => perform(action).catch(error => setMessage(String(error)));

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
              rejecting={selected === entry.ID}
              onApprove={() => void run(token => reviewProfilePicture(token, entry, true))}
              onReject={() => setSelected(entry.ID)}>
              <ModerationDecisionForm
                confirmLabel="Bild ablehnen und löschen"
                disabled={disabled}
                onCancel={() => setSelected('')}
                onPreview={async reason => previewModerationDecision(await requireToken(), reason)}
                onSubmit={reason => perform(token => reviewProfilePicture(token, entry, false, reason))} />
            </PicturePreview>
          ))}

          <Text accessibilityRole="header" style={styles.section}>Inhaltsmeldungen</Text>
          {rows.length === 0 ? <Text style={styles.body}>Keine Meldungen vorhanden.</Text> : null}
          {rows.map(row => (
            <PageCard key={row.ID} style={styles.card}>
              <Text style={styles.hint}>{row.status} · {row.targetUser}</Text>
              <Text selectable style={styles.body}>{row.reason}</Text>
              <Link href={`/profile/${encodeURIComponent(row.targetUser)}` as never} style={styles.link}>Profil prüfen</Link>
              {row.status === 'open' && selected !== row.ID ? (
                <>
                  <PageButton
                    variant="secondary"
                    disabled={disabled}
                    label={selected === `close:${row.ID}` ? 'Bestätigen: Meldung abschließen' : 'Ohne Maßnahme abschließen'}
                    onPress={() => selected === `close:${row.ID}` ? void run(token => closeReport(token, row.ID)) : setSelected(`close:${row.ID}`)} />
                  <PageButton
                    variant="danger"
                    disabled={disabled}
                    label="Nach Prüfung Inhalte entfernen"
                    onPress={() => setSelected(row.ID)} />
                </>
              ) : null}
              {row.status === 'open' && selected === row.ID ? (
                <ModerationDecisionForm
                  confirmLabel="Bild und Namen entfernen, Veröffentlichungen sperren"
                  disabled={disabled}
                  onCancel={() => setSelected('')}
                  onPreview={async reason => previewModerationDecision(await requireToken(), reason, row.ID)}
                  onSubmit={reason => perform(token => moderateReportedUser(token, row.ID, reason))} />
              ) : null}
            </PageCard>
          ))}

          <Text accessibilityRole="header" style={styles.section}>Gesperrte Konten</Text>
          <RestrictedProfileList profiles={restricted} disabled={disabled}
            onLift={(profile, reason) => perform(token => liftContentRestriction(token, profile.ID, reason))} />

          <Text accessibilityRole="header" style={styles.section}>Entscheidungen und Benachrichtigungen</Text>
          <ModerationDecisionList decisions={decisions} disabled={disabled}
            onRetry={decision => void run(token => retryModerationDecision(token, decision.ID))} />
        </>
      )}
    </PageShell>
  );
}

// Large preview of exactly the submitted image. Approval is possible only after it loaded.
function PicturePreview({ entry, disabled, rejecting, onApprove, onReject, children }: PropsWithChildren<{
  entry: PendingProfilePicture;
  disabled: boolean;
  rejecting: boolean;
  onApprove: () => void;
  onReject: () => void;
}>) {
  const colors = useTheme();
  const styles = useStyles();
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
        {state === 'loading' ? <ActivityIndicator color={colors.buddy.icon} /> : null}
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
      {rejecting ? children : <View style={styles.actions}>
        <PageButton label="Freigeben" variant="secondary" icon="check" disabled={disabled || state !== 'loaded'}
          accessibilityLabel={`Profilbild von ${name} freigeben`} onPress={onApprove} style={styles.action} />
        <PageButton label="Ablehnen" variant="danger" icon="x" disabled={disabled}
          accessibilityLabel={`Profilbild von ${name} ablehnen und löschen`} onPress={onReject} style={styles.action} />
      </View>}
    </PageCard>
  );
}

const useStyles = themedStyles((colors) => ({
  section: { fontFamily: Fonts.serif, fontSize: 22, lineHeight: 28, color: colors.buddy.titleText, marginTop: 8 },
  card: { gap: 12 },
  preview: {
    aspectRatio: 1, width: '100%', maxWidth: 360, alignSelf: 'center', borderRadius: 16, overflow: 'hidden',
    backgroundColor: colors.buddy.illustration, alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  cardTitle: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: colors.buddy.titleText },
  body: { fontSize: 15, lineHeight: 23, color: colors.buddy.body },
  hint: { fontSize: 13, lineHeight: 20, color: colors.buddy.hint },
  error: { fontSize: 14, lineHeight: 20, color: colors.buddy.error, textAlign: 'center' },
  message: { fontSize: 14, lineHeight: 20, color: colors.buddy.titleText },
  link: { fontSize: 14, fontWeight: '600', color: colors.buddy.link },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
}));

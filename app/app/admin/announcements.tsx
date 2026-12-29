import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { AdminGuard } from '@/components/admin-guard';
import { AdminScreen } from '@/components/admin-screen';
import { BackButton } from '@/components/page-shell';
import { fetchAppAnnouncement, HttpStatusError, publishAppAnnouncement, withdrawAppAnnouncement } from '@/lib/api';
import { androidStoreUrl, appAnnouncementKey, isAppVersion, type AppAnnouncementInput } from '@/lib/app-announcement';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm-action';

const modes = [
  { value: 'info', label: 'Info für alle' },
  { value: 'recommended', label: 'Update empfehlen' },
  { value: 'required', label: 'Update verlangen' },
] as const;
const platforms = [
  { value: 'android', label: 'Android' },
  { value: 'ios', label: 'iOS' },
  { value: 'both', label: 'Android und iOS' },
] as const;

function platformLabel(value: AppAnnouncementInput['platform']) {
  return platforms.find(item => item.value === value)?.label;
}

function mutationError(error: unknown) {
  if (error instanceof HttpStatusError && error.status === 403) return 'Nur Admins dürfen Meldungen verwalten.';
  if (error instanceof HttpStatusError && [400, 409].includes(error.status)) {
    try {
      return (JSON.parse(error.body).error?.message as string) || 'Prüfe deine Eingaben.';
    } catch {
      return 'Prüfe deine Eingaben und versuche es erneut.';
    }
  }
  return 'Die Änderung konnte nicht gespeichert werden. Versuche es erneut.';
}

export default function AdminAnnouncementsRoute() {
  return <AdminGuard><AdminAnnouncements /></AdminGuard>;
}

function AdminAnnouncements() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { accessToken, canPerformWrites, isOffline } = useAuth();
  const [mode, setMode] = useState<AppAnnouncementInput['mode']>('info');
  const [platform, setPlatform] = useState<NonNullable<AppAnnouncementInput['platform']>>('android');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetVersion, setTargetVersion] = useState('');
  const [iosStoreUrl, setIosStoreUrl] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const active = useQuery({
    queryKey: appAnnouncementKey,
    queryFn: fetchAppAnnouncement,
    enabled: !isOffline,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: async (change: { input: AppAnnouncementInput } | { revision: string }) => {
      if (!accessToken) throw new Error('Anmeldung erforderlich');
      if ('input' in change) {
        await publishAppAnnouncement(accessToken, change.input);
      } else {
        await withdrawAppAnnouncement(accessToken, change.revision);
      }
    },
    onSuccess: async (_result, change) => {
      await queryClient.invalidateQueries({ queryKey: appAnnouncementKey });
      setFeedback({ text: 'input' in change ? 'Meldung veröffentlicht.' : 'Meldung zurückgezogen.' });
    },
    onError: (error) => {
      setFeedback({ text: mutationError(error), error: true });
      if (error instanceof HttpStatusError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: appAnnouncementKey });
      }
    },
  });

  const isUpdate = mode !== 'info';
  const version = targetVersion.trim();
  const storeUrl = platform === 'android' ? androidStoreUrl : iosStoreUrl.trim();
  const ready = !!accessToken && canPerformWrites && !isOffline && !mutation.isPending && active.isSuccess;
  const canPublish = ready && !!title.trim() && !!message.trim() && (!isUpdate || (isAppVersion(version) && !!storeUrl));

  function publish() {
    const input = {
      title: title.trim(), message: message.trim(), mode,
      platform: isUpdate ? platform : null,
      targetVersion: isUpdate ? version : null,
      storeUrl: isUpdate ? storeUrl : null,
    };
    const send = () => {
      setFeedback(undefined);
      mutation.mutate({ input });
    };
    const replacement = active.data ? ' Die aktuell aktive Meldung wird ersetzt.' : '';
    confirmAction({
      title: mode === 'required' ? 'Pflichtupdate veröffentlichen?' : 'Meldung veröffentlichen?',
      message: mode === 'required'
        ? `Installationen auf ${platformLabel(platform)} unter ${version} werden online gesperrt. Prüfe, dass das Update in den gewählten Stores verfügbar ist.${replacement}`
        : `${isUpdate ? 'Ältere Installationen auf der gewählten Plattform sehen den Update-Hinweis.' : 'Die Meldung erscheint in der App und in der Web-App.'}${replacement}`,
      confirmText: 'Veröffentlichen',
      onConfirm: send,
    });
  }

  return (
    <AdminScreen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <BackButton onPress={() => router.back()} />
        <Text accessibilityRole="header" style={styles.title}>App-Mitteilungen</Text>

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>Aktive Meldung</Text>
          {isOffline ? <Text style={styles.copy}>Verbinde dich mit dem Internet, um Meldungen zu verwalten.</Text>
            : active.isError ? <Text style={styles.error}>Die aktive Meldung konnte nicht geladen werden.</Text>
            : active.isPending ? <Text style={styles.copy}>Wird geladen …</Text>
            : active.data ? (
              <>
                <Text style={styles.label}>{active.data.title}</Text>
                <Text style={styles.copy}>{active.data.message}</Text>
                <Text style={styles.copy}>
                  {modes.find(item => item.value === active.data?.mode)?.label}
                  {active.data.targetVersion ? ` · ${platformLabel(active.data.platform)} unter ${active.data.targetVersion}` : ''}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={!ready}
                  onPress={() => {
                    if (!active.data) return;
                    const { revision } = active.data;
                    confirmAction({
                      title: 'Meldung zurückziehen?',
                      message: 'Beim nächsten Abruf wird sie aus der App entfernt.',
                      confirmText: 'Zurückziehen',
                      onConfirm: () => mutation.mutate({ revision }),
                    });
                  }}
                  style={[styles.button, styles.outline, !ready && styles.disabled]}>
                  <Text style={styles.secondaryText}>Zurückziehen</Text>
                </Pressable>
              </>
            ) : <Text style={styles.copy}>Derzeit ist keine Meldung aktiv.</Text>}
        </View>

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>Neue Meldung</Text>
          <ChoiceRow choices={modes} selected={mode} onSelect={setMode} />
          {isUpdate ? (
            <>
              <Text style={styles.label}>Plattform</Text>
              <ChoiceRow choices={platforms} selected={platform} onSelect={setPlatform} />
              <Text style={styles.label}>Zielversion</Text>
              <Text style={styles.copy}>Installationen unter dieser Version erhalten den Hinweis.</Text>
              <TextInput placeholderTextColor={colors.buddy.placeholder} accessibilityLabel="Zielversion" maxLength={29} onChangeText={setTargetVersion} placeholder="z. B. 1.12.0" style={styles.input} value={targetVersion} />
              {platform !== 'android' ? (
                <>
                  <Text style={styles.label}>App-Store-Link</Text>
                  <TextInput placeholderTextColor={colors.buddy.placeholder} accessibilityLabel="App-Store-Link" autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={300} onChangeText={setIosStoreUrl} placeholder="https://apps.apple.com/…" style={styles.input} value={iosStoreUrl} />
                </>
              ) : null}
            </>
          ) : null}
          <Text style={styles.label}>Titel</Text>
          <TextInput accessibilityLabel="Titel" maxLength={80} onChangeText={setTitle} style={styles.input} value={title} />
          <Text style={styles.label}>Nachricht</Text>
          <TextInput accessibilityLabel="Nachricht" maxLength={500} multiline onChangeText={setMessage} style={[styles.input, styles.message]} value={message} />
          <Pressable accessibilityRole="button" disabled={!canPublish} onPress={publish} style={[styles.button, !canPublish && styles.disabled]}>
            <Text style={styles.primaryText}>{mutation.isPending ? 'Wird gespeichert …' : 'Veröffentlichen'}</Text>
          </Pressable>
          {feedback ? <Text accessibilityRole="alert" style={feedback.error ? styles.error : styles.copy}>{feedback.text}</Text> : null}
        </View>
      </ScrollView>
    </AdminScreen>
  );
}

function ChoiceRow<T extends string>({ choices, selected, onSelect }: {
  choices: readonly { value: T; label: string }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.choices}>
      {choices.map(({ value, label }) => (
        <Pressable
          key={value}
          accessibilityRole="button"
          accessibilityState={{ selected: selected === value }}
          onPress={() => onSelect(value)}
          style={[styles.choice, selected === value && styles.choiceActive]}>
          <Text style={styles.secondaryText}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  content: { alignSelf: 'center', width: '100%', maxWidth: 660, gap: 14, padding: 20, paddingBottom: 40 },
  title: { color: colors.ink('#1e2a1e'), fontSize: 28, fontWeight: '700' },
  card: { gap: 10, padding: 16, borderRadius: 18, backgroundColor: colors.fill('#ffffff') },
  heading: { color: colors.ink('#1e2a1e'), fontSize: 18, fontWeight: '700' },
  label: { color: colors.ink('#1e2a1e'), fontWeight: '700' },
  copy: { color: colors.ink('#445244'), lineHeight: 20 },
  error: { color: colors.ink('#9b3024'), lineHeight: 20 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: colors.line('#d6dfd6'), borderRadius: 20, paddingHorizontal: 12 },
  choiceActive: { backgroundColor: colors.fill('#e5f1e7'), borderColor: colors.line('#2e6b4b') },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong, borderRadius: 12, padding: 10, color: colors.ink('#1e2a1e') },
  message: { minHeight: 92, textAlignVertical: 'top' },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.fill('#2e6b4b'), padding: 10 },
  outline: { backgroundColor: colors.fill('#f0f5f0') },
  disabled: { opacity: 0.5 },
  primaryText: { color: colors.ink('#ffffff'), fontWeight: '700' },
  secondaryText: { color: colors.ink('#2e6b4b'), fontWeight: '700' },
}));

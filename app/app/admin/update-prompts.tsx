import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { AdminGuard } from '@/components/admin-guard';
import { AdminScreen } from '@/components/admin-screen';
import { UpdatePromptCard, UpdatePromptDialog } from '@/components/app-update-prompt-host';
import { BackButton } from '@/components/page-shell';
import { ThemeSwitch } from '@/components/ui/theme-switch';
import {
  deleteAppUpdatePrompt,
  fetchAdminAppUpdatePrompts,
  HttpStatusError,
  saveAppUpdatePrompt,
} from '@/lib/api';
import {
  adminAppUpdatePromptsKey,
  appUpdatePromptsKey,
  defaultUpdateActionLabel,
  type AppUpdatePrompt,
  type AppUpdatePromptInput,
} from '@/lib/app-update-prompt';
import { androidStoreUrl } from '@/lib/app-announcement';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm-action';
import { isValidVersionRange, matchesVersionRange } from '@/lib/version-range';

const modes = [
  { value: 'optional', label: 'Optional' },
  { value: 'required', label: 'Erzwungen' },
] as const;
const platforms = [
  { value: 'all', label: 'Android und iOS' },
  { value: 'android', label: 'Android' },
  { value: 'ios', label: 'iOS' },
] as const;

type Draft = {
  ID?: string;
  title: string;
  message: string;
  imageUrl: string;
  actionUrl: string;
  actionLabel: string;
  platform: AppUpdatePromptInput['platform'];
  versionRange: string;
  mode: AppUpdatePromptInput['mode'];
  active: boolean;
};

const emptyDraft: Draft = {
  title: '',
  message: '',
  imageUrl: '',
  actionUrl: androidStoreUrl,
  actionLabel: '',
  platform: 'android',
  versionRange: '',
  mode: 'optional',
  active: true,
};

function draftFrom(prompt: AppUpdatePrompt): Draft {
  return {
    ID: prompt.ID,
    title: prompt.title,
    message: prompt.message,
    imageUrl: prompt.imageUrl ?? '',
    actionUrl: prompt.actionUrl,
    actionLabel: prompt.actionLabel ?? '',
    platform: prompt.platform,
    versionRange: prompt.versionRange ?? '',
    mode: prompt.mode,
    active: prompt.active !== false,
  };
}

function isHttpsUrl(value: string) {
  return /^https:\/\/[^\s/]+\.[^\s]+$/i.test(value);
}

function labelOf<T extends string>(choices: readonly { value: T; label: string }[], value: T) {
  return choices.find(item => item.value === value)?.label ?? value;
}

function describeRange(range: string | null | undefined) {
  return range?.trim() ? `Versionen ${range.trim()}` : 'alle Versionen';
}

function mutationError(error: unknown) {
  if (error instanceof HttpStatusError && error.status === 403) return 'Nur Admins dürfen Update-Aufforderungen verwalten.';
  if (error instanceof HttpStatusError && [400, 404].includes(error.status)) return error.message;
  return 'Die Änderung konnte nicht gespeichert werden. Versuche es erneut.';
}

export default function AdminUpdatePromptsRoute() {
  return <AdminGuard><AdminUpdatePrompts /></AdminGuard>;
}

function AdminUpdatePrompts() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { accessToken, canPerformWrites, isOffline } = useAuth();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [testVersion, setTestVersion] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const list = useQuery({
    queryKey: adminAppUpdatePromptsKey,
    queryFn: () => fetchAdminAppUpdatePrompts(accessToken as string),
    enabled: !!accessToken && !isOffline,
    retry: false,
  });

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: adminAppUpdatePromptsKey }),
    queryClient.invalidateQueries({ queryKey: appUpdatePromptsKey }),
  ]);

  const save = useMutation({
    mutationFn: async (input: AppUpdatePromptInput & { ID?: string }) => {
      if (!accessToken) throw new Error('Anmeldung erforderlich');
      return saveAppUpdatePrompt(accessToken, input);
    },
    onSuccess: async (_result, input) => {
      await refresh();
      setDraft(emptyDraft);
      setFeedback({ text: input.ID ? 'Update-Aufforderung gespeichert.' : 'Update-Aufforderung angelegt.' });
    },
    onError: error => setFeedback({ text: mutationError(error), error: true }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (!accessToken) throw new Error('Anmeldung erforderlich');
      await deleteAppUpdatePrompt(accessToken, id);
    },
    onSuccess: async (_result, id) => {
      await refresh();
      if (draft.ID === id) setDraft(emptyDraft);
      setFeedback({ text: 'Update-Aufforderung gelöscht.' });
    },
    onError: error => setFeedback({ text: mutationError(error), error: true }),
  });

  const update = (patch: Partial<Draft>) => setDraft(previous => ({ ...previous, ...patch }));
  const rangeValid = isValidVersionRange(draft.versionRange);
  const imageValid = !draft.imageUrl.trim() || isHttpsUrl(draft.imageUrl.trim());
  const actionValid = isHttpsUrl(draft.actionUrl.trim());
  const busy = save.isPending || remove.isPending;
  const ready = !!accessToken && canPerformWrites && !isOffline && !busy;
  const canSave = ready && !!draft.title.trim() && !!draft.message.trim() && rangeValid && imageValid && actionValid;
  const preview = {
    title: draft.title.trim() || 'Titel der Update-Aufforderung',
    message: draft.message.trim() || 'Hier steht deine Nachricht an die Nutzer.',
    imageUrl: imageValid ? draft.imageUrl.trim() || null : null,
    actionUrl: draft.actionUrl.trim(),
    actionLabel: draft.actionLabel.trim() || null,
    mode: draft.mode,
  };

  function submit() {
    const input = {
      ...(draft.ID ? { ID: draft.ID } : {}),
      title: draft.title.trim(),
      message: draft.message.trim(),
      imageUrl: draft.imageUrl.trim() || null,
      actionUrl: draft.actionUrl.trim(),
      actionLabel: draft.actionLabel.trim() || null,
      platform: draft.platform,
      versionRange: draft.versionRange.trim() || null,
      mode: draft.mode,
      active: draft.active,
    };
    const send = () => {
      setFeedback(undefined);
      save.mutate(input);
    };
    if (!draft.active) return send();
    const target = `${labelOf(platforms, draft.platform)}, ${describeRange(input.versionRange)}`;
    confirmAction({
      title: draft.mode === 'required' ? 'Update erzwingen?' : 'Update-Aufforderung veröffentlichen?',
      message: draft.mode === 'required'
        ? `Betroffene Installationen (${target}) können die App online erst nach dem Update weiter nutzen. Prüfe, dass das Update im Store verfügbar ist.`
        : `Betroffene Installationen (${target}) sehen die Aufforderung und können sie schließen.`,
      confirmText: draft.mode === 'required' ? 'Erzwingen' : 'Veröffentlichen',
      destructive: draft.mode === 'required',
      onConfirm: send,
    });
  }

  function confirmDelete(prompt: AppUpdatePrompt) {
    confirmAction({
      title: 'Update-Aufforderung löschen?',
      message: `„${prompt.title}“ wird beim nächsten Abruf nicht mehr angezeigt.`,
      confirmText: 'Löschen',
      destructive: true,
      onConfirm: () => remove.mutate(prompt.ID),
    });
  }

  const testValue = testVersion.trim();

  return (
    <AdminScreen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <BackButton onPress={() => router.back()} />
        <Text accessibilityRole="header" style={styles.title}>Update-Aufforderungen</Text>
        <Text style={styles.copy}>
          Fordere Nutzer bestimmter App-Versionen zum Update auf. Erzwungene Aufforderungen sperren die App, bis das Update installiert ist.
        </Text>

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>Aufforderungen</Text>
          {isOffline ? <Text style={styles.copy}>Verbinde dich mit dem Internet, um Update-Aufforderungen zu verwalten.</Text>
            : list.isError ? <Text style={styles.error}>Die Update-Aufforderungen konnten nicht geladen werden.</Text>
            : list.isPending ? <Text style={styles.copy}>Wird geladen …</Text>
            : list.data.length === 0 ? <Text style={styles.copy}>Noch keine Update-Aufforderungen angelegt.</Text>
            : list.data.map(prompt => (
              <View key={prompt.ID} style={[styles.row, draft.ID === prompt.ID && styles.rowSelected]}>
                <View style={styles.rowCopy}>
                  <View style={styles.tags}>
                    <Tag tone={prompt.mode === 'required' ? 'danger' : 'default'} text={labelOf(modes, prompt.mode)} />
                    <Tag text={labelOf(platforms, prompt.platform)} />
                    {prompt.active ? null : <Tag tone="muted" text="Pausiert" />}
                  </View>
                  <Text style={styles.label}>{prompt.title}</Text>
                  <Text style={styles.meta}>{describeRange(prompt.versionRange)}</Text>
                </View>
                <View style={styles.rowActions}>
                  <IconButton label={`${prompt.title} bearbeiten`} icon="edit-2" disabled={busy} onPress={() => { setDraft(draftFrom(prompt)); setFeedback(undefined); }} />
                  <IconButton label={`${prompt.title} löschen`} icon="trash-2" disabled={!ready} onPress={() => confirmDelete(prompt)} />
                </View>
              </View>
            ))}
        </View>

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>{draft.ID ? 'Aufforderung bearbeiten' : 'Neue Aufforderung'}</Text>

          <Text style={styles.label}>Art</Text>
          <ChoiceRow choices={modes} selected={draft.mode} onSelect={mode => update({ mode })} />
          <Text style={styles.meta}>
            {draft.mode === 'required'
              ? 'Erzwungen: Der Dialog lässt sich nicht schließen. Nur der Update-Button bleibt.'
              : 'Optional: Nutzer können „Später“ wählen. Nach einer Änderung erscheint die Aufforderung erneut.'}
          </Text>

          <Text style={styles.label}>Plattform</Text>
          <ChoiceRow choices={platforms} selected={draft.platform} onSelect={platform => update({ platform })} />

          <Text style={styles.label}>Versionen</Text>
          <TextInput placeholderTextColor={colors.buddy.placeholder}
            accessibilityLabel="Versionsbereich"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={200}
            onChangeText={versionRange => update({ versionRange })}
            placeholder="leer = alle Versionen, z. B. <1.10.0"
            style={[styles.input, !rangeValid && styles.inputError]}
            value={draft.versionRange}
          />
          <Text style={rangeValid ? styles.meta : styles.error}>
            {rangeValid
              ? 'Einzelne Version „1.8.0“, Reihe „1.8“, Bereich „1.2.0 - 1.4.5“, Vergleich „<1.10.0“ oder „>=1.2 <1.5“. Mehrere mit „||“ verbinden.'
              : 'Ungültiger Versionsbereich. Beispiele: 1.8.0, <1.10.0, 1.2.0 - 1.4.5, 1.8 || 1.9.0'}
          </Text>
          <View style={styles.inline}>
            <TextInput placeholderTextColor={colors.buddy.placeholder}
              accessibilityLabel="Version testen"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
              onChangeText={setTestVersion}
              placeholder="Version testen, z. B. 1.9.2"
              style={[styles.input, styles.inlineInput]}
              value={testVersion}
            />
            {testValue && rangeValid ? (
              <Text style={matchesVersionRange(draft.versionRange, testValue) ? styles.match : styles.meta}>
                {matchesVersionRange(draft.versionRange, testValue) ? 'wird angezeigt' : 'nicht betroffen'}
              </Text>
            ) : null}
          </View>

          <Text style={styles.label}>Titel</Text>
          <TextInput accessibilityLabel="Titel" maxLength={80} onChangeText={title => update({ title })} style={styles.input} value={draft.title} />
          <Text style={styles.label}>Nachricht</Text>
          <TextInput accessibilityLabel="Nachricht" maxLength={1000} multiline onChangeText={message => update({ message })} style={[styles.input, styles.message]} value={draft.message} />

          <Text style={styles.label}>Bild (optional)</Text>
          <TextInput placeholderTextColor={colors.buddy.placeholder}
            accessibilityLabel="Bild-URL"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            maxLength={500}
            onChangeText={imageUrl => update({ imageUrl })}
            placeholder="https://…/update.png"
            style={[styles.input, !imageValid && styles.inputError]}
            value={draft.imageUrl}
          />
          <Text style={imageValid ? styles.meta : styles.error}>
            {imageValid ? 'HTTPS-Link auf ein Bild im Querformat (16:9). Ohne Bild erscheint ein Symbol.' : 'Das Bild muss per HTTPS-Link erreichbar sein.'}
          </Text>

          <Text style={styles.label}>Link zum Update</Text>
          <TextInput placeholderTextColor={colors.buddy.placeholder}
            accessibilityLabel="Update-Link"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            maxLength={500}
            onChangeText={actionUrl => update({ actionUrl })}
            placeholder="https://apps.apple.com/… oder https://play.google.com/…"
            style={[styles.input, !actionValid && !!draft.actionUrl && styles.inputError]}
            value={draft.actionUrl}
          />
          <Text style={styles.label}>Button-Beschriftung</Text>
          <TextInput placeholderTextColor={colors.buddy.placeholder} accessibilityLabel="Button-Beschriftung" maxLength={40} onChangeText={actionLabel => update({ actionLabel })} placeholder={defaultUpdateActionLabel} style={styles.input} value={draft.actionLabel} />

          <View style={styles.switchRow}>
            <View style={styles.rowCopy}>
              <Text style={styles.label}>Aktiv</Text>
              <Text style={styles.meta}>Pausierte Aufforderungen bleiben gespeichert, werden aber nicht angezeigt.</Text>
            </View>
            <ThemeSwitch accessibilityLabel="Aktiv" onValueChange={active => update({ active })} value={draft.active} />
          </View>

          <Text style={styles.label}>Vorschau</Text>
          <View style={styles.previewFrame}>
            <UpdatePromptCard prompt={preview} onDismiss={draft.mode === 'optional' ? () => undefined : undefined} />
          </View>
          <Pressable accessibilityRole="button" onPress={() => setPreviewOpen(true)} style={[styles.button, styles.outline]}>
            <Text style={styles.linkText}>Als Vollbild ansehen</Text>
          </Pressable>

          <Pressable accessibilityRole="button" disabled={!canSave} onPress={submit} style={[styles.button, !canSave && styles.disabled]}>
            <Text style={styles.primaryText}>{save.isPending ? 'Wird gespeichert …' : draft.ID ? 'Änderungen speichern' : 'Anlegen'}</Text>
          </Pressable>
          {draft.ID ? (
            <Pressable accessibilityRole="button" onPress={() => setDraft(emptyDraft)} style={[styles.button, styles.outline]}>
              <Text style={styles.linkText}>Bearbeitung abbrechen</Text>
            </Pressable>
          ) : null}
          {feedback ? <Text accessibilityRole="alert" style={feedback.error ? styles.error : styles.copy}>{feedback.text}</Text> : null}
        </View>
      </ScrollView>
      {previewOpen ? (
        <UpdatePromptDialog prompt={preview} onDismiss={() => setPreviewOpen(false)} previewCloseLabel="Vorschau schließen" />
      ) : null}
    </AdminScreen>
  );
}

function Tag({ text, tone = 'default' }: { text: string; tone?: 'default' | 'danger' | 'muted' }) {
  const styles = useStyles();
  return (
    <View style={[styles.tag, tone === 'danger' && styles.tagDanger, tone === 'muted' && styles.tagMuted]}>
      <Text style={[styles.tagText, tone === 'danger' && styles.tagTextDanger, tone === 'muted' && styles.tagTextMuted]}>{text}</Text>
    </View>
  );
}

function IconButton({ label, icon, disabled, onPress }: {
  label: string;
  icon: keyof typeof Feather.glyphMap;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, (pressed || disabled) && styles.disabled]}>
      <Feather color={colors.ink('#2e6b4b')} name={icon} size={18} />
    </Pressable>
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
          <Text style={styles.linkText}>{label}</Text>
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
  meta: { color: colors.ink('#5d6b5d'), fontSize: 13, lineHeight: 18 },
  match: { color: colors.ink('#2e6b4b'), fontSize: 13, fontWeight: '700' },
  error: { color: colors.ink('#9b3024'), fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.line('#e3e8e3') },
  rowSelected: { borderColor: colors.line('#2e6b4b'), backgroundColor: colors.fill('#f3f8f4') },
  rowCopy: { flex: 1, gap: 4 },
  rowActions: { flexDirection: 'row', gap: 4 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: colors.fill('#e5f1e7') },
  tagDanger: { backgroundColor: colors.fill('#fbe9e4') },
  tagMuted: { backgroundColor: colors.fill('#eceeec') },
  tagText: { color: colors.ink('#2e6b4b'), fontSize: 12, fontWeight: '700' },
  tagTextDanger: { color: colors.ink('#9b3024') },
  tagTextMuted: { color: colors.ink('#5d6b5d') },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: colors.line('#d6dfd6'), borderRadius: 20, paddingHorizontal: 12 },
  choiceActive: { backgroundColor: colors.fill('#e5f1e7'), borderColor: colors.line('#2e6b4b') },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong, borderRadius: 12, padding: 10, color: colors.ink('#1e2a1e') },
  inputError: { borderColor: colors.line('#9b3024') },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inlineInput: { flex: 1 },
  message: { minHeight: 110, textAlignVertical: 'top' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  previewFrame: { alignItems: 'center', padding: 16, borderRadius: 16, backgroundColor: 'rgba(20, 30, 20, 0.62)' },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.fill('#2e6b4b'), padding: 10 },
  outline: { backgroundColor: colors.fill('#f0f5f0') },
  disabled: { opacity: 0.5 },
  primaryText: { color: colors.ink('#ffffff'), fontWeight: '700' },
  linkText: { color: colors.ink('#2e6b4b'), fontWeight: '700' },
}));

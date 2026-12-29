import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { nativeApplicationVersion } from 'expo-application';
import { useEffect, useState } from 'react';
import { Image, Linking, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { fetchAppUpdatePrompts } from '@/lib/api';
import {
  appUpdatePromptsKey,
  defaultUpdateActionLabel,
  selectUpdatePrompt,
  updatePromptRevision,
  type AppUpdatePrompt,
} from '@/lib/app-update-prompt';
import { appConfig } from '@/lib/config';
import { useConnectivity } from '@/lib/connectivity';
import { isStaticWebsite } from '@/lib/static-website';

const dismissalKey = 'hwb-dismissed-update-prompts';
const refreshIntervalMs = 5 * 60 * 1000;
const maxRememberedDismissals = 50;

export function AppUpdatePromptHost() {
  const { isOnline } = useConnectivity();
  const [dismissed, setDismissed] = useState<Set<string>>();
  const isNative = Platform.OS === 'ios' || Platform.OS === 'android';
  const enabled = isNative && isOnline && !!appConfig.backendUrl && !isStaticWebsite;
  const { data: prompts, isSuccess, isFetchedAfterMount } = useQuery({
    queryKey: appUpdatePromptsKey,
    queryFn: fetchAppUpdatePrompts,
    enabled,
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: refreshIntervalMs,
  });

  useEffect(() => {
    if (!isNative) return;
    let active = true;
    void AsyncStorage.getItem(dismissalKey).catch(() => null).then(stored => {
      let revisions: string[] = [];
      try {
        const parsed: unknown = stored ? JSON.parse(stored) : [];
        if (Array.isArray(parsed)) revisions = parsed.filter((item): item is string => typeof item === 'string');
      } catch {
        // A corrupt entry only means optional prompts show again.
      }
      if (active) setDismissed(previous => previous ?? new Set(revisions));
    });
    return () => { active = false; };
  }, [isNative]);

  // Only a fresh server answer decides; offline starts and failed checks keep the app usable.
  if (!enabled || !isSuccess || !isFetchedAfterMount || !prompts || !dismissed) return null;
  const prompt = selectUpdatePrompt(prompts, Platform.OS, nativeApplicationVersion, dismissed);
  if (!prompt) return null;

  const dismiss = () => {
    const next = new Set(dismissed).add(updatePromptRevision(prompt));
    setDismissed(next);
    const remembered = [...next].slice(-maxRememberedDismissals);
    void AsyncStorage.setItem(dismissalKey, JSON.stringify(remembered)).catch(() => undefined);
  };

  return <UpdatePromptDialog key={updatePromptRevision(prompt)} prompt={prompt} onDismiss={dismiss} />;
}

type DialogProps = {
  prompt: Pick<AppUpdatePrompt, 'title' | 'message' | 'imageUrl' | 'actionUrl' | 'actionLabel' | 'mode'>;
  onDismiss: () => void;
  /** Admin preview: keeps a close button even for required prompts. */
  previewCloseLabel?: string;
};

export function UpdatePromptDialog({ prompt, onDismiss, previewCloseLabel }: DialogProps) {
  const styles = useStyles();
  const required = prompt.mode === 'required';
  const closable = !required || !!previewCloseLabel;
  return (
    <Modal
      animationType="fade"
      statusBarTranslucent
      transparent
      onRequestClose={closable ? onDismiss : () => {}}>
      <View style={styles.backdrop}>
        <DialogBackdrop />
        <ScrollView contentContainerStyle={styles.center} style={styles.scroll} accessibilityViewIsModal>
          <UpdatePromptCard
            prompt={prompt}
            onDismiss={closable ? onDismiss : undefined}
            dismissLabel={previewCloseLabel}
          />
        </ScrollView>
      </View>
    </Modal>
  );
}

export function UpdatePromptCard({ prompt, onDismiss, dismissLabel }: {
  prompt: DialogProps['prompt'];
  onDismiss?: () => void;
  dismissLabel?: string;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const [linkFailed, setLinkFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const required = prompt.mode === 'required';

  useEffect(() => setImageFailed(false), [prompt.imageUrl]);

  async function openLink() {
    setLinkFailed(false);
    try {
      await Linking.openURL(prompt.actionUrl);
    } catch {
      setLinkFailed(true);
    }
  }

  return (
    <View style={styles.card}>
      {prompt.imageUrl && !imageFailed ? (
        <Image
          accessibilityIgnoresInvertColors
          accessible={false}
          onError={() => setImageFailed(true)}
          resizeMode="cover"
          source={{ uri: prompt.imageUrl }}
          style={styles.image}
        />
      ) : (
        <View style={styles.iconBadge}>
          <Feather color={colors.ink('#2e6b4b')} name={required ? 'alert-triangle' : 'download-cloud'} size={30} />
        </View>
      )}
      <View style={styles.body}>
        <View style={[styles.pill, required && styles.pillRequired]}>
          <Text style={[styles.pillText, required && styles.pillTextRequired]}>
            {required ? 'Update erforderlich' : 'Update verfügbar'}
          </Text>
        </View>
        <Text accessibilityRole="header" style={styles.title}>{prompt.title}</Text>
        <Text style={styles.message}>{prompt.message}</Text>
        {required ? (
          <Text style={styles.hint}>Diese Version wird nicht mehr unterstützt. Bitte aktualisiere, um die App weiter zu nutzen.</Text>
        ) : null}
        {linkFailed ? (
          <Text accessibilityRole="alert" style={styles.error}>
            Der Link konnte nicht geöffnet werden. Öffne den Store direkt und suche nach Harzer Wander Buddy.
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => void openLink()}
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
          <Text style={styles.primaryText}>{prompt.actionLabel || defaultUpdateActionLabel}</Text>
        </Pressable>
        {onDismiss ? (
          <Pressable
            accessibilityRole="button"
            onPress={onDismiss}
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}>
            <Text style={styles.secondaryText}>{dismissLabel ?? 'Später'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  backdrop: { flex: 1, padding: 20 },
  scroll: { flex: 1 },
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 24 },
  card: { width: '100%', maxWidth: 420, overflow: 'hidden', ...dialogSurface(colors), borderRadius: 24 },
  image: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.fill('#e5f1e7') },
  iconBadge: {
    alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginTop: 28,
    width: 64, height: 64, borderRadius: 32, backgroundColor: colors.fill('#e5f1e7'),
  },
  body: { padding: 24, gap: 12 },
  pill: { alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: colors.fill('#e5f1e7') },
  pillRequired: { backgroundColor: colors.fill('#fbe9e4') },
  pillText: { color: colors.ink('#2e6b4b'), fontSize: 13, fontWeight: '700' },
  pillTextRequired: { color: colors.ink('#9b3024') },
  title: { color: colors.ink('#1e2a1e'), fontSize: 22, lineHeight: 28, fontWeight: '700' },
  message: { color: colors.ink('#445244'), fontSize: 16, lineHeight: 23 },
  hint: { color: colors.ink('#1e2a1e'), fontSize: 15, lineHeight: 21, fontWeight: '600' },
  error: { color: colors.ink('#9b3024'), fontSize: 14, lineHeight: 20 },
  primary: {
    alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 4,
    paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.fill('#2e6b4b'),
  },
  primaryText: { color: colors.ink('#ffffff'), fontSize: 16, fontWeight: '700' },
  secondary: { alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: 10 },
  secondaryText: { color: colors.ink('#2e6b4b'), fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.8 },
}));

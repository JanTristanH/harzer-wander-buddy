import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { themedStyles } from '@/hooks/use-theme';
import { DialogCard } from '@/components/ui/motion';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { nativeApplicationVersion } from 'expo-application';
import { useEffect, useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { fetchAppAnnouncement } from '@/lib/api';
import { androidStoreUrl, appAnnouncementKey, appliesToApp, type AppAnnouncement } from '@/lib/app-announcement';
import { appConfig } from '@/lib/config';
import { useConnectivity } from '@/lib/connectivity';
import { isStaticWebsite } from '@/lib/static-website';

const dismissalKey = 'hwb-dismissed-app-announcement';
const refreshIntervalMs = 5 * 60 * 1000;

export function AppAnnouncementHost() {
  const { isOnline } = useConnectivity();
  const [dismissed, setDismissed] = useState<{ revision: string | null }>();
  const enabled = isOnline && !!appConfig.backendUrl && !isStaticWebsite;
  const { data: announcement, isSuccess, isFetchedAfterMount } = useQuery({
    queryKey: appAnnouncementKey,
    queryFn: fetchAppAnnouncement,
    enabled,
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: refreshIntervalMs,
  });

  useEffect(() => {
    if (isStaticWebsite) return;
    let active = true;
    void AsyncStorage.getItem(dismissalKey).catch(() => null).then(revision => {
      if (active) setDismissed(previous => previous ?? { revision });
    });
    return () => { active = false; };
  }, []);

  if (
    !enabled || !isSuccess || !isFetchedAfterMount || !announcement
    || !appliesToApp(announcement, Platform.OS, nativeApplicationVersion)
    || (announcement.mode !== 'required' && (!dismissed || dismissed.revision === announcement.revision))
  ) return null;

  const dismiss = () => {
    setDismissed({ revision: announcement.revision });
    void AsyncStorage.setItem(dismissalKey, announcement.revision).catch(() => undefined);
  };

  return <AnnouncementDialog key={announcement.revision} announcement={announcement} onDismiss={dismiss} />;
}

function AnnouncementDialog({ announcement, onDismiss }: {
  announcement: AppAnnouncement;
  onDismiss: () => void;
}) {
  const styles = useStyles();
  const [linkFailed, setLinkFailed] = useState(false);
  const required = announcement.mode === 'required';
  const storeUrl = announcement.mode === 'info'
    ? null
    : Platform.OS === 'android' && announcement.platform === 'both'
      ? androidStoreUrl
      : announcement.storeUrl;

  async function openStore(url: string) {
    setLinkFailed(false);
    try {
      await Linking.openURL(url);
    } catch {
      setLinkFailed(true);
    }
  }

  return (
    <Modal animationType="none" transparent onRequestClose={required ? () => {} : onDismiss}>
      <View style={styles.backdrop}>
        <DialogBackdrop />
        <ScrollView
          contentContainerStyle={styles.center}
          style={styles.scroll}
          accessibilityViewIsModal>
          <DialogCard style={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>{announcement.title}</Text>
            <Text style={styles.body}>{announcement.message}</Text>
            {required ? (
              <Text style={styles.body}>Installiere mindestens Version {announcement.targetVersion}, um die App weiter zu nutzen.</Text>
            ) : null}
            {linkFailed ? (
              <Text accessibilityRole="alert" style={styles.error}>
                Der Store konnte nicht geöffnet werden. Öffne ihn direkt und suche nach Harzer Wander Buddy.
              </Text>
            ) : null}
            {storeUrl ? (
              <Pressable accessibilityRole="button" onPress={() => void openStore(storeUrl)} style={styles.primary}>
                <Text style={styles.primaryText}>{Platform.OS === 'ios' ? 'Zum App Store' : 'Zu Google Play'}</Text>
              </Pressable>
            ) : null}
            {required ? null : (
              <Pressable accessibilityRole="button" onPress={onDismiss} style={storeUrl ? styles.secondary : styles.primary}>
                <Text style={storeUrl ? styles.secondaryText : styles.primaryText}>{storeUrl ? 'Später' : 'Schließen'}</Text>
              </Pressable>
            )}
          </DialogCard>
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  backdrop: { flex: 1, padding: 24 },
  scroll: { flex: 1 },
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  card: { width: '100%', maxWidth: 420, ...dialogSurface(colors), borderRadius: 22, padding: 24, gap: 12 },
  title: { color: colors.ink('#1e2a1e'), fontSize: 22, lineHeight: 28, fontWeight: '700' },
  body: { color: colors.ink('#445244'), fontSize: 16, lineHeight: 23 },
  error: { color: colors.ink('#9b3024'), fontSize: 14, lineHeight: 20 },
  primary: { alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: 10, borderRadius: 22, backgroundColor: colors.fill('#2e6b4b') },
  primaryText: { color: colors.ink('#ffffff'), fontWeight: '700' },
  secondary: { alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: 10 },
  secondaryText: { color: colors.ink('#2e6b4b'), fontWeight: '700' },
}));

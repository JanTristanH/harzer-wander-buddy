import Feather from '@expo/vector-icons/Feather';
import React, { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PageButton } from '@/components/page-shell';
import { ZoomablePhoto } from '@/components/zoomable-photo';
import { useAuth } from '@/lib/auth';
import { buildAuthenticatedImageSource } from '@/lib/images';

// Android sets no network timeout for images: without this, a stalled request loads forever.
const LOAD_TIMEOUT_MS = 15_000;
// Uploads are stored with at most this many pixels; only older originals get smaller, zooming stays sharp.
const FULL_WIDTH = 1024;
/** Full photo, independent of the avatar crop. Zooms like every other photo, see `ZoomablePhoto`. */
export function ProfileImageViewer({ uri, children }: { uri?: string; children: React.ReactNode }) {
  const { accessToken } = useAuth();
  const [visible, setVisible] = useState(false);
  const [aspect, setAspect] = useState(0);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  // The picture can change behind the open view, for example after a refresh.
  useEffect(() => {
    setAspect(0);
    setStatus('loading');
    if (!uri) setVisible(false);
  }, [uri]);
  useEffect(() => {
    if (!visible || status !== 'loading') return;
    const timer = setTimeout(() => setStatus('failed'), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [visible, status, uri]);
  const failed = status === 'failed';
  const preview = uri ? buildAuthenticatedImageSource(uri, accessToken, { width: 256 }) : null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Profilbild groß ansehen"
        disabled={!uri}
        onPress={() => {
          setAspect(0);
          setStatus('loading');
          setVisible(true);
        }}
      >
        {children}
      </Pressable>
      <Modal visible={visible} animationType="fade" onRequestClose={() => setVisible(false)}>
        <StatusBar style="light" />
        <GestureHandlerRootView style={styles.page}><SafeAreaView style={styles.page}>
          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bild schließen"
              onPress={() => setVisible(false)}
              style={styles.button}
            >
              <Feather name="x" size={24} color="#fff" />
            </Pressable>
          </View>
          {uri ? (
            <ZoomablePhoto key={uri} accessibilityLabel="Profilbild" aspect={aspect}>
              <Image
                // After a failure only the avatar's size stays. Android would attach a retry to
                // the stalled request while its view still exists.
                key={failed ? 'preview' : 'full'}
                testID="full-profile-image"
                source={failed ? preview : buildAuthenticatedImageSource(uri, accessToken, { width: FULL_WIDTH })}
                // Already in the image cache, so something shows right away.
                placeholder={preview}
                placeholderContentFit="contain"
                onLoad={({ source }) => {
                  setAspect(source.width / source.height);
                  if (!failed) setStatus('loaded');
                }}
                onError={() => setStatus('failed')}
                contentFit="contain"
                style={StyleSheet.absoluteFill}
              />
            </ZoomablePhoto>
          ) : null}
          {status === 'loading' ? (
            <View pointerEvents="none" style={styles.loading}>
              <View style={styles.spinner}>
                <ActivityIndicator accessibilityLabel="Profilbild wird geladen" color="#fff" size="large" />
              </View>
            </View>
          ) : null}
          {failed ? (
            <View style={styles.failed}>
              <Text accessibilityRole="alert" style={styles.failedText}>
                Das Profilbild konnte nicht in voller Größe geladen werden.
              </Text>
              <PageButton
                label="Erneut versuchen"
                onPress={() => setStatus('loading')}
                variant="secondary"
              />
            </View>
          ) : null}
        </SafeAreaView></GestureHandlerRootView>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#111' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', padding: 10, gap: 8 },
  button: { padding: 12, minHeight: 44, backgroundColor: '#333', borderRadius: 12 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  spinner: { padding: 14, borderRadius: 16, backgroundColor: '#111111b3' },
  // Laid over the image: resizing it would start the request again.
  failed: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 20, gap: 14, backgroundColor: '#111' },
  failedText: { color: '#fff', fontSize: 15, lineHeight: 23, textAlign: 'center' },
});

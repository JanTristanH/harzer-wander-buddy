import Feather from '@expo/vector-icons/Feather';
import { CameraView, type CameraPictureOptions } from 'expo-camera';
import { Directory, File, Paths } from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Dimensions, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { announce } from '@/components/booklet-scan-progress';
import { MotionButton } from '@/components/ui/motion';
import { useMotionPreference } from '@/hooks/motion-preference';
import { triggerHaptic } from '@/lib/haptics-preferences';

export type CameraPhoto = { uri: string; width: number; height: number };

// expo-camera writes every photo to this folder of the cache. Nothing else in the app uses it.
const cameraFolder = () => new Directory(Paths.cache, 'Camera');

/** Deletes one photo taken here. Photos from elsewhere, e.g. the gallery, are left alone. */
export function deleteCameraPhoto(uri: string) {
  try {
    const name = uri.split('/').pop();
    const file = name && new File(cameraFolder(), name);
    if (file && file.uri === uri && file.exists) file.delete();
  } catch {
    // The next scan clears the folder.
  }
}

/** Deletes all photos taken here, also those left behind when the system closed the app. */
export function clearCameraPhotos() {
  try {
    const folder = cameraFolder();
    if (folder.exists) folder.delete();
  } catch {
    // The system clears the cache when it needs the space.
  }
}

// Android keeps the JPEG of the camera with its EXIF orientation, like the camera app did: nothing
// is decoded, so the next photo can follow at once and many photos need no extra memory.
const pictureOptions: CameraPictureOptions = Platform.OS === 'android' ? { skipProcessing: true, exif: true } : { quality: 0.95 };

async function takePhoto(camera: CameraView): Promise<CameraPhoto> {
  const picture = await camera.takePictureAsync({ ...pictureOptions });
  if (!picture?.uri) throw new Error('No picture');
  // Without processing, width and height are those of the sensor. EXIF 5 to 8 lie on their side.
  const sideways = Platform.OS === 'android' && Number(picture.exif?.Orientation) >= 5;
  const [width, height] = sideways ? [picture.height, picture.width] : [picture.width, picture.height];
  return { uri: picture.uri, width: Math.max(0, width), height: Math.max(0, height) };
}

const flashModes = [
  { mode: 'off', label: 'Blitz aus', icon: 'zap-off' },
  { mode: 'auto', label: 'Blitz automatisch', icon: 'zap' },
  { mode: 'on', label: 'Blitz an', icon: 'zap' },
] as const;

const startTimeout = 8000;
const pictureTimeout = 8000;
// The second tap of a double tap comes within this time, even if the first photo is done by then.
const doubleTap = 500;
const count = (photos: number) => `${photos} ${photos === 1 ? 'Foto' : 'Fotos'}`;

/**
 * Takes several photos in a row. Each photo goes to the caller at once, so closing the camera in
 * any way keeps all of them.
 */
export function BookletCamera({ photos, onPhoto, onRemoveLast, onClose }: {
  photos: { uri: string }[]; onPhoto: (photo: CameraPhoto) => void; onRemoveLast: () => void;
  /** `next` is another way to add photos, chosen because this camera does not start. */
  onClose: (next?: 'camera' | 'gallery') => void;
}) {
  const reduced = useMotionPreference();
  const window = useWindowDimensions();
  const camera = useRef<CameraView>(null);
  const strip = useRef<ScrollViewInstance>(null);
  const [state, setState] = useState<'starting' | 'slow' | 'ready' | 'failed'>('starting');
  const [flash, setFlash] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [space, setSpace] = useState({ width: 0, height: 0 });
  // Photos from before can only be removed in the list behind the camera.
  const [before] = useState(photos.length);
  // Tells whether the photo being taken arrived.
  const pending = useRef<Promise<boolean> | null>(null);
  const lastTap = useRef(-Infinity);
  const closing = useRef(false);

  // Some devices report neither a start nor an error. Time in the background does not count. The
  // camera may still start later, so it stays in place while other ways are offered.
  useEffect(() => {
    if (state !== 'starting') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = (active: boolean) => {
      clearTimeout(timer);
      if (active) timer = setTimeout(() => setState('slow'), startTimeout);
    };
    update(true);
    const subscription = AppState.addEventListener('change', next => update(next === 'active'));
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [state]);

  function shoot() {
    const now = performance.now();
    if (!camera.current || state !== 'ready' || pending.current || closing.current || now - lastTap.current < doubleTap) return;
    lastTap.current = now;
    setBusy(true);
    setMessage('');
    void triggerHaptic('selectionChange');
    // The camera never answers if it is taken away at the wrong moment, e.g. by a call.
    let late = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { late = true; reject(new Error('Timeout')); }, pictureTimeout);
    });
    const photo = takePhoto(camera.current).then(result => {
      // Already reported as failed, so the page may have been photographed again.
      if (late) return deleteCameraPhoto(result.uri);
      onPhoto(result);
      announce(`Foto ${photos.length + 1} aufgenommen`);
    });
    pending.current = Promise.race([photo, timeout]).then(() => true, () => {
      setMessage('Das Foto wurde nicht aufgenommen. Versuche es noch einmal.');
      return false;
    }).finally(() => {
      clearTimeout(timer);
      pending.current = null;
      setBusy(false);
    });
  }

  // Waits for a photo that is still being saved. If it fails, the camera stays open to take it again.
  async function close(next?: 'camera' | 'gallery') {
    if (closing.current) return;
    closing.current = true;
    if (await pending.current === false) closing.current = false;
    else onClose(next);
  }

  const landscape = window.width > window.height;
  // The frame has the shape of the photo, so the photo shows exactly what the frame showed. iOS cuts
  // the photo to the frame and turns it with the screen, not with the window of the app.
  const screen = Dimensions.get('screen');
  const ratio = screen.width > screen.height ? 4 / 3 : 3 / 4;
  const width = Math.min(space.width, space.height * ratio);
  const { mode, label, icon } = flashModes[flash];
  const removable = photos.length > before && !busy;

  const preview = <View testID="camera-space" collapsable={false} style={styles.space} onLayout={event => setSpace(event.nativeEvent.layout)}>
    {width > 0 && <View collapsable={false} style={{ width, height: width / ratio }}>
      {state !== 'failed' && <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" ratio="4:3" flash={mode}
        animateShutter={!reduced} responsiveOrientationWhenOrientationLocked
        onCameraReady={() => setState('ready')} onMountError={() => setState('failed')} />}
      {state === 'starting' && <View style={styles.center}><ActivityIndicator color="#F5F3EE" /></View>}
    </View>}
    {(state === 'slow' || state === 'failed') && <View style={[StyleSheet.absoluteFill, styles.center]}>
      <Text accessibilityLiveRegion="polite" style={styles.copy}>Die Kamera lässt sich gerade nicht starten. Nimm die Fotos mit der Kamera-App auf oder wähle vorhandene.</Text>
      <SmallButton label="Kamera-App öffnen" onPress={() => { void close('camera'); }} />
      <SmallButton label="Fotos auswählen" onPress={() => { void close('gallery'); }} />
    </View>}
    {/* Over the preview, so it never pushes the buttons out of a low screen. */}
    {!!message && <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.4} style={styles.message}>{message}</Text>}
  </View>;

  const thumbs = photos.length ? <ScrollView ref={strip} horizontal={!landscape} style={landscape ? styles.column : styles.strip}
    contentContainerStyle={[styles.thumbs, landscape && styles.wrap]} showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}
    onContentSizeChange={() => strip.current?.scrollToEnd({ animated: !reduced })}>
    {photos.map((photo, i) => <Image key={i} accessible accessibilityRole="image" accessibilityLabel={`Foto ${i + 1}`}
      source={{ uri: photo.uri }} resizeMethod="resize" style={styles.thumb} />)}
  </ScrollView> : <View style={landscape ? styles.column : [styles.strip, styles.middle]}>
    <Text maxFontSizeMultiplier={1.4} style={styles.hint}>Eine Seite im Hochformat, eine Doppelseite im Querformat. Fülle das Bild möglichst gerade aus.</Text>
  </View>;

  const remove = <Pressable accessibilityRole="button" accessibilityLabel="Letztes Foto löschen" accessibilityState={{ disabled: !removable }}
    disabled={!removable} onPress={onRemoveLast} hitSlop={8} style={[styles.round, !removable && styles.disabled]}>
    <Feather name="trash-2" size={22} color="#F5F3EE" />
  </Pressable>;
  const shutter = <Pressable accessibilityRole="button" accessibilityLabel="Foto aufnehmen" accessibilityState={{ disabled: state !== 'ready', busy }}
    disabled={state !== 'ready'} onPress={shoot} style={[styles.shutter, state !== 'ready' && styles.disabled]}>
    {({ pressed }) => <View style={[styles.shutterInner, (pressed || busy) && styles.shutterPressed]} />}
  </Pressable>;
  const done = <MotionButton accessibilityRole="button" onPress={() => { void close(); }} style={styles.done}>
    <Text maxFontSizeMultiplier={1.4} style={styles.doneLabel}>Fertig</Text>
  </MotionButton>;

  return <Modal visible onRequestClose={() => { void close(); }} animationType={reduced ? 'none' : 'fade'}>
    <StatusBar style="light" />
    <SafeAreaView style={[styles.screen, landscape && styles.row]}>
      {!landscape && <View style={styles.bar}>
        <SmallButton label={label} icon={icon} onPress={() => setFlash((flash + 1) % flashModes.length)} />
        <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.4} style={styles.count}>{count(photos.length)}</Text>
      </View>}
      {preview}
      <View style={landscape && styles.side}>
        {landscape && <>
          <SmallButton label={label} icon={icon} onPress={() => setFlash((flash + 1) % flashModes.length)} />
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.4} style={styles.count}>{count(photos.length)}</Text>
        </>}
        {thumbs}
        {landscape ? <>
          <View style={styles.middleRow}>{shutter}</View>
          <View style={styles.pair}>{remove}{done}</View>
        </> : <View style={styles.controls}>
          <View style={styles.edge}>{remove}</View>
          {shutter}
          <View style={[styles.edge, styles.end]}>{done}</View>
        </View>}
      </View>
    </SafeAreaView>
  </Modal>;
}

function SmallButton({ label, icon, onPress }: {
  label: string; icon?: React.ComponentProps<typeof Feather>['name']; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.small, pressed && styles.disabled]}>
    {icon && <Feather name={icon} size={18} color="#F5F3EE" />}
    <Text maxFontSizeMultiplier={1.4} style={styles.smallLabel}>{label}</Text>
  </Pressable>;
}

// The camera stays dark in both designs, so nothing outshines the preview.
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#101813' },
  row: { flexDirection: 'row' },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  side: { width: 184, padding: 12, gap: 10 },
  space: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  copy: { color: '#F5F3EE', fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 420 },
  count: { color: '#F5F3EE', fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  message: { position: 'absolute', left: 12, right: 12, bottom: 12, padding: 12, borderRadius: 12, overflow: 'hidden', backgroundColor: '#101813E6', color: '#FFD9CF', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  strip: { height: 72, flexGrow: 0 },
  middle: { justifyContent: 'center' },
  column: { flex: 1, overflow: 'hidden' },
  thumbs: { gap: 8, paddingHorizontal: 16, paddingVertical: 8, alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 0 },
  thumb: { width: 56, height: 56, borderRadius: 8, backgroundColor: '#2A352E' },
  hint: { color: '#D5DCD2', fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 12 },
  controls: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 },
  middleRow: { alignItems: 'center' },
  pair: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  edge: { flex: 1, alignItems: 'flex-start' },
  end: { alignItems: 'flex-end' },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2A352E' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#F5F3EE', padding: 4 },
  shutterInner: { flex: 1, borderRadius: 30, backgroundColor: '#F5F3EE' },
  shutterPressed: { opacity: 0.5 },
  done: { minHeight: 48, paddingHorizontal: 18, borderRadius: 16, justifyContent: 'center', alignItems: 'center', backgroundColor: '#397B52' },
  doneLabel: { color: '#F5F3EE', fontSize: 16, fontWeight: '700' },
  small: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 24, backgroundColor: '#2A352E' },
  smallLabel: { color: '#F5F3EE', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  disabled: { opacity: 0.45 },
});

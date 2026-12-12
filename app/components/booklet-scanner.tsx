import { toByteArray } from 'base64-js';
import React, { useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { createStamping } from '@/lib/api';
import { useAuthorizedRequest, useStampsOverviewQuery } from '@/lib/queries';
import { bookletPage, columns, detectInk, rows } from '@/lib/booklet-scan';

async function photograph() {
  const picker = await import('expo-image-picker');
  if (Platform.OS !== 'web' && !(await picker.requestCameraPermissionsAsync()).granted) {
    throw new Error('Erlaube den Kamerazugriff in den Einstellungen, um dein Heft zu fotografieren.');
  }
  const result = await picker.launchCameraAsync({ cameraType: picker.CameraType.back, mediaTypes: ['images'] });
  if (result.canceled) return;
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const { decode } = await import('jpeg-js');
  const photo = await manipulateAsync(result.assets[0].uri, [{ resize: { width: 540 } }],
    { format: SaveFormat.JPEG, base64: true });
  if (!photo.base64 || photo.height > 1200) throw new Error();
  const bytes = toByteArray(photo.base64);
  return { uri: photo.uri, ink: detectInk(decode(bytes, { useTArray: true })) };
}

export function BookletScanner({ onClose }: { onClose: () => void }) {
  const { canPerformWrites } = useAuth();
  const { data, refetch, isError } = useStampsOverviewQuery();
  const request = useAuthorizedRequest();
  const client = useQueryClient();
  const [first, setFirst] = useState('');
  const [photo, setPhoto] = useState<Awaited<ReturnType<typeof photograph>>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  const photoUri = photo?.uri;
  React.useEffect(() => () => {
    if (Platform.OS === 'web' && photoUri?.startsWith('blob:')) URL.revokeObjectURL(photoUri);
  }, [photoUri]);
  const valid = /^\d{1,3}$/.test(first) && +first >= 1 && +first <= 222;
  const page = bookletPage(data?.stamps ?? [], +first);
  const visited = (s: typeof page[number]) => s.hasVisited || saved.includes(s.ID);
  const selected = page.filter((s, i) => s && !visited(s) && photo?.ink[i]);

  async function capture() {
    setBusy(true);
    setMessage('');
    try {
      const next = await photograph();
      if (next) setPhoto(next);
    } catch (error) {
      setMessage(error instanceof Error && error.message.startsWith('Erlaube') ? error.message :
        'Das Foto konnte nicht gelesen werden. Versuche es bei gutem Licht noch einmal.');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    let completed = 0;
    try {
      const fresh = await refetch({ throwOnError: true });
      const current = bookletPage(fresh.data!.stamps, +first);
      for (const stamp of selected) {
        const match = current[Number(stamp.number) - Number(first)];
        if (match?.ID !== stamp.ID) throw new Error();
        if (match.hasVisited) continue;
        await request(token => createStamping(token, stamp.ID));
        setSaved(ids => [...ids, stamp.ID]);
        completed++;
      }
      setMessage(`${completed} neue Stempel gespeichert.`);
      setPhoto(undefined);
      setFirst('');
    } catch {
      setMessage(`${completed} gespeichert. Bitte prüfe die übrigen Felder und versuche es erneut.`);
    } finally {
      await client.invalidateQueries();
      setBusy(false);
    }
  }

  return <Modal visible onRequestClose={() => !busy && onClose()} animationType="slide">
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>Stempelheft erfassen</Text>
          <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} hitSlop={10}>
            <Text style={styles.link}>Schließen</Text>
          </Pressable>
        </View>
        <Text style={styles.copy}>Fotografiere eine einzelne Seite gerade von oben. Die 3 Spalten und 4 Reihen sollen das Bild ausfüllen. Das Foto bleibt auf deinem Gerät.</Text>
        <Text style={styles.label}>Stempelnummer oben links</Text>
        <TextInput accessibilityLabel="Stempelnummer oben links" style={styles.input} value={first}
          editable={!busy} keyboardType="number-pad" maxLength={3} placeholder="z. B. 133"
          onChangeText={value => { setFirst(value); setMessage(''); }} />
        {!data && (isError ? <Pressable accessibilityRole="button" onPress={() => void refetch()}>
          <Text style={styles.link}>Stempelliste nicht verfügbar. Erneut laden</Text>
        </Pressable> : <Text style={styles.copy}>Stempelliste wird geladen …</Text>)}
        {photo && valid && data && <>
          <Text style={styles.copy}>Prüfe die Nummern und tippe auf Felder, um die Auswahl zu ändern. „Schon da“ bleibt unverändert.</Text>
          <View style={styles.grid}>
            <Image source={{ uri: photo.uri }} resizeMode="stretch" style={StyleSheet.absoluteFill} />
            {page.map((s, i) => {
              const known = s && visited(s);
              const active = s && !known && photo.ink[i];
              return <Pressable key={i} accessibilityRole="checkbox" accessibilityState={{ checked: !!active }}
                accessibilityLabel={s ? `${s.number} ${s.name}${known ? ', schon da' : ''}` : 'Nicht verfügbar'}
                disabled={busy || !s || known} style={[styles.field, active && styles.active]}
                onPress={() => setPhoto({ ...photo, ink: photo.ink.map((v, j) => i === j ? !v : v) })}>
                <Text style={[styles.tag, active && styles.checked]}>{s ? `${active ? '✓ ' : ''}${s.number}${known ? ' · Schon da' : ''}` : '–'}</Text>
              </Pressable>;
            })}
          </View>
          <Text style={styles.copy}>{selected.length ? selected.map(s => `${s.number} ${s.name}`).join(', ') : 'Keine neuen Stempel ausgewählt.'}</Text>
          <Pressable accessibilityRole="button" disabled={busy || !canPerformWrites || !selected.length}
            style={[styles.button, (busy || !canPerformWrites || !selected.length) && styles.disabled]} onPress={save}>
            <Text style={styles.white}>{selected.length} mit heutigem Datum speichern</Text>
          </Pressable>
        </>}
        {!!message && <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text>}
        {!canPerformWrites && <Text style={styles.copy}>Zum Speichern brauchst du eine Internetverbindung.</Text>}
        <Pressable accessibilityRole="button" disabled={!valid || busy} style={[styles.button, (!valid || busy) && styles.disabled]} onPress={capture}>
          <Text style={styles.white}>{busy ? 'Bitte warten …' : photo ? 'Neu fotografieren' : 'Seite fotografieren'}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#faf9f2' },
  content: { padding: 20, gap: 14, maxWidth: 520, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, color: '#183d2b', fontSize: 24, fontWeight: '700' },
  link: { color: '#315b43', fontWeight: '700', paddingVertical: 12 },
  copy: { color: '#365444', fontSize: 16, lineHeight: 23 },
  label: { color: '#183d2b', fontWeight: '600', fontSize: 16 },
  input: { borderWidth: 1, borderColor: '#789683', borderRadius: 12, padding: 14, backgroundColor: 'white', fontSize: 18 },
  grid: { aspectRatio: columns / rows, width: '100%', flexDirection: 'row', flexWrap: 'wrap' },
  field: { width: '33.3333%', height: '25%', borderWidth: 1, borderColor: '#5558', alignItems: 'flex-start' },
  active: { backgroundColor: '#2d855d30', borderColor: '#165735', borderWidth: 3 },
  tag: { backgroundColor: 'white', padding: 3, fontWeight: '600', fontSize: 12 },
  checked: { backgroundColor: '#165735', color: 'white' },
  button: { backgroundColor: '#315b43', padding: 15, borderRadius: 16, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  white: { fontWeight: '700', color: 'white', fontSize: 16 },
});

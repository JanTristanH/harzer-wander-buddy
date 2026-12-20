import { KeyboardScrollView } from '@/components/keyboard-viewport';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { BuddyBackdrop, PageButton, PageShell } from '@/components/page-shell';
import { ZoomablePhoto } from '@/components/zoomable-photo';
import { loadImagePicker, readPhoto, readUprightPhoto } from '@/lib/booklet-photo';
import { useAuth } from '@/lib/auth';
import { createStampings, type Stampbox } from '@/lib/api';
import { useAuthorizedRequest, useStampsOverviewQuery } from '@/lib/queries';
import {
  bookletPage, columns, detectInk, editCapture, indexBookletStamps, nextFirst, pageProjection, rows, scanPages, selectedStamps,
  validCorners, type Capture, type Point, type ScanPage,
} from '@/lib/booklet-scan';

function Action({ label, onPress, disabled, secondary }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
    <Text style={[styles.white, secondary && styles.label]}>{label}</Text>
  </Pressable>;
}

function PageGrid({ page, stamps, saved, onChange }: {
  page: ScanPage; stamps: ReadonlyMap<number, Stampbox>; saved: string[]; onChange: (ink: boolean[]) => void;
}) {
  const project = pageProjection(page.corners);
  const fields = bookletPage(stamps, page.first);
  return <>
    <View style={styles.header}>
      <Text style={[styles.grow, styles.label]}>Nr. {page.first}–{Math.min(222, page.first + 11)}</Text>
      {[true, false].map(value => <Pressable key={String(value)} accessibilityRole="button"
        onPress={() => onChange(page.ink.map(() => value))}>
        <Text style={styles.link}>{value ? 'Alle' : 'Keine'}</Text>
      </Pressable>)}
    </View>
    <View style={styles.grid}>
      {fields.map((s, i) => {
        const known = s && (s.hasVisited || saved.includes(s.ID));
        const active = s && !known && page.ink[i];
        const u = (i % columns + 0.5) / columns;
        const v = (Math.floor(i / columns) + 0.5) / rows;
        const center = project(u, v);
        const dx = project(u + 0.5 / columns, v).x - project(u - 0.5 / columns, v).x;
        const dy = project(u, v + 0.5 / rows).y - project(u, v - 0.5 / rows).y;
        return <Pressable key={i} accessibilityRole="checkbox" accessibilityState={{ checked: !!active }}
          accessibilityLabel={s ? `${s.number} ${s.name}${known ? ', schon da' : ''}` : 'Nicht verfügbar'}
          disabled={!s || known} style={styles.field}
          onPress={() => onChange(page.ink.map((value, j) => i === j ? !value : value))}>
          {s && <Image source={{ uri: page.uri }} resizeMode="stretch" style={{
            position: 'absolute', width: `${100 / dx}%`, height: `${100 / dy}%`,
            left: `${50 - center.x * 100 / dx}%`, top: `${50 - center.y * 100 / dy}%`,
          }} />}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, active && styles.active, known && styles.known]} />
          <Text style={[styles.tag, active && styles.checked]}>{s ? `${active ? '✓ ' : ''}${s.number}${known ? ' · Schon da' : ''}` : '–'}</Text>
        </Pressable>;
      })}
    </View>
  </>;
}

export function BookletScanner({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const { canPerformWrites } = useAuth();
  const { data, refetch, isError } = useStampsOverviewQuery();
  const request = useAuthorizedRequest();
  const client = useQueryClient();
  const [batch, setBatch] = useState<Capture[]>([]);
  const [preview, setPreview] = useState<number | null>(null);
  const [pages, setPages] = useState<ScanPage[]>([]);
  // -1 collects photos, 0…n-1 reviews pages, n shows the final selection.
  const [index, setIndex] = useState(-1);
  const collecting = index < 0;
  const [editing, setEditing] = useState(false);
  const [points, setPoints] = useState<Point[] | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [finished, setFinished] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const frame = useRef({ width: 0, height: 0 });
  const scroll = useRef<ScrollView>(null);
  const urls = useRef(new Set<string>());
  const visitIds = useRef(new Map<string, string>());
  useEffect(() => {
    const blobs = urls.current;
    return () => blobs.forEach(uri => URL.revokeObjectURL(uri));
  }, []);
  const page = pages[index];
  const stamps = useMemo(() => indexBookletStamps(data?.stamps ?? []), [data?.stamps]);
  const selected = selectedStamps(pages, stamps, saved);
  const ready = batch.length > 0 && batch.every(p => /^\d{1,3}$/.test(p.first) && +p.first >= 1 && +p.first <= 222);

  function go(next: number) {
    if (next === pages.length || next < 0) setEditing(false);
    setIndex(next);
    setPoints(null);
    setMessage('');
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  async function capture(gallery: boolean) {
    setMessage('');
    setBusy('Fotos laden …');
    try {
      const picker = await loadImagePicker();
      if (!gallery && Platform.OS !== 'web' && !(await picker.requestCameraPermissionsAsync()).granted) {
        setMessage('Erlaube den Kamerazugriff in den Einstellungen oder wähle vorhandene Fotos.');
        return;
      }
      const result = gallery
        ? await picker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true })
        : await picker.launchCameraAsync({ cameraType: picker.CameraType.back, mediaTypes: ['images'] });
      if (result.canceled) return;
      const next = [...batch];
      for (const asset of result.assets) {
        next.push({ uri: asset.uri, spread: asset.width >= asset.height, auto: true, first: nextFirst(next) });
      }
      setBatch(next);
    } catch {
      setMessage('Die Fotos konnten nicht geladen werden. Versuche es noch einmal.');
    } finally {
      setBusy('');
    }
  }

  async function rotate(i: number) {
    setMessage('');
    setBusy('Foto drehen …');
    try {
      const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
      const photo = await manipulateAsync(batch[i].uri, [{ rotate: 90 }],
        { format: SaveFormat.JPEG, compress: 0.96 });
      if (photo.uri.startsWith('blob:')) urls.current.add(photo.uri);
      setBatch(editCapture(batch, i, { uri: photo.uri, spread: photo.width >= photo.height, auto: true }));
    } catch {
      setMessage('Das Bild konnte nicht gedreht werden.');
    } finally {
      setBusy('');
    }
  }

  async function analyze() {
    const results: ScanPage[] = [];
    let number = 0;
    setMessage('');
    let current = batch;
    try {
      for (let i = 0; i < current.length; i++) {
        let capture = current[i];
        number = i + 1;
        const previous = pages.filter(item => item.source === capture);
        if (previous.length) {
          results.push(...previous);
          continue;
        }
        setBusy(`Foto ${i + 1} von ${current.length} auswerten …`);
        const photo = await readUprightPhoto(capture.uri);
        if (photo.uri.startsWith('blob:')) urls.current.add(photo.uri);
        // A sideways booklet in a portrait photo is a spread once turned upright.
        if (capture.auto && photo.turns % 2) {
          current = editCapture(current, i, { spread: !capture.spread, auto: false });
          capture = current[i];
        }
        results.push(...scanPages(capture, photo.pixels, photo.uri));
      }
      setBatch(current);
      setPages(results);
      go(0);
    } catch {
      setMessage(`Foto ${number} konnte nicht gelesen werden. Entferne es oder nimm es erneut auf.`);
    } finally {
      setBusy('');
    }
  }

  function updatePage(changes: Partial<ScanPage>) {
    setPages(items => items.map((item, i) => i === index ? { ...item, ...changes } : item));
  }

  async function align(corners: Point[]) {
    if (!validCorners(corners)) {
      setMessage('Bitte markiere die vier Ecken im Uhrzeigersinn ab oben links.');
      setPoints([]);
      return;
    }
    setBusy('Seite ausrichten …');
    try {
      const photo = await readPhoto(page.uri);
      updatePage({ corners, ink: detectInk(photo.pixels, corners) });
      if (photo.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri);
      setPoints(null);
      setMessage('');
    } catch {
      setMessage('Ausrichten fehlgeschlagen. Versuche es erneut.');
      setPoints([]);
    } finally {
      setBusy('');
    }
  }

  // One visit ID per stamp for the whole session: a retry after a lost response then
  // conflicts on the key instead of saving the stamp twice.
  function visitId(stampId: string) {
    const known = visitIds.current.get(stampId);
    if (known) return known;
    const id = Crypto.randomUUID();
    visitIds.current.set(stampId, id);
    return id;
  }

  function complete() {
    setPages([]);
    setBatch([]);
    setFinished(true);
    urls.current.forEach(uri => URL.revokeObjectURL(uri));
    urls.current.clear();
  }

  // Returns the stamps the server now lists as visited, or null if that is unknown.
  async function confirmedAfterFailure(pending: Stampbox[]) {
    try {
      const fresh = await refetch({ throwOnError: true });
      if (!fresh.data) return null;
      const visited = new Set(fresh.data.stamps.filter(stamp => stamp.hasVisited).map(stamp => stamp.ID));
      return pending.filter(stamp => visited.has(stamp.ID)).map(stamp => stamp.ID);
    } catch {
      return null;
    }
  }

  async function save() {
    setBusy('Stempel prüfen …');
    setMessage('');
    let pending: Stampbox[] = [];
    try {
      const fresh = await refetch({ throwOnError: true });
      if (!fresh.data) throw new Error();
      const available = indexBookletStamps(fresh.data.stamps);
      pending = selected.filter(stamp => {
        const match = available.get(Number(stamp.number));
        if (match?.hasVisited) return false;
        if (match?.ID !== stamp.ID) throw new Error();
        return true;
      });
      if (pending.length) {
        setBusy(`${pending.length} Stempel speichern …`);
        const visits = pending.map(stamp => ({ id: visitId(stamp.ID), stampId: stamp.ID }));
        await request(token => createStampings(token, visits));
        setSaved(ids => [...ids, ...visits.map(visit => visit.stampId)]);
        onSaved?.();
      }
      complete();
    } catch {
      // A lost response can hide a committed batch, so check the server before reporting.
      const confirmed = pending.length ? await confirmedAfterFailure(pending) : [];
      if (confirmed?.length) {
        setSaved(ids => [...ids, ...confirmed]);
        onSaved?.();
      }
      if (confirmed && pending.length && confirmed.length === pending.length) complete();
      else if (!confirmed) setMessage('Ob die Stempel gespeichert wurden, ist unklar. Versuche es erneut, doppelte Stempel entstehen dabei nicht.');
      else if (confirmed.length) setMessage(`${confirmed.length} gespeichert, die übrigen nicht. Bitte prüfe sie und versuche es erneut.`);
      else setMessage('Es wurde nichts gespeichert. Bitte prüfe die Auswahl und versuche es erneut.');
    } finally {
      await client.invalidateQueries();
      setBusy('');
    }
  }

  if (finished) {
    const summary = saved.length === 0 ? 'Alle ausgewählten Stempel waren schon in deiner Liste.'
      : saved.length === 1 ? '1 neuer Stempel wurde gespeichert.'
        : `${saved.length} neue Stempel wurden gespeichert.`;
    return <Modal visible onRequestClose={onClose} animationType="slide">
      <PageShell eyebrow="Stempelheft" title={saved.length ? 'Stempel gespeichert' : 'Schon gesammelt'}
        subtitle={summary} onBack={onClose} maxWidth={520}>
        <PageButton label="Zur Stempelliste" onPress={onClose} variant="primary" />
      </PageShell>
    </Modal>;
  }

  return <Modal visible onRequestClose={() => !busy && onClose()} animationType="slide">
    <SafeAreaView style={styles.screen}>
      <BuddyBackdrop />
      <KeyboardScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>{collecting ? 'Stempelheft erfassen' : page ? `Seite ${index + 1} von ${pages.length}` : 'Auswahl prüfen'}</Text>
          <Pressable accessibilityRole="button" disabled={!!busy} onPress={onClose} hitSlop={8}>
            <Text style={styles.link}>Schließen</Text>
          </Pressable>
        </View>
        {!!message && <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text>}
        {busy ? <Text accessibilityLiveRegion="polite" style={styles.label}>{busy}</Text> : collecting ? <>
          <Text style={styles.copy}>Fotografiere nacheinander einzelne Seiten im Hochformat oder Doppelseiten im Querformat. Fülle das Bild möglichst gerade aus.</Text>
          <Action label={batch.length ? 'Weiteres Foto aufnehmen' : 'Foto aufnehmen'} onPress={() => capture(false)} />
          <Action label="Fotos auswählen" secondary onPress={() => capture(true)} />
          {batch.length > 0 && <>
            <Text style={styles.label}>Prüfe die erste Stempelnummer oben links</Text>
            <Text style={styles.copy}>Wir zählen pro Einzelseite 12 Stempel weiter, pro Doppelseite 24. Tippe auf das Foto zum Vergrößern oder auf den Seitentyp zum Ändern.</Text>
            {batch.map((item, i) => <View key={i} style={styles.header}>
              <View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Foto ${i + 1} vergrößern`} onPress={() => setPreview(i)}>
                  <Image source={{ uri: item.uri }} style={styles.thumb} resizeMode="contain" />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Foto ${i + 1} drehen`} onPress={() => rotate(i)}>
                  <Text style={styles.turn}>↻ Drehen</Text>
                </Pressable>
              </View>
              <View style={styles.grow}>
                <Text>Foto {i + 1}</Text>
                <Pressable accessibilityRole="button" onPress={() => setBatch(editCapture(batch, i, { spread: !item.spread, auto: false }))}>
                  <Text style={styles.link}>{item.spread ? 'Doppelseite' : 'Einzelseite'}</Text>
                </Pressable>
              </View>
              <TextInput accessibilityLabel={`Erste Nummer Foto ${i + 1}`} style={styles.input} value={item.first}
                keyboardType="number-pad" maxLength={3} selectTextOnFocus placeholder="Nr."
                onChangeText={first => setBatch(editCapture(batch, i, { first }))} />
              <Pressable accessibilityRole="button" accessibilityLabel={`Foto ${i + 1} entfernen`} hitSlop={6}
                onPress={() => setBatch(batch.filter((_, j) => i !== j))}><Text style={styles.remove}>×</Text></Pressable>
            </View>)}
            {!ready && <Text style={styles.copy}>Trage für jedes Foto eine Startnummer von 1 bis 222 ein.</Text>}
          </>}
          <Text style={styles.copy}>Deine Fotos bleiben auf diesem Gerät.</Text>
        </> : !data ? (isError ? <Action label="Stempelliste erneut laden" onPress={() => void refetch()} /> :
          <Text style={styles.copy}>Stempelliste wird geladen …</Text>) : points && page ? <>
          <Text style={styles.copy}>Markiere nur das Raster der Seite ab Nr. {page.first}, ohne Überschrift. Die Auswahl dieser Seite wird neu berechnet.</Text>
          <Text style={styles.label}>Ecke {points.length + 1} · {['Oben links', 'Oben rechts', 'Unten rechts', 'Unten links'][points.length]}</Text>
          <Pressable accessibilityLabel="Ecke im Bild markieren" style={{ aspectRatio: page.aspect, width: '100%' }}
            onLayout={e => { frame.current = e.nativeEvent.layout; }}
            onPress={event => {
              const { locationX, locationY, offsetX, offsetY } = event.nativeEvent as typeof event.nativeEvent & { offsetX?: number; offsetY?: number };
              const target = event.currentTarget as unknown as HTMLElement;
              const { width, height } = Platform.OS === 'web'
                ? { width: target.clientWidth, height: target.clientHeight } : frame.current;
              if (width && height) {
                const next = [...points, { x: (offsetX ?? locationX) / width, y: (offsetY ?? locationY) / height }];
                if (next.length === 4) void align(next);
                else setPoints(next);
              }
            }}>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}><Image source={{ uri: page.uri }} style={StyleSheet.absoluteFill} /></View>
            {points.map((p, i) => <View key={i} pointerEvents="none" style={[styles.dot, { left: `${p.x * 100}%`, top: `${p.y * 100}%` }]} />)}
          </Pressable>
          <Action label="Neu beginnen" secondary onPress={() => setPoints([])} />
          <Action label="Abbrechen" secondary onPress={() => setPoints(null)} />
        </> : page ? <>
          <Text style={styles.copy}>Tippe auf Felder, um die Auswahl zu ändern. Prüfe bei schrägen Fotos die Zuordnung.</Text>
          <PageGrid page={page} stamps={stamps} saved={saved} onChange={ink => updatePage({ ink })} />
          <Pressable accessibilityRole="button" onPress={() => setPoints([])}><Text style={styles.link}>Raster ausrichten</Text></Pressable>
          <Text style={styles.copy}>{selected.length} neue Stempel im Stapel</Text>
        </> : <>
          <Text style={styles.copy}>Prüfe die Zuordnung vor dem Speichern. Doppelte und bereits gesammelte Stempel werden übersprungen.</Text>
          {pages.map((item, i) => <Pressable key={i} accessibilityRole="button" onPress={() => { go(i); setEditing(true); }} style={styles.summary}>
            <Text style={styles.label}>Seite {i + 1} · Nr. {item.first}–{Math.min(222, item.first + 11)}</Text>
            <StampList items={selectedStamps([item], stamps, saved)} />
            <Text style={styles.link}>Auswahl ändern</Text>
          </Pressable>)}
          {!canPerformWrites && <Text style={styles.copy}>Zum Speichern brauchst du eine Internetverbindung.</Text>}
        </>}
      </KeyboardScrollView>
      {!busy && !points && batch.length > 0 && <View style={styles.footer}>
        {collecting ? <Action disabled={!ready} label={`${batch.length} ${batch.length === 1 ? 'Foto' : 'Fotos'} auswerten`} onPress={analyze} /> :
          <View style={styles.header}>
            <Pressable accessibilityRole="button" onPress={() => { setEditing(false); go(index - 1); }}><Text style={styles.link}>{index === 0 ? 'Fotos' : 'Zurück'}</Text></Pressable>
            <View style={styles.grow}>
              {page ? <Action label={editing || index + 1 === pages.length ? 'Zur Übersicht' : 'Nächste Seite'} onPress={() => go(editing ? pages.length : index + 1)} /> :
                <Action label={`${selected.length} mit heutigem Datum speichern`} disabled={!canPerformWrites || !selected.length} onPress={save} />}
            </View>
          </View>}
      </View>}
      {preview !== null && <Modal visible onRequestClose={() => !busy && setPreview(null)} animationType="fade">
        <GestureHandlerRootView style={styles.grow}><SafeAreaView style={styles.screen}>
          <BuddyBackdrop />
          <View style={styles.preview}>
            <View style={styles.header}>
              <Text style={styles.title}>Foto {preview + 1} von {batch.length}</Text>
              <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => setPreview(null)}>
                <Text style={styles.link}>Zurück</Text>
              </Pressable>
            </View>
            <ZoomablePhoto key={batch[preview].uri} uri={batch[preview].uri} accessibilityLabel={`Foto ${preview + 1} in Großansicht`} />
            {!!message && <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text>}
            <Text style={styles.label}>{batch[preview].spread ? 'Doppelseite' : 'Einzelseite'} · Nr. {batch[preview].first || '–'}</Text>
            <Text style={styles.hint}>Doppeltippen oder mit zwei Fingern vergrößern, dann verschieben.</Text>
            <Action label={busy || '↻ Drehen'} secondary disabled={!!busy} onPress={() => rotate(preview)} />
          </View>
        </SafeAreaView></GestureHandlerRootView>
      </Modal>}
    </SafeAreaView>
  </Modal>;
}

function StampList({ items }: { items: Stampbox[] }) {
  if (!items.length) return <Text style={styles.copy}>Keine neuen Stempel</Text>;
  return <View>
    {items.map(s => <View key={s.ID} testID={`stamp-row-${s.ID}`} style={styles.row}>
      <Text style={styles.number}>{s.number}</Text>
      <Text style={[styles.copy, styles.grow]}>{s.name}</Text>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  footer: { width: '100%', maxWidth: 520, alignSelf: 'center', padding: 14, borderTopWidth: 1, borderColor: '#d9dfd4' },
  secondary: { backgroundColor: '#e2ecdf' },
  turn: { textAlign: 'center', color: '#315b43', paddingVertical: 12, fontWeight: '600' },
  preview: { flex: 1, padding: 14, gap: 10 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#eee' },
  remove: { fontSize: 26, padding: 6, color: '#734236' },
  known: { backgroundColor: '#ffffffaa' },
  dot: { position: 'absolute', width: 16, height: 16, margin: -8, borderRadius: 8, borderWidth: 2, borderColor: 'white', backgroundColor: '#185434' },
  summary: { backgroundColor: 'white', padding: 14, borderRadius: 14, gap: 6 },
  screen: { flex: 1, backgroundColor: '#faf9f2' },
  content: { padding: 20, gap: 14, maxWidth: 520, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, color: '#183d2b', fontSize: 24, fontWeight: '700' },
  link: { color: '#315b43', fontWeight: '700', paddingVertical: 12 },
  copy: { color: '#365444', fontSize: 16, lineHeight: 23 },
  label: { color: '#183d2b', fontWeight: '600', fontSize: 16 },
  row: { flexDirection: 'row', gap: 10, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#d9dfd4' },
  number: { minWidth: 32, color: '#183d2b', fontWeight: '700', fontSize: 16, lineHeight: 23, fontVariant: ['tabular-nums'] },
  hint: { color: '#697361', fontSize: 13, lineHeight: 20 },
  input: { borderWidth: 1, borderColor: '#789683', borderRadius: 12, padding: 10, width: 62, backgroundColor: 'white', fontSize: 18 },
  grid: { aspectRatio: columns / rows, width: '100%', flexDirection: 'row', flexWrap: 'wrap' },
  field: { overflow: 'hidden', backgroundColor: '#e8e8de', width: '33.3333%', height: '25%', borderWidth: 1, borderColor: '#5558', alignItems: 'flex-start' },
  active: { backgroundColor: '#2d855d30', borderColor: '#165735', borderWidth: 3 },
  tag: { backgroundColor: 'white', padding: 3, fontWeight: '600', fontSize: 12 },
  checked: { backgroundColor: '#165735', color: 'white' },
  button: { backgroundColor: '#315b43', padding: 15, borderRadius: 16, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  white: { fontWeight: '700', color: 'white', fontSize: 16 },
});

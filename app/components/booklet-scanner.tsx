import { themedStyles, useTheme } from '@/hooks/use-theme';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { IconSwap } from '@/components/ui/feedback';
import Svg, { Line, Polygon } from 'react-native-svg';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from '@/components/safe-area';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { CompletionConfetti, useCompletionConfetti } from '@/components/completion-confetti';
import { BookletCamera, clearCameraPhotos, deleteCameraPhoto, type CameraPhoto } from '@/components/booklet-camera';
import { announce, BookletScanProgress, type ScanState } from '@/components/booklet-scan-progress';
import { DayDialog } from '@/components/booklet-number-grid';
import { BuddyBackdrop, PageButton, PageShell } from '@/components/page-shell';
import { ScanDatesDialog } from '@/components/scan-dates-dialog';
import { SpecialStampPicker } from '@/components/special-stamp-picker';
import { StampSelectionCelebration } from '@/components/stamp-selection-feedback';
import { StampingSuccessCard, useOpenBadges } from '@/components/stamping-success-card';
import { DialogCard } from '@/components/ui/motion';
import { ZoomablePhoto } from '@/components/zoomable-photo';
import { fieldDates, readTextLines } from '@/lib/booklet-dates';
import { cropPass, loadImagePicker, readMarkedPhoto, readPageNumber, readPhoto, readUprightPhoto, rotatePhoto } from '@/lib/booklet-photo';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { publishStampingSuccess, type StampingFeedback } from '@/lib/stamping-feedback';
import { createStampings, fetchStampingFeedback, type StampBooklet, type Stampbox, type VisitStamping } from '@/lib/api';
import { useAuthorizedRequest, useBookletVisitsQuery, useStampsOverviewQuery } from '@/lib/queries';
import { formatVisitDay, visitNoon } from '@/lib/redate-visits';
import { isSpecialStamp } from '@/lib/stamp-catalog';
import {
  bookletPage, bookletSpread, columns, gridLines, indexBookletStamps, movePage, nearestCorner, nextFirst,
  pageInk, pageProjection, pageStarts, passGrids, passSpread, renumberPage, rows,
  scanPages, selectedStamps, turnPoints, unassignedStamps, untouchedFinds, validCorners, updateCapture, validPass, type Capture, type PhotoPixels, type Point, type ScanPage,
} from '@/lib/booklet-scan';

function Action({ label, onPress, disabled, secondary }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  const styles = useStyles();
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
    <Text style={[styles.white, secondary && styles.label]}>{label}</Text>
  </Pressable>;
}

const cornerNames = ['Oben links', 'Oben rechts', 'Unten rechts', 'Unten links'];

// The photo at its own aspect ratio. A touch away from the corners adds one until there are four;
// a touch on a corner drags it. The corners span an area with the field grids inside.
function CornerCanvas({ uri, aspect, points, grids, label, onChange, onDrag }: {
  uri: string; aspect: number; points: Point[]; grids: Point[][]; label: string;
  onChange: (points: Point[]) => void; onDrag: (active: boolean) => void;
}) {
  const styles = useStyles();
  const canvas = useRef<ViewInstance>(null);
  const frame = useRef({ width: 0, height: 0 });
  const dragged = useRef(-1);
  // Moves can arrive before the next render, so they build on the latest corners.
  const current = useRef(points);
  useLayoutEffect(() => { current.current = points; }, [points]);
  function emit(next: Point[]) {
    current.current = next;
    onChange(next);
  }
  function release() {
    dragged.current = -1;
    onDrag(false);
  }
  function touchPoint(event: GestureResponderEvent): Point | null {
    const { locationX, locationY, pageX, pageY } = event.nativeEvent;
    let x = locationX / frame.current.width;
    let y = locationY / frame.current.height;
    if (Platform.OS === 'web') {
      // Measure against the canvas itself, not the element under the pointer.
      const rect = (canvas.current as unknown as HTMLElement | null)?.getBoundingClientRect?.();
      if (rect?.width && Number.isFinite(pageX)) {
        x = (pageX - window.scrollX - rect.left) / rect.width;
        y = (pageY - window.scrollY - rect.top) / rect.height;
      }
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  }
  const polygon = points.map(p => `${p.x},${p.y}`).join(' ');
  // The page must not scroll or pan while a corner moves: on web the browser keeps the touch,
  // on native the parent switches its scrolling off during the drag.
  return <View ref={canvas} accessible accessibilityLabel={label}
    style={[{ aspectRatio: aspect, width: '100%' }, Platform.OS === 'web' && ({ touchAction: 'none', userSelect: 'none' } as object)]}
    onLayout={e => { frame.current = e.nativeEvent.layout; }}
    onStartShouldSetResponder={() => true}
    onMoveShouldSetResponder={() => true}
    onResponderTerminationRequest={() => false}
    onResponderGrant={event => {
      const touch = touchPoint(event);
      if (!touch) return;
      onDrag(true);
      const near = nearestCorner(current.current, touch, aspect);
      if (near >= 0) dragged.current = near;
      else if (current.current.length < 4) {
        dragged.current = current.current.length;
        emit([...current.current, touch]);
      } else dragged.current = -1;
    }}
    onResponderMove={event => {
      const touch = dragged.current >= 0 && touchPoint(event);
      if (touch) emit(current.current.map((p, i) => i === dragged.current ? touch : p));
    }}
    onResponderRelease={release}
    onResponderTerminate={release}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}><Image source={{ uri }} style={StyleSheet.absoluteFill} /></View>
    {points.length > 1 && <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 1 1"
      preserveAspectRatio="none">
      <Polygon points={polygon} fill={points.length === 4 ? '#2d855d40' : 'none'} stroke="#ffffff" strokeWidth={3}
        vectorEffect="non-scaling-stroke" />
      <Polygon points={polygon} fill="none" stroke="#165735" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {points.length === 4 && grids.flatMap(gridLines).map(([a, b], i) => <Line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
        stroke="#ffffffcc" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
    </Svg>}
    {points.map((p, i) => <View key={i} pointerEvents="none" style={[styles.dot, { left: `${p.x * 100}%`, top: `${p.y * 100}%` }]}>
      <Text style={styles.dotLabel}>{i + 1}</Text>
    </View>)}
  </View>;
}

const countInk = (pages: ScanPage[]) => pages.reduce((sum, page) => sum + page.ink.filter(Boolean).length, 0);

/** A running analysis with the photos and pages it has changed so far. */
type ScanRun = { batch: Capture[]; pages: ScanPage[]; kept: ScanPage[]; stopped: boolean };

const pageRange = (first: number) => `${first}–${Math.min(222, first + 11)}`;
const pageName = (page: ScanPage) => page.source.special ? 'Sonderstempel' : `Nr. ${pageRange(page.first)}`;

function PageGrid({ page, stamps, saved, onChange, onPageChange }: {
  page: ScanPage; stamps: ReadonlyMap<number, Stampbox>; saved: string[]; onChange: (ink: boolean[]) => void;
  /** `special` for a page without numbers. */
  onPageChange: (first: number, special?: boolean) => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  // A number that was not read is only a guess, so the page has to be chosen first.
  const { numbered, special } = page.source;
  const choosing = expanded || !numbered;
  // The grid takes the height left on the screen, so a correct page needs no scrolling.
  const [space, setSpace] = useState<{ width: number; height: number }>();
  const { fontScale } = useWindowDimensions();
  const width = space && Math.min(space.width, space.height * columns / rows);
  // The right side of a spread cannot be the first page of the booklet.
  const starts = pageStarts.filter(first => first >= page.first - Number(page.source.first) + 1);
  const project = pageProjection(page.corners);
  // Numbers that are only guessed would name the wrong places.
  const fields = special || !numbered ? page.ink.map(() => undefined) : bookletPage(stamps, page.first);
  return <>
    <View style={[styles.header, styles.wrap]}>
      <Text style={styles.label}>{numbered ? '' : 'Vermutlich '}{pageName(page)}</Text>
      {numbered && <Pressable accessibilityRole="button" accessibilityLabel="Andere Seite wählen" accessibilityState={{ expanded: choosing }}
        onPress={() => setExpanded(!expanded)} style={styles.expand}>
        <Text style={styles.link}>Seite ändern</Text>
        <IconSwap name={choosing ? 'chevron-up' : 'chevron-down'} size={18} color={colors.ink('#315b43')} />
      </Pressable>}
      {[true, false].map(value => <Pressable key={String(value)} accessibilityRole="button"
        onPress={() => onChange(page.ink.map((ink, i) => value && !special && page.first + i > 222 ? ink : value))}>
        <Text style={styles.link}>{value ? 'Alle' : 'Keine'}</Text>
      </Pressable>)}
    </View>
    {choosing && <>
      <Text style={styles.copy}>Welche Nummern stehen auf dieser Seite? Deine Auswahl bleibt auf den Feldern.</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: !!special }} style={[styles.start, styles.startSpecial, special && styles.startActive]}
        onPress={() => { setExpanded(false); if (!special) onPageChange(page.first, true); }}>
        <Text style={styles.startLabel}>Keine Nummern: Seite mit Sonderstempeln</Text>
      </Pressable>
      <View style={styles.starts}>
        {starts.map(first => {
          const chosen = !!numbered && !special && first === page.first;
          return <Pressable key={first} accessibilityRole="button" accessibilityLabel={`Nr. ${pageRange(first)}`}
            accessibilityState={{ selected: chosen }} style={[styles.start, chosen && styles.startActive]}
            onPress={() => { setExpanded(false); if (!chosen) onPageChange(first); }}>
            <Text style={styles.startLabel}>{pageRange(first)}</Text>
          </Pressable>;
        })}
      </View>
    </>}
    <View style={[styles.gridSpace, { minHeight: 240 * Math.max(1, fontScale) }, space && { maxHeight: space.width * rows / columns }]}
      onLayout={e => setSpace(e.nativeEvent.layout)}>
      <View style={[styles.grid, width ? { width } : styles.unmeasured]}>
        {fields.map((s, i) => {
          const known = s && (s.hasVisited || saved.includes(s.ID));
          const active = !known && page.ink[i];
          const u = (i % columns + 0.5) / columns;
          const v = (Math.floor(i / columns) + 0.5) / rows;
          const center = project(u, v);
          const dx = project(u + 0.5 / columns, v).x - project(u - 0.5 / columns, v).x;
          const dy = project(u, v + 0.5 / rows).y - project(u, v - 0.5 / rows).y;
          return <Pressable key={i} accessibilityRole="checkbox" accessibilityState={{ checked: !!active }}
            accessibilityLabel={s ? `${s.number} ${s.name}${known ? ', schon da' : ''}` : `Feld ${i + 1} ohne Zuordnung`}
            disabled={known} style={styles.field}
            onPress={() => onChange(page.ink.map((value, j) => i === j ? !value : value))}>
            <Image source={{ uri: page.uri }} resizeMode="stretch" style={{
              position: 'absolute', width: `${100 / dx}%`, height: `${100 / dy}%`,
              left: `${50 - center.x * 100 / dx}%`, top: `${50 - center.y * 100 / dy}%`,
            }} />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, active && styles.active, known && styles.known]} />
            <Text style={[styles.tag, active && styles.checked]}>{s ? `${active ? '✓ ' : ''}${s.number}${known ? ' · Schon da' : ''}` : active ? '✓ Stempel' : '–'}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  </>;
}

function addPhoto(batch: Capture[], photo: CameraPhoto): Capture[] {
  return [...batch, {
    uri: photo.uri, spread: photo.width >= photo.height, auto: true, first: nextFirst(batch) || '1',
    aspect: photo.width && photo.height ? photo.width / photo.height : undefined,
  }];
}

/** Stamps with the visited state of the given booklet, or of the primary one. */
function useScanStamps(bookletId?: string) {
  const overview = useStampsOverviewQuery();
  const { data: visits, refetch: refetchVisits, isError } = useBookletVisitsQuery(bookletId);
  const stamps = overview.data?.stamps;
  const data = useMemo(() => bookletId ? stamps && visits && withVisits(stamps, visits) : stamps && { stamps }, [bookletId, stamps, visits]);
  if (!bookletId) return { ...overview, data };
  return { data, isError: isError || overview.isError, refetch: async (options?: { throwOnError: boolean }) => {
    const [fresh, own] = await Promise.all([overview.refetch(options), refetchVisits(options)]);
    return { data: fresh.data && own.data && withVisits(fresh.data.stamps, own.data) };
  } };
}

function withVisits(stamps: Stampbox[], visits: VisitStamping[]) {
  const visited = new Set(visits.map(visit => visit.stamp_ID));
  return { stamps: stamps.map(stamp => ({ ...stamp, hasVisited: visited.has(stamp.ID) })) };
}

/** Saves into the given booklet. Without one, the server uses the primary booklet. */
export function BookletScanner({ onClose, onSaved, booklet }: {
  onClose: () => void; onSaved?: () => void; booklet?: Pick<StampBooklet, 'ID' | 'name'>;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const { canPerformWrites } = useAuth();
  const owner = useIdTokenClaims<{ sub?: string }>()?.sub;
  const { data, refetch, isError } = useScanStamps(booklet?.ID);
  const request = useAuthorizedRequest();
  const client = useQueryClient();
  const [batch, setBatch] = useState<Capture[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  // Photo whose pass corners are being marked, with the corners tapped so far.
  const [marking, setMarking] = useState<{ index: number; points: Point[]; error?: string } | null>(null);
  const [pages, setPages] = useState<ScanPage[]>([]);
  // -1 collects photos, 0…n-1 reviews pages, n shows the final selection.
  const [index, setIndex] = useState(-1);
  const collecting = index < 0;
  const [editing, setEditing] = useState(false);
  const [points, setPoints] = useState<Point[] | null>(null);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState<ScanState | null>(null);
  const scan = useRef<ScanRun | null>(null);
  // Photos the last analysis could not read, until they are changed.
  const [failures, setFailures] = useState<Capture[]>([]);
  const [message, setMessage] = useState('');
  const [finished, setFinished] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const scroll = useRef<ScrollViewInstance>(null);
  const urls = useRef(new Set<string>());
  // Upright crops of marked passes, by the corner list they belong to. Kept apart from the
  // captures, so a late crop neither replaces a capture (and its scanned pages) nor gets lost.
  const [previews, setPreviews] = useState<{ corners: Point[]; uri: string }[]>([]);
  const mounted = useRef(true);
  // Turns off page scrolling while a corner is dragged.
  const [dragging, setDragging] = useState(false);
  const visitIds = useRef(new Map<string, string>());
  const [feedback, setFeedback] = useState<StampingFeedback | null>(null);
  const [celebrated, setCelebrated] = useState(false);
  const finishCelebration = useCallback(() => setCelebrated(true), []);
  // What the global message still has to report once the scanner is closed: badges of visits
  // sent to the server that this page has not shown, e.g. because it was left early.
  const unreported = useRef<{ owner: string; visitIds: string[] } | null>(null);
  // Without new stamps there is no celebration to wait for.
  const showBadges = !!feedback?.newBadges.length && (celebrated || !saved.length);
  useEffect(() => {
    if (showBadges || feedback?.newBadges.length === 0) unreported.current = null;
  }, [feedback, showBadges]);
  useEffect(() => {
    const blobs = urls.current;
    mounted.current = true;
    clearCameraPhotos();
    return () => {
      mounted.current = false;
      clearCameraPhotos();
      if (scan.current) scan.current.stopped = true;
      if (unreported.current) publishStampingSuccess({ ...unreported.current, badgesOnly: true });
      blobs.forEach(uri => URL.revokeObjectURL(uri));
    };
  }, []);
  const page = pages[index];
  const stamps = useMemo(() => indexBookletStamps(data?.stamps ?? []), [data?.stamps]);
  const regular = selectedStamps(pages, stamps, saved);
  // Special stamps cannot be told from the photo, so they are chosen from the list.
  const [specialIds, setSpecialIds] = useState<string[]>([]);
  const specials = useMemo(() => (data?.stamps ?? []).filter(stamp => isSpecialStamp(stamp) && !stamp.hasVisited && !saved.includes(stamp.ID))
    .sort((a, b) => a.name.localeCompare(b.name, 'de')), [data?.stamps, saved]);
  const chosenSpecials = specials.filter(stamp => specialIds.includes(stamp.ID));
  // Chosen stamps that are collected by now, e.g. after a partly failed save, keep their place in the count.
  const placedSpecials = specialIds.filter(id => !specials.some(stamp => stamp.ID === id));
  const foundSpecials = Math.max(0, unassignedStamps(pages, stamps) - placedSpecials.length);
  const unassigned = Math.max(0, foundSpecials - chosenSpecials.length);
  const selected = [...regular, ...chosenSpecials];
  // Days chosen by hand, by stamp; null for today. They replace a date read in the photo.
  const [chosenDays, setChosenDays] = useState<ReadonlyMap<string, Date | null>>(new Map());
  const readDays = useMemo(() => writtenDays(pages, stamps), [pages, stamps]);
  // All stamps without a day get the time of saving.
  const days = useMemo(() => {
    const result = new Map(readDays);
    chosenDays.forEach((day, id) => { if (day) result.set(id, day); else result.delete(id); });
    return result;
  }, [readDays, chosenDays]);
  const suggested = useMemo(() => new Set([...readDays.keys()].filter(id => !chosenDays.has(id))), [readDays, chosenDays]);
  const suggestions = selected.filter(stamp => suggested.has(stamp.ID)).length;
  const dated = selected.filter(stamp => days.has(stamp.ID)).length;
  const [dialog, setDialog] = useState<'specials' | 'day' | 'days' | null>(null);
  // Pages with a guessed number must be chosen before anything can be saved.
  const guessed = !!page && !page.source.numbered;

  function go(next: number) {
    if (next === pages.length || next < 0) setEditing(false);
    setIndex(next);
    setPoints(null);
    setMessage('');
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  // Leaves the review for the final selection, or for the first page that still has to be chosen.
  function finishReview() {
    const open = pages.findIndex(item => !item.source.numbered);
    go(open < 0 ? pages.length : open);
  }

  // `camera` opens our own camera for several photos. `system` is the camera app with one photo:
  // the only way on the web, and the fallback if our own camera does not start.
  async function capture(source: 'camera' | 'system' | 'gallery') {
    setMessage('');
    setBusy(source === 'camera' ? 'Kamera öffnen …' : 'Fotos laden …');
    try {
      const picker = await loadImagePicker();
      if (source !== 'gallery' && Platform.OS !== 'web' && !(await picker.requestCameraPermissionsAsync()).granted) {
        setMessage('Erlaube den Kamerazugriff in den Einstellungen oder wähle vorhandene Fotos.');
        return;
      }
      if (source === 'camera') {
        setCameraOpen(true);
        return;
      }
      const result = source === 'gallery'
        ? await picker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true })
        : await picker.launchCameraAsync({ cameraType: picker.CameraType.back, mediaTypes: ['images'] });
      if (result.canceled) return;
      setBatch(items => result.assets.reduce(addPhoto, items));
    } catch {
      setMessage(source === 'gallery' ? 'Die Fotos konnten nicht geladen werden. Versuche es noch einmal.'
        : 'Die Kamera ist nicht verfügbar. Wähle vorhandene Fotos aus.');
    } finally {
      setBusy('');
    }
  }

  function removePhoto(i: number) {
    deleteCameraPhoto(batch[i].uri);
    setBatch(batch.filter((_, j) => i !== j));
    if (batch.length > 1) return;
    // Without photos the next ones may show another booklet.
    setSpecialIds([]);
    setChosenDays(new Map());
  }

  async function rotate(i: number) {
    setMessage('');
    setBusy('Foto drehen …');
    try {
      const photo = await rotatePhoto(batch[i].uri);
      if (photo.uri.startsWith('blob:')) urls.current.add(photo.uri);
      const corners = batch[i].corners && turnPoints(batch[i].corners!, 1);
      const aspect = photo.width / photo.height;
      // A photo turned by hand stays as turned; marked corners turn with it and keep the page count.
      setBatch(updateCapture(batch, i, {
        uri: photo.uri, spread: corners ? passSpread(corners, aspect) : photo.width >= photo.height, auto: true,
        upright: true, aspect, corners,
      }));
      if (corners) void showPass(photo.uri, corners, aspect);
    } catch {
      setMessage('Das Bild konnte nicht gedreht werden.');
    } finally {
      setBusy('');
    }
  }

  // Reads the photos one after another. A photo that fails does not stop the others.
  // `earlier` are the pages of each photo before it has to be read again; they keep their changes.
  async function analyze(items = batch, kept = pages, target = 0, earlier: ScanPage[][] = []) {
    // A double tap must not start a second run beside the first.
    if (scan.current) return;
    const run: ScanRun = { batch: items, pages: [], kept, stopped: false };
    scan.current = run;
    const finished: ScanState['finished'] = [];
    const failed: number[] = [];
    setMessage('');
    setFailures([]);
    for (let i = 0; i < run.batch.length; i++) {
      const number = i + 1;
      const previous = kept.filter(item => item.source === run.batch[i]);
      try {
        const scanned = previous.length ? previous
          : (await scanPhoto(run, i, { number, total: run.batch.length, finished: [...finished] })).map((item, side) => {
            const old = earlier[i]?.[side];
            return old ? movePage(old, item.source, item.first) : item;
          });
        if (run.stopped) return;
        run.pages.push(...scanned);
        const { numbered } = scanned[0].source;
        finished.push({ number, found: countInk(scanned), range: numbered
          ? scanned[0].source.special ? 'Sonderstempel' : `Nr. ${scanned[0].first}–${Math.min(222, scanned[scanned.length - 1].first + 11)}` : undefined });
      } catch {
        if (run.stopped) return;
        failed.push(i);
        finished.push({ number, found: 0, failed: true });
      }
    }
    scan.current = null;
    setProgress(null);
    // Reading a page again during the review is a correction, not a finished scan.
    if (failed.length || collecting) void triggerHaptic(failed.length ? 'error' : 'success');
    if (!failed.length) {
      setBatch(run.batch);
      setPages(run.pages);
      go(target);
      return;
    }
    keepScanned(run);
    if (collecting) setFailures(failed.map(i => run.batch[i]));
    const names = failed.map(i => i + 1).join(', ').replace(/, (\d+)$/, ' und $1');
    const text = failed.length === 1 ? `Foto ${names} konnte nicht gelesen werden. Entferne es oder nimm es erneut auf.`
      : `Foto ${names} konnten nicht gelesen werden. Entferne sie oder nimm sie erneut auf.`;
    setMessage(text);
    announce(text);
  }

  async function scanPhoto(run: ScanRun, i: number, state: Pick<ScanState, 'number' | 'total' | 'finished'>) {
    let capture = run.batch[i];
    const update = (patch: Partial<Capture>) => {
      run.batch = updateCapture(run.batch, i, patch);
      capture = run.batch[i];
    };
    // Guess from the photo before, whose number may have been read by now.
    const counted = !capture.numbered && i > 0 && nextFirst([run.batch[i - 1]]);
    if (counted && counted !== capture.first) update({ first: counted });
    const shown = { ...state, uri: capture.uri, reading: !capture.numbered, fields: 0 };
    setProgress(shown);
    const photo: { uri: string; pixels: PhotoPixels; turns: number; corners?: Point[] } = capture.corners
      ? await readMarkedPhoto(capture.uri, capture.corners, capture.aspect)
      : capture.upright ? { ...await readPhoto(capture.uri), turns: 0 } : await readUprightPhoto(capture.uri);
    if (photo.uri.startsWith('blob:')) {
      if (mounted.current) urls.current.add(photo.uri);
      else URL.revokeObjectURL(photo.uri);
    }
    if (run.stopped) return [];
    if (capture.auto) {
      // A spread in a portrait photo is still a spread. The paper check only adds spreads:
      // a light table below a spread could pass for the rest of a single page.
      const spread = photo.corners ? passSpread(photo.corners, photo.pixels.width / photo.pixels.height)
        : bookletSpread(photo.pixels) || (photo.turns % 2 ? !capture.spread : capture.spread);
      if (spread !== capture.spread) update({ spread, auto: false });
    }
    const scanned = scanPages(capture, photo.pixels, photo.uri, photo.corners);
    const text = readTextLines(capture.uri, photo.turns);
    const withText = async (items: ScanPage[]) => {
      const lines = await text;
      return items.map(item => ({ ...item, lines }));
    };
    if (capture.numbered) return withText(scanned);
    const found = countInk(scanned);
    // An unread number keeps the counted one as a guess, which the review asks to confirm.
    const first = await readPageNumber(capture.uri, photo.turns, scanned, fields => {
      if (run.stopped) throw new Error();
      setProgress({ ...shown, found, fields });
    }).catch(() => null);
    if (run.stopped || !first) return withText(scanned);
    update({ first: String(first), numbered: true });
    return withText(scanPages(capture, photo.pixels, photo.uri, photo.corners));
  }

  // Photos read so far need no second pass. A page read again during the review stays as it was.
  function keepScanned(run: ScanRun) {
    if (!collecting) return;
    setBatch(run.batch);
    setPages([...run.pages, ...run.kept.filter(item => run.batch.includes(item.source) && !run.pages.includes(item))]);
  }

  // Returns at once; the step still running ends in the background without any effect.
  function cancelScan() {
    const run = scan.current;
    if (!run) return;
    run.stopped = true;
    scan.current = null;
    keepScanned(run);
    setProgress(null);
  }

  function updatePage(changes: Partial<ScanPage>) {
    setPages(items => items.map((item, i) => i === index ? { ...item, ...changes } : item));
  }

  function changePage(first: number, special?: boolean) {
    const next = renumberPage(batch, pages, page, first, special);
    if (next.pages.length !== pages.length) {
      void analyze(next.batch, next.pages, index, batch.map(source => pages.filter(item => item.source === source)));
      return;
    }
    setBatch(next.batch);
    setPages(next.pages);
  }

  async function align(corners: Point[]) {
    if (!validCorners(corners)) {
      setMessage('Die Ecken liegen nicht im Uhrzeigersinn ab oben links. Verschiebe sie oder beginne neu.');
      return;
    }
    setBusy('Seite ausrichten …');
    try {
      const photo = await readPhoto(page.uri);
      updatePage({ corners, ...pageInk(photo.pixels, corners, page.first, page.source.special) });
      if (photo.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri);
      setPoints(null);
      setMessage('');
    } catch {
      setMessage('Ausrichten fehlgeschlagen. Versuche es erneut.');
    } finally {
      setBusy('');
    }
  }

  // The marking canvas needs the photo's real shape; some pickers report no size.
  const markedUri = marking ? batch[marking.index]?.uri : undefined;
  const markedAspect = marking ? batch[marking.index]?.aspect : undefined;
  useEffect(() => {
    if (!markedUri || markedAspect) return;
    Image.getSize(markedUri, (width, height) => {
      if (width && height) setBatch(items => items.map(item => item.uri === markedUri ? { ...item, aspect: width / height } : item));
    }, () => setMarking(current => current && { ...current, error: 'Das Foto konnte nicht geladen werden.' }));
  }, [markedUri, markedAspect]);

  // Shows the upright crop of the pass in the photo list once it is ready.
  async function showPass(uri: string, corners: Point[], aspect: number) {
    try {
      const photo = await cropPass(uri, corners, aspect);
      if (!mounted.current) {
        if (photo.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri);
        return;
      }
      if (photo.uri.startsWith('blob:')) urls.current.add(photo.uri);
      setPreviews(items => [...items.filter(item => item.corners !== corners), { corners, uri: photo.uri }]);
    } catch {
      // Without a crop the list keeps showing the whole photo.
    }
  }

  function confirmCorners() {
    if (!marking) return;
    const { aspect } = batch[marking.index];
    const { points } = marking;
    if (!aspect || points.length < 4) return;
    if (!validPass(points, aspect)) {
      setMarking({ ...marking, error: 'Die Ecken liegen nicht im Uhrzeigersinn ab oben links an der grünen Überschrift. Verschiebe sie oder beginne neu.' });
      return;
    }
    // Marked corners show the page count; a later tap on the page type still overrides it.
    setBatch(updateCapture(batch, marking.index, { corners: points, spread: passSpread(points, aspect), auto: true }));
    void showPass(batch[marking.index].uri, points, aspect);
    setMarking(null);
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

  // Runs beside the celebration. A failure changes nothing about the saved stamps.
  async function loadBadges() {
    const ids = unreported.current?.visitIds;
    if (!ids) return;
    try {
      const result = await request(token => fetchStampingFeedback(token, ids));
      if (mounted.current) setFeedback(result);
    } catch {
      // Closing the scanner asks once more.
    }
  }

  function complete() {
    void loadBadges();
    setPages([]);
    setBatch([]);
    clearCameraPhotos();
    setFinished(true);
    urls.current.forEach(uri => URL.revokeObjectURL(uri));
    urls.current.clear();
    setPreviews([]);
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

  function redate(ids: string[], day: Date | null) {
    setChosenDays(current => new Map([...current, ...ids.map(id => [id, day] as const)]));
  }

  async function save() {
    setBusy('Stempel prüfen …');
    setMessage('');
    let pending: Stampbox[] = [];
    try {
      const fresh = await refetch({ throwOnError: true });
      if (!fresh.data) throw new Error();
      const available = indexBookletStamps(fresh.data.stamps);
      const byId = new Map(fresh.data.stamps.map(stamp => [stamp.ID, stamp]));
      pending = selected.filter(stamp => {
        const match = isSpecialStamp(stamp) ? byId.get(stamp.ID) : available.get(Number(stamp.number));
        if (match?.hasVisited) return false;
        if (match?.ID !== stamp.ID) throw new Error();
        return true;
      });
      if (pending.length) {
        setBusy(`${pending.length} Stempel speichern …`);
        const visits = pending.map(stamp => {
          const day = days.get(stamp.ID);
          return { id: visitId(stamp.ID), stampId: stamp.ID, ...(booklet && { bookletId: booklet.ID }), ...(day && { visitedAt: visitNoon(day) }) };
        });
        // The server ignores IDs it did not save, so a lost response or a failed attempt is safe here.
        if (owner) unreported.current = { owner, visitIds: [...visitIds.current.values()] };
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
      const allSaved = !!confirmed && pending.length > 0 && confirmed.length === pending.length;
      if (!allSaved) void triggerHaptic('error');
      if (allSaved) complete();
      else if (!confirmed) setMessage('Ob die Stempel gespeichert wurden, ist unklar. Versuche es erneut, doppelte Stempel entstehen dabei nicht.');
      else if (confirmed.length) setMessage(`${confirmed.length} gespeichert, die übrigen nicht. Bitte prüfe sie und versuche es erneut.`);
      else setMessage('Es wurde nichts gespeichert. Bitte prüfe die Auswahl und versuche es erneut.');
    } finally {
      await client.invalidateQueries();
      setBusy('');
    }
  }

  // The same modal as below, so the review turns into this page instead of closing first.
  if (finished) return <Modal visible onRequestClose={onClose} animationType="slide">
    <FinishedPage count={saved.length} booklet={booklet} onClose={onClose} onCelebrated={finishCelebration}
      feedback={showBadges ? feedback : null} />
  </Modal>;

  return <Modal visible onRequestClose={() => { if (progress) cancelScan(); else if (!busy) onClose(); }} animationType="slide">
    <SafeAreaView style={styles.screen}>
      <BuddyBackdrop />
      <ScrollView ref={scroll} contentContainerStyle={[styles.content, page && !points && styles.review]} scrollEnabled={!dragging}>
        <View style={styles.header}>
          <Text style={styles.title}>{collecting ? 'Stempelheft erfassen' : page ? `Seite ${index + 1} von ${pages.length}` : 'Auswahl prüfen'}</Text>
          {progress ? <Pressable accessibilityRole="button" onPress={cancelScan} hitSlop={8}>
            <Text style={styles.link}>Abbrechen</Text>
          </Pressable> : data && page && !points ? <Pressable accessibilityRole="button" disabled={!!busy || guessed} onPress={finishReview} hitSlop={8}>
            <Text style={[styles.link, guessed && styles.disabled]}>Fertig</Text>
          </Pressable> : <Pressable accessibilityRole="button" disabled={!!busy} onPress={onClose} hitSlop={8}>
            <Text style={styles.link}>Schließen</Text>
          </Pressable>}
        </View>
        {!!message && <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text>}
        {progress ? <BookletScanProgress {...progress} /> : busy ? <View style={styles.header}>
          <ActivityIndicator color={colors.buddy.accent} />
          <Text accessibilityLiveRegion="polite" style={styles.label}>{busy}</Text>
        </View> : collecting ? <>
          {!batch.length && <View style={styles.summary}>
            <Text style={styles.label}>Sonderstempel trägst du selbst ein</Text>
            <Text style={styles.copy}>Wir erkennen nur die Stempel 1 bis 222. Sonderstempel zählen wir, wenn du ihre Seite mitfotografierst. Welche es sind, wählst du vor dem Speichern aus einer Liste.</Text>
          </View>}
          <Text style={styles.copy}>Fotografiere nacheinander einzelne Seiten im Hochformat oder Doppelseiten im Querformat. Fülle das Bild möglichst gerade aus.</Text>
          <Action label={batch.length ? 'Weitere Fotos aufnehmen' : 'Fotos aufnehmen'} secondary={batch.length > 0}
            onPress={() => capture(Platform.OS === 'web' ? 'system' : 'camera')} />
          <Action label="Fotos auswählen" secondary onPress={() => capture('gallery')} />
          {batch.length > 0 && <>
            <Text style={styles.copy}>Die Stempelnummern lesen wir beim Auswerten aus dem Foto. Tippe auf das Foto zum Vergrößern oder auf den Seitentyp zum Ändern. Liegt das Raster daneben, setze die vier Ecken des Passes.</Text>
            {batch.map((item, i) => <View key={i} style={styles.header}>
              <View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Foto ${i + 1} vergrößern`} onPress={() => setPreview(i)}>
                  <Image source={{ uri: (item.corners && previews.find(p => p.corners === item.corners)?.uri) || item.uri }} style={styles.thumb} resizeMethod="resize" resizeMode="contain" />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Foto ${i + 1} drehen`} onPress={() => rotate(i)}>
                  <Text style={styles.turn}>↻ Drehen</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Ecken von Foto ${i + 1} setzen`}
                  onPress={() => setMarking({ index: i, points: item.corners ?? [] })}>
                  <Text style={styles.turn}>⌗ Ecken</Text>
                </Pressable>
              </View>
              <View style={styles.grow}>
                <Text style={{ color: colors.ink('#000000') }}>Foto {i + 1}</Text>
                {failures.includes(item) ? <Text style={styles.failure}>Nicht lesbar</Text>
                  : <Text style={styles.hint}>{item.corners ? 'Ecken gesetzt' : 'Ecken automatisch'}</Text>}
                <Pressable accessibilityRole="button" onPress={() => setBatch(updateCapture(batch, i, { spread: !item.spread, auto: false }))}>
                  <Text style={styles.link}>{item.spread ? 'Doppelseite' : 'Einzelseite'}</Text>
                </Pressable>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Foto ${i + 1} entfernen`} hitSlop={6}
                onPress={() => removePhoto(i)}><Text style={styles.remove}>×</Text></Pressable>
            </View>)}
          </>}
          <Text style={styles.copy}>Deine Fotos bleiben auf diesem Gerät.</Text>
        </> : !data ? (isError ? <Action label="Stempelliste erneut laden" onPress={() => void refetch()} /> :
          <Text style={styles.copy}>Stempelliste wird geladen …</Text>) : points && page ? <>
          <Text style={styles.copy}>Ziehe die Ecken auf das Raster der Seite ab Nr. {page.first}, ohne Überschrift. Die Auswahl dieser Seite wird danach neu berechnet.</Text>
          <Text style={styles.label}>{points.length < 4 ? `Ecke ${points.length + 1} · ${cornerNames[points.length]}` : 'Ecken verschieben, bis das Raster passt'}</Text>
          <CornerCanvas uri={page.uri} aspect={page.aspect} points={points} grids={validCorners(points) ? [points] : []}
            label="Ecke im Bild markieren" onChange={setPoints} onDrag={setDragging} />
          <Action label="Raster übernehmen" disabled={points.length < 4} onPress={() => void align(points)} />
          <Action label="Neu beginnen" secondary disabled={!points.length} onPress={() => setPoints([])} />
          <Action label="Abbrechen" secondary onPress={() => { setPoints(null); setMessage(''); }} />
        </> : page ? <>
          <Text style={styles.copy}>{!page.source.numbered ? 'Auf dieser Seite haben wir keine Stempelnummern gefunden. Sind hier nur Sonderstempel? Sonst wähle, welche Nummern auf der Seite stehen.'
            : page.source.special ? 'Stimmt die Anzahl? Tippe auf Felder zum Ändern. Welche Sonderstempel es sind, wählst du in der Übersicht.'
              : `Stimmt alles? Tippe auf Felder zum Ändern.${page.first + 11 > 222 && !untouchedFinds(page) ? ' Felder ohne Nummer werten wir nicht aus. Tippe sie an, wenn dort ein Stempel ist.' : ''}`}</Text>
          {page.source.numbered && untouchedFinds(page) > 0 && <View style={styles.summary}>
            <Text style={styles.label}>{openFinds(page)}</Text>
            <Text style={styles.copy}>Tippe auf das Feld, wenn dort ein Stempel ist. Aufgedruckten Text kannst du ignorieren.</Text>
          </View>}
          <PageGrid key={index} page={page} stamps={stamps} saved={saved} onChange={ink => updatePage({ ink, edited: ink.map((value, i) => !!page.edited?.[i] || value !== page.ink[i]) })} onPageChange={changePage} />
          <View style={styles.header}>
            <Pressable accessibilityRole="button" onPress={() => setPoints(page.corners)}><Text style={styles.link}>Raster ausrichten</Text></Pressable>
            <Text style={[styles.hint, styles.count]}>{page.source.special
              ? `${unassignedStamps([page], stamps)} Stempel auf dieser Seite` : `Insgesamt ${selected.length} neue Stempel`}</Text>
          </View>
        </> : <>
          <Text style={styles.copy}>Prüfe die Zuordnung vor dem Speichern. Doppelte und bereits gesammelte Stempel werden übersprungen.</Text>
          {selected.length > 0 && <View style={styles.summary}>
            <Text style={styles.label}>Datum</Text>
            {suggestions > 0 && <Text style={styles.copy}>{suggestions === 1 ? 'Bei 1 Stempel haben wir ein Datum im Foto gelesen. Es ist' : `Bei ${suggestions} Stempeln haben wir ein Datum im Foto gelesen. Sie sind`} unten mit „erkannt“ markiert. Bitte prüfe {suggestions === 1 ? 'es' : 'sie'}, Handschrift lesen wir nicht immer richtig.</Text>}
            <Text style={styles.copy}>{!dated ? 'Alle neuen Stempel bekommen das heutige Datum. Steht im Heft ein anderes, ändere es hier.'
              : dated === selected.length ? 'Alle neuen Stempel haben ein eigenes Datum.'
                : `${dated} Stempel mit eigenem Datum, ${selected.length - dated} mit dem heutigen.`}</Text>
            <Action label={selected.length === 1 ? 'Datum ändern' : 'Datum für alle ändern'} secondary onPress={() => setDialog('day')} />
            {selected.length > 1 && <Action label="Datum für einzelne ändern" secondary onPress={() => setDialog('days')} />}
          </View>}
          {(specials.length > 0 || unassigned > 0) && <View style={styles.summary}>
            <Text style={styles.label}>Sonderstempel</Text>
            {chosenSpecials.length > 0 && <>
              <Text style={styles.copy}>Von dir zugeordnet:</Text>
              <StampList items={chosenSpecials} days={days} suggested={suggested} />
            </>}
            {foundSpecials > 0 && chosenSpecials.length > foundSpecials && <Text style={styles.copy}>Auf den Fotos {foundSpecials === 1 ? 'ist nur 1 Stempel' : `sind nur ${foundSpecials} Stempel`} ohne Nummer markiert, du hast {chosenSpecials.length} Sonderstempel gewählt. Passt das?</Text>}
            {(unassigned > 0 || !chosenSpecials.length) && <Text style={styles.copy}>{unassigned > 0
              ? `${chosenSpecials.length ? 'Noch offen: ' : ''}${unassigned === 1 ? '1 weiterer Stempel' : `${unassigned} weitere Stempel`} erkannt, aber nicht zugeordnet.${specials.length ? ` Wähle aus, ${unassigned === 1 ? 'welcher es ist' : 'welche es sind'}.` : ' In der App fehlt gerade ein passender Sonderstempel.'}`
              : 'Hast du auch Sonderstempel im Heft? Wir erkennen sie nicht automatisch, du kannst sie hier auswählen.'}</Text>}
            {specials.length > 0 && <Action label={chosenSpecials.length ? 'Sonderstempel ändern' : 'Sonderstempel auswählen'} secondary onPress={() => setDialog('specials')} />}
          </View>}
          {pages.map((item, i) => <Pressable key={i} accessibilityRole="button" onPress={() => { go(i); setEditing(true); }} style={styles.summary}>
            <Text style={styles.label}>Seite {i + 1} · {pageName(item)}</Text>
            {item.source.special ? <Text style={styles.copy}>{unassignedStamps([item], stamps) || 'Kein'} Stempel erkannt</Text>
              : <StampList items={selectedStamps([item], stamps, saved)} days={days} suggested={suggested} />}
            {!item.source.special && unassignedStamps([item], stamps) > 0 && <Text style={styles.copy}>Dazu {unassignedStamps([item], stamps)} Stempel ohne Nummer</Text>}
            {untouchedFinds(item) > 0 && <Text style={styles.copy}>{openFinds(item)}</Text>}
            <Text style={styles.link}>Auswahl ändern</Text>
          </Pressable>)}
          {!canPerformWrites && <Text style={styles.copy}>Zum Speichern brauchst du eine Internetverbindung.</Text>}
        </>}
      </ScrollView>
      {!busy && !progress && !points && batch.length > 0 && <View style={styles.footer}>
        {collecting ? <Action label={`${batch.length} ${batch.length === 1 ? 'Foto' : 'Fotos'} auswerten`} onPress={() => { void analyze(); }} /> :
          <View style={styles.header}>
            <Pressable accessibilityRole="button" onPress={() => { setEditing(false); go(index - 1); }}><Text style={styles.link}>{index === 0 ? 'Fotos' : 'Zurück'}</Text></Pressable>
            <View style={styles.grow}>
              {page ? <Action label={editing || index + 1 === pages.length ? 'Zur Übersicht' : 'Nächste Seite'} disabled={guessed}
                onPress={() => { if (editing || index + 1 === pages.length) finishReview(); else go(index + 1); }} /> :
                <Action label={`${selected.length} Stempel speichern`} disabled={!canPerformWrites || !selected.length} onPress={() => { void save(); }} />}
            </View>
          </View>}
      </View>}
      {dialog === 'specials' && <SpecialStampPicker stamps={specials} selected={chosenSpecials.map(stamp => stamp.ID)} expected={foundSpecials}
        onCancel={() => setDialog(null)} onSave={ids => { setSpecialIds([...placedSpecials, ...ids]); setDialog(null); }} />}
      {dialog === 'day' && <DayDialog title="Datum ändern" day={commonDay(selected, days)}
        body={selected.length === 1 ? 'Gilt für den neuen Stempel.' : `Gilt für alle ${selected.length} neuen Stempel.`}
        onCancel={() => setDialog(null)} onSave={day => { redate(selected.map(stamp => stamp.ID), day); setDialog(null); }} />}
      {dialog === 'days' && <ScanDatesDialog days={days} suggested={suggested} onChange={redate} onClose={() => setDialog(null)}
        groups={dateGroups(pages, stamps, saved, chosenSpecials)} />}
      {cameraOpen && <BookletCamera photos={batch} onPhoto={photo => setBatch(items => addPhoto(items, photo))}
        onRemoveLast={() => removePhoto(batch.length - 1)}
        onClose={next => {
          setCameraOpen(false);
          // iOS cannot show the next view before this one is gone.
          if (next) setTimeout(() => { if (mounted.current) void capture(next === 'camera' ? 'system' : next); }, 500);
        }} />}
      {preview !== null && <Modal visible onRequestClose={() => { if (!busy) setPreview(null); }} animationType="fade">
        <GestureHandlerRootView style={styles.grow}><SafeAreaView style={styles.screen}>
          <BuddyBackdrop />
          <View style={styles.preview}>
            <View style={styles.header}>
              <Text style={styles.title}>Foto {preview + 1} von {batch.length}</Text>
              <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => setPreview(null)}>
                <Text style={styles.link}>Fertig</Text>
              </Pressable>
            </View>
            <ZoomablePhoto key={batch[preview].uri} uri={batch[preview].uri} accessibilityLabel={`Foto ${preview + 1} in Großansicht`} />
            {!!message && <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text>}
            <Text style={styles.label}>{batch[preview].spread ? 'Doppelseite' : 'Einzelseite'}{batch[preview].special ? ' · Sonderstempel' : batch[preview].numbered && ` · Nr. ab ${batch[preview].first}`}</Text>
            <Text style={styles.hint}>Doppeltippen oder mit zwei Fingern vergrößern, dann verschieben.</Text>
            <Action label={busy || '↻ Drehen'} secondary disabled={!!busy} onPress={() => rotate(preview)} />
            <Action label="⌗ Ecken des Passes setzen" secondary disabled={!!busy}
              onPress={() => { setMarking({ index: preview, points: batch[preview].corners ?? [] }); setPreview(null); }} />
          </View>
        </SafeAreaView></GestureHandlerRootView>
      </Modal>}
      {marking && <Modal visible onRequestClose={() => setMarking(null)} animationType="fade">
        <SafeAreaView style={styles.screen}>
          <BuddyBackdrop />
          <ScrollView contentContainerStyle={styles.content} scrollEnabled={!dragging}>
            <View style={styles.header}>
              <Text style={styles.title}>Ecken von Foto {marking.index + 1}</Text>
              <Pressable accessibilityRole="button" onPress={() => setMarking(null)} hitSlop={8}>
                <Text style={styles.link}>Abbrechen</Text>
              </Pressable>
            </View>
            <Text style={styles.copy}>Tippe die vier Ecken des aufgeschlagenen Passes im Uhrzeigersinn an. Beginne oben links an der grünen Überschrift. Danach kannst du jede Ecke verschieben, bis die Felder auf den Stempeln liegen. Das Foto muss dafür nicht gedreht sein.</Text>
            {!!marking.error && <Text accessibilityLiveRegion="polite" style={styles.copy}>{marking.error}</Text>}
            <Text style={styles.label}>{marking.points.length < 4
              ? `Ecke ${marking.points.length + 1} · ${cornerNames[marking.points.length]}${marking.points.length ? '' : ' (grüne Überschrift)'}`
              : 'Ecken verschieben, bis die Felder passen'}</Text>
            {markedAspect ? <CornerCanvas uri={batch[marking.index].uri} aspect={markedAspect} points={marking.points}
              grids={marking.points.length === 4 && validPass(marking.points, markedAspect) ? passGrids(marking.points, markedAspect) : []}
              label="Ecke des Passes markieren" onChange={points => setMarking({ index: marking.index, points })} onDrag={setDragging} />
              : <Text style={styles.copy}>Foto wird geladen …</Text>}
            <Action label="Ecken übernehmen" disabled={marking.points.length < 4 || !markedAspect} onPress={confirmCorners} />
            <Action label="Neu beginnen" secondary disabled={!marking.points.length} onPress={() => setMarking({ index: marking.index, points: [] })} />
            {batch[marking.index].corners && <Action label="Ecken automatisch erkennen" secondary onPress={() => {
              setBatch(updateCapture(batch, marking.index, { corners: undefined }));
              setMarking(null);
            }} />}
          </ScrollView>
        </SafeAreaView>
      </Modal>}
    </SafeAreaView>
  </Modal>;
}

/** Confirms the saved stamps with the celebration of the stamp list and confetti across the page. */
function FinishedPage({ count, booklet, feedback, onCelebrated, onClose }: {
  count: number; booklet?: Pick<StampBooklet, 'name'>; feedback: StampingFeedback | null; onCelebrated: () => void; onClose: () => void;
}) {
  const styles = useStyles();
  const openBadges = useOpenBadges();
  const { hasCompletedOnboarding } = useAuth();
  const { isVisible, play, progress } = useCompletionConfetti();
  const hasNew = count > 0;
  useEffect(() => { if (hasNew) void triggerHaptic('success'); }, [hasNew]);
  const summary = count === 0 ? 'Alle ausgewählten Stempel waren schon in deiner Liste.'
    : count === 1 ? '1 neuer Stempel wurde gespeichert.'
      : `${count} neue Stempel wurden gespeichert.`;
  return <>
    <PageShell eyebrow={booklet?.name ?? 'Stempelheft'} title={count ? 'Stempel gespeichert' : 'Schon gesammelt'}
      subtitle={summary} onBack={onClose} maxWidth={520}>
      {count > 0 && <View style={styles.celebration}><StampSelectionCelebration count={count} newStamps onSeal={play} onFinish={onCelebrated} /></View>}
      <PageButton label={booklet ? 'Zum Heft' : hasCompletedOnboarding ? 'Zur Stempelliste' : 'Weiter'} onPress={onClose} variant="primary" />
      {/* Below the button, so nothing moves under the finger when the badges arrive. */}
      <View accessibilityLiveRegion="polite">
        {feedback && <DialogCard>
          <StampingSuccessCard feedback={feedback} onBadges={openBadges && (badges => { onClose(); openBadges(badges); })} />
        </DialogCard>}
      </View>
    </PageShell>
    <CompletionConfetti progress={progress} visible={isVisible} />
  </>;
}

/** The day all stamps share, null for today or different days. */
function commonDay(stamps: Stampbox[], days: ReadonlyMap<string, Date>) {
  const first = days.get(stamps[0]?.ID);
  return first && stamps.every(stamp => days.get(stamp.ID)?.toDateString() === first.toDateString()) ? first : null;
}

/** New stamps by page, each one once, and the special stamps at the end. */
function dateGroups(pages: ScanPage[], stamps: ReadonlyMap<number, Stampbox>, saved: string[], specials: Stampbox[]) {
  const seen = new Set<string>();
  const groups = pages.map((page, i) => ({
    title: `Seite ${i + 1} · ${pageName(page)}`,
    stamps: selectedStamps([page], stamps, saved).filter(stamp => !seen.has(stamp.ID) && seen.add(stamp.ID)),
  }));
  return [...groups, { title: 'Sonderstempel', stamps: specials }].filter(group => group.stamps.length);
}

/** Dates written beside the stamps of numbered pages. The first photo of a stamp counts. */
function writtenDays(pages: ScanPage[], stamps: ReadonlyMap<number, Stampbox>) {
  const days = new Map<string, Date>();
  for (const page of pages) {
    if (page.source.special || !page.lines?.length) continue;
    fieldDates(page.lines, page.corners).forEach((date, i) => {
      const id = stamps.get(page.first + i)?.ID;
      if (date && id && page.ink[i] && !days.has(id)) days.set(id, date);
    });
  }
  return days;
}

const openFinds = (page: ScanPage) => untouchedFinds(page) === 1 ? 'In 1 Feld ohne Nummer könnte noch ein Stempel sein.'
  : `In ${untouchedFinds(page)} Feldern ohne Nummer könnten noch Stempel sein.`;

function StampList({ items, days, suggested }: { items: Stampbox[]; days: ReadonlyMap<string, Date>; suggested: ReadonlySet<string> }) {
  const styles = useStyles();
  if (!items.length) return <Text style={styles.copy}>Keine neuen Stempel</Text>;
  return <View>
    {items.map(s => <View key={s.ID} testID={`stamp-row-${s.ID}`} style={styles.row}>
      {!isSpecialStamp(s) && <Text style={styles.number}>{s.number}</Text>}
      <View style={styles.grow}>
        <Text style={styles.copy}>{s.name}</Text>
        {days.size > 0 && <Text style={styles.hint}>{days.has(s.ID) ? formatVisitDay(days.get(s.ID)!) : 'Heute'}{suggested.has(s.ID) && ' · erkannt'}</Text>}
      </View>
    </View>)}
  </View>;
}

const useStyles = themedStyles((colors) => ({
  grow: { flex: 1 },
  celebration: { height: 260 },
  footer: { width: '100%', maxWidth: 520, alignSelf: 'center', padding: 14, borderTopWidth: 1, borderColor: colors.line('#d9dfd4') },
  secondary: { backgroundColor: colors.fill('#e2ecdf') },
  turn: { textAlign: 'center', color: colors.ink('#315b43'), paddingVertical: 12, fontWeight: '600' },
  preview: { flex: 1, padding: 14, gap: 10 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: colors.fill('#eee') },
  remove: { fontSize: 26, padding: 6, color: colors.ink('#734236') },
  known: { backgroundColor: colors.fill('#ffffffaa') },
  dot: {
    position: 'absolute', width: 22, height: 22, margin: -11, borderRadius: 11, borderWidth: 2, borderColor: '#ffffff',
    backgroundColor: '#185434', alignItems: 'center', justifyContent: 'center',
  },
  dotLabel: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  summary: { backgroundColor: colors.fill('#ffffff'), padding: 14, borderRadius: 14, gap: 6 },
  screen: { flex: 1, backgroundColor: colors.fill('#faf9f2') },
  content: { padding: 20, gap: 14, maxWidth: 520, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, color: colors.ink('#183d2b'), fontSize: 24, fontWeight: '700' },
  link: { color: colors.ink('#315b43'), fontWeight: '700', paddingVertical: 12 },
  copy: { color: colors.ink('#365444'), fontSize: 16, lineHeight: 23 },
  label: { color: colors.ink('#183d2b'), fontWeight: '600', fontSize: 16 },
  row: { flexDirection: 'row', gap: 10, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line('#d9dfd4') },
  number: { minWidth: 32, color: colors.ink('#183d2b'), fontWeight: '700', fontSize: 16, lineHeight: 23, fontVariant: ['tabular-nums'] },
  hint: { color: colors.app.textMuted, fontSize: 13, lineHeight: 20 },
  failure: { color: colors.buddy.error, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  starts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  start: {
    minHeight: 48, width: '22.5%', borderRadius: 12, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong,
    backgroundColor: colors.fill('#ffffff'), alignItems: 'center', justifyContent: 'center',
  },
  startSpecial: { width: '100%', paddingHorizontal: 12, paddingVertical: 8 },
  startActive: { backgroundColor: colors.fill('#e2ecdf'), borderColor: colors.line('#165735'), borderWidth: 2 },
  startLabel: { color: colors.ink('#183d2b'), fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  review: { flexGrow: 1, paddingVertical: 12, gap: 8 },
  wrap: { flexWrap: 'wrap', rowGap: 0 },
  expand: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  count: { flex: 1, textAlign: 'right' },
  gridSpace: { flexGrow: 1, flexShrink: 0, flexBasis: 0, alignItems: 'center' },
  unmeasured: { width: 180, opacity: 0 },
  // Out of the flow, so its own size never keeps the space from shrinking.
  grid: { position: 'absolute', aspectRatio: columns / rows, flexDirection: 'row', flexWrap: 'wrap' },
  field: { overflow: 'hidden', backgroundColor: '#e8e8de', width: '33.3333%', height: '25%', borderWidth: 1, borderColor: '#5558', alignItems: 'flex-start' },
  active: { backgroundColor: '#2d855d30', borderColor: '#165735', borderWidth: 3 },
  tag: { backgroundColor: '#ffffff', color: '#000000', padding: 3, fontWeight: '600', fontSize: 12 },
  checked: { backgroundColor: '#165735', color: '#ffffff' },
  button: { backgroundColor: colors.fill('#315b43'), padding: 15, borderRadius: 16, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  white: { fontWeight: '700', color: colors.ink('#ffffff'), fontSize: 16 },
}));

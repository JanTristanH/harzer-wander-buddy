import { onlineManager } from '@tanstack/react-query';
import * as storage from './stamp-image-storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { sha256Hex } from './odata-etag-cache';
import { stampPreviewUrl } from './images';

export const previewKey = sha256Hex;
export type SavedPreview = { uri: string; bytes: number; etag: string };
type State = {
  files: Map<string, SavedPreview>;
  ready: boolean;
  progress: { done: number; total: number } | null;
  error: string | null;
  /** Null until read. Deleting the images turns it off, downloading them by hand on again. */
  auto: boolean | null;
};

const offeredKey = 'offline-stamp-images-offered-v1';
const autoOffKey = 'offline-stamp-images-auto-off-v1';
const noFiles: State['files'] = new Map();
const listeners = new Set<() => void>();
let state: State = { files: new Map(), ready: false, progress: null, error: null, auto: null };
let loading: Promise<void> | undefined;
let controller: AbortController | undefined;
let autoRun: Promise<void> | undefined;
let autoPaused = false;
/** Saved or missing on the server. Not requested again before the next app start. */
const autoHandled = new Set<string>();

function update(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const snapshot = () => state;

function load() {
  if (Platform.OS === 'web') return;
  return loading ??= Promise.resolve().then(async () => {
    update({ files: storage.readFiles(), ready: true });
    if (state.auto !== null) return;
    const off = await AsyncStorage.getItem(autoOffKey).catch(() => 'unknown');
    // Deleting or downloading meanwhile already decided it.
    if (state.auto === null && off !== 'unknown') update({ auto: off === null });
  }).catch(() => {
    loading = undefined;
    update({ error: 'Gespeicherte Bilder konnten nicht gelesen werden.' });
  });
}

export function useOfflineStampImages() {
  useEffect(() => { void load(); }, []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useOfflineStampResolver(offline: boolean) {
  useEffect(() => { void load(); }, []);
  // Online lists must not render again for every downloaded image.
  const files = useSyncExternalStore(subscribe, () => offline ? state.files : noFiles, () => noFiles);
  return useCallback((original: string) => {
    const url = offline && files.size ? stampPreviewUrl(original) : null;
    return url ? files.get(previewKey(url))?.uri : undefined;
  }, [files, offline]);
}

export function previewUrls(stamps: readonly { heroImageUrl?: string; image?: string }[]) {
  return [...new Set(stamps.map(stamp => stampPreviewUrl(stamp.heroImageUrl?.trim() || stamp.image || ''))
    .filter((url): url is string => !!url))];
}

export async function shouldOfferImages() {
  await load();
  if (!state.ready || controller || state.files.size || await AsyncStorage.getItem(offeredKey)) return false;
  await AsyncStorage.setItem(offeredKey, '1');
  return !controller && !state.files.size;
}

export function cancelImages() {
  if (autoRun) autoPaused = true;
  controller?.abort();
}

async function stopAutoRun() {
  if (!autoRun) return;
  controller?.abort();
  await autoRun;
}

export async function saveImages(urls: string[], refresh: boolean) {
  await stopAutoRun();
  if (controller || !urls.length) return;
  autoPaused = false;
  update({ auto: true });
  await download(urls, refresh, controller = new AbortController(), false);
}

/**
 * Completes missing images without being asked and never reports a problem: whatever is
 * missing is tried again on the next call. `request` belongs to the caller, who aborts it
 * when the connection or the app state no longer allows a download.
 */
export async function autoSaveImages(urls: string[], request: AbortController) {
  await load();
  if (!state.ready || !state.auto || autoPaused || controller || request.signal.aborted) return;
  const missing = urls.filter(url => !autoHandled.has(url) && !state.files.has(previewKey(url)));
  if (!missing.length) return;
  controller = request;
  autoRun = download(missing, false, request, true).finally(() => { autoRun = undefined; });
  await autoRun;
}

async function download(urls: string[], refresh: boolean, current: AbortController, auto: boolean) {
  const subscription = AppState.addEventListener('change', status => {
    if (status === 'background') current.abort();
  });
  let done = 0;
  update({ progress: { done, total: urls.length }, error: null });
  try {
    await load();
    if (!state.ready) return;
    if (!auto) {
      await AsyncStorage.setItem(offeredKey, '1');
      await AsyncStorage.removeItem(autoOffKey);
    }
    const files = new Map(state.files);
    const wanted = new Set(urls.map(previewKey));
    let missing = false;
    let failed = false;
    let consecutiveFailures = 0;
    for (const url of urls) {
      if (current.signal.aborted) return;
      const key = previewKey(url);
      const previous = files.get(key);
      if (!previous || refresh) {
        try {
          const saved = await storage.download(url, previous, current.signal);
          consecutiveFailures = 0;
          if (saved) files.set(key, saved);
          else { files.delete(key); missing = true; }
          if (auto) autoHandled.add(url);
        } catch (error) {
          if (current.signal.aborted) return;
          // A reachable network does not guarantee a reachable image host.
          consecutiveFailures++;
          if (error instanceof RangeError || !onlineManager.isOnline() || consecutiveFailures >= 3) throw error;
          failed = true;
        }
      }
      done++;
      if (urls.length < 5 || done % 5 === 0) update({ progress: { done, total: urls.length }, files: new Map(files) });
    }
    // An automatic run only knows part of the images and must not remove the others.
    if (!current.signal.aborted && !auto) {
      for (const [key, file] of files) if (!wanted.has(key)) storage.remove(file);
      if (failed) update({ error: 'Einige Bilder konnten nicht geladen werden. Prüfe Verbindung und Speicherplatz.' });
      else if (missing) update({ error: 'Einige Bilder sind auf dem Server nicht verfügbar.' });
    }
  } catch (error) {
    if (!current.signal.aborted && !auto) update({ error: error instanceof RangeError ? error.message :
      'Download unterbrochen. Prüfe Verbindung und Speicherplatz. Fertige Bilder bleiben erhalten.' });
  } finally {
    subscription.remove();
    loading = undefined;
    await load();
    controller = undefined;
    update({ progress: null });
  }
}

export async function deleteImages() {
  if (controller && !autoRun) return;
  update({ auto: false });
  await stopAutoRun();
  autoHandled.clear();
  // Also after a restart: neither download the images again nor offer them.
  await AsyncStorage.multiSet([[autoOffKey, '1'], [offeredKey, '1']]).catch(() => {});
  if (controller) return;
  try {
    storage.clear();
    update({ files: new Map(), error: null, ready: true });
  } catch {
    loading = undefined;
    await load();
    update({ error: 'Bilder konnten nicht vollständig gelöscht werden.' });
  }
}

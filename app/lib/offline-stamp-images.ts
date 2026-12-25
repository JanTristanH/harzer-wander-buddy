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
};

const offeredKey = 'offline-stamp-images-offered-v1';
const listeners = new Set<() => void>();
let state: State = { files: new Map(), ready: false, progress: null, error: null };
let loading: Promise<void> | undefined;
let controller: AbortController | undefined;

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
  return loading ??= Promise.resolve().then(() => {
    update({ files: storage.readFiles(), ready: true });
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
  const { files } = useOfflineStampImages();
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

export function cancelImages() { controller?.abort(); }

export async function saveImages(urls: string[], refresh: boolean) {
  if (controller || !urls.length) return;
  const current = controller = new AbortController();
  const subscription = AppState.addEventListener('change', status => {
    if (status === 'background') current.abort();
  });
  let done = 0;
  update({ progress: { done, total: urls.length }, error: null });
  try {
    await load();
    if (!state.ready) return;
    await AsyncStorage.setItem(offeredKey, '1');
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
    if (!current.signal.aborted) {
      for (const [key, file] of files) if (!wanted.has(key)) storage.remove(file);
      if (failed) update({ error: 'Einige Bilder konnten nicht geladen werden. Prüfe Verbindung und Speicherplatz.' });
      else if (missing) update({ error: 'Einige Bilder sind auf dem Server nicht verfügbar.' });
    }
  } catch (error) {
    if (!current.signal.aborted) update({ error: error instanceof RangeError ? error.message :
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

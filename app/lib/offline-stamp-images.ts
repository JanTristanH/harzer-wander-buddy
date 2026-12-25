import * as storage from './stamp-image-storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { stampPreviewUrl } from './images';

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

export function useOfflineStampUri(original: string, offline: boolean) {
  const { files } = useOfflineStampImages();
  return offline && files.size ? files.get(stampPreviewUrl(original) ?? '')?.uri : undefined;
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
    const wanted = new Set(urls);
    let missing = false;
    for (const url of urls) {
      if (current.signal.aborted) return;
      const previous = files.get(url);
      if (!previous || refresh) {
        const saved = await storage.download(url, previous, current.signal);
        if (saved) files.set(url, saved);
        else { files.delete(url); missing = true; }
      }
      done++;
      if (done % 5 === 0) update({ progress: { done, total: urls.length }, files: new Map(files) });
    }
    if (!current.signal.aborted) {
      for (const [url, file] of files) if (!wanted.has(url)) storage.remove(file);
      if (missing) update({ error: 'Einige Bilder sind auf dem Server nicht verfügbar.' });
    }
  } catch (error) {
    if (!current.signal.aborted) update({ error: error instanceof RangeError ? error.message :
      'Download unterbrochen. Prüfe Verbindung und Speicherplatz. Fertige Bilder bleiben erhalten.' });
  } finally {
    subscription.remove();
    controller = undefined;
    loading = undefined;
    update({ progress: null });
    await load();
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

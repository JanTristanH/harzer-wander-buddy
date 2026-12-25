import { useEffect, useSyncExternalStore } from 'react';

import { listOfflineMaps, removeOfflineMap, saveOfflineMap } from './offline-map-storage';
import type { OfflineMapPack, OfflineMapProgress, OfflineMapTarget } from './offline-maps';

type OfflineMapState = {
  packs: OfflineMapPack[];
  loaded: boolean;
  completedDownload: boolean;
  /** Set while a download runs; it continues when the user leaves the screen. */
  download: { name: string; progress: OfflineMapProgress | null } | null;
  error: string | null;
};

let state: OfflineMapState = { packs: [], loaded: false, completedDownload: false, download: null, error: null };
let controller: AbortController | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function update(next: Partial<OfflineMapState>) {
  state = { ...state, ...next };
  listeners.forEach(listener => listener());
}

export function loadOfflineMaps() {
  loading ??= listOfflineMaps()
    .then(packs => update({ packs, loaded: true }))
    .catch(() => {
      loading = null;
      update({ loaded: true, error: 'Gespeicherte Karten konnten nicht gelesen werden.' });
    });
  return loading;
}

export async function startOfflineMapDownload(target: OfflineMapTarget) {
  if (controller) return;
  const current = controller = new AbortController();
  update({ download: { name: target.name, progress: null }, error: null });
  let lastPercent = -1;
  try {
    await saveOfflineMap(target, current.signal, progress => {
      const percent = Math.floor(progress.completed / progress.total * 100);
      if (percent === lastPercent) return;
      lastPercent = percent;
      update({ download: { name: target.name, progress } });
    });
    update({ packs: await listOfflineMaps(), completedDownload: !current.signal.aborted });
  } catch (cause) {
    if (!current.signal.aborted) {
      update({ error: cause instanceof Error ? cause.message : 'Der Download ist fehlgeschlagen. Bitte erneut versuchen.' });
    }
  } finally {
    controller = null;
    update({ download: null });
  }
}

export function cancelOfflineMapDownload() {
  controller?.abort();
}

export async function deleteOfflineMap(pack: OfflineMapPack) {
  // Hide the pack first so that no open map still reads files that are being removed.
  update({ packs: state.packs.filter(item => item.id !== pack.id), error: null });
  try {
    await removeOfflineMap(pack);
  } catch {
    update({ packs: await listOfflineMaps().catch(() => state.packs), error: 'Die Karte konnte nicht gelöscht werden.' });
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getState = () => state;

export function useOfflineMaps() {
  useEffect(() => { void loadOfflineMaps(); }, []);
  return useSyncExternalStore(subscribe, getState, getState);
}

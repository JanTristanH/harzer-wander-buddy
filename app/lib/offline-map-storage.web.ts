import type { OfflineMapPack, OfflineMapProgress, OfflineMapTarget } from './offline-maps';

export async function listOfflineMaps(): Promise<OfflineMapPack[]> { return []; }
export async function removeOfflineMap(_pack: OfflineMapPack) {}
export async function saveOfflineMap(_target: OfflineMapTarget, _signal: AbortSignal,
  _onProgress: (progress: OfflineMapProgress) => void): Promise<OfflineMapPack> {
  throw new Error('Offline-Karten sind nur in den Apps für Android und iOS verfügbar.');
}

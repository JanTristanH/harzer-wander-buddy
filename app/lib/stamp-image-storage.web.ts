import type { SavedPreview } from './offline-stamp-images';

export function readFiles() { return new Map<string, SavedPreview>(); }
export function clear() {}
export function remove(_saved: SavedPreview) {}
export async function download(_url: string, _previous: SavedPreview | undefined, _signal: AbortSignal): Promise<null> {
  throw new Error('Offline-Bilder sind nur in der App verfügbar.');
}

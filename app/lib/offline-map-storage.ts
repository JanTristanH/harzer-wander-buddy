import { Directory, File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { downloadOfflineMap, offlineMapKey, OfflineMapLimitError, OFFLINE_MAP_MAX_BYTES, OFFLINE_MAP_MIN_ZOOM,
  OFFLINE_MAP_USER_AGENT, packMinZoom, tilesForTarget, type OfflineMapPack, type OfflineMapProgress,
  type OfflineMapTarget } from './offline-maps';

const root = () => new Directory(Paths.document, 'offline-hiking-maps-v1');
let downloading = false;
export const offlineMapDirectory = (pack: OfflineMapPack) => new Directory(root(), pack.id);

const PARTIAL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
type PartialPack = OfflineMapPack & { edition: string };

function packDirectories() {
  return root().exists ? root().list().filter((entry): entry is Directory => entry instanceof Directory) : [];
}

/** An interrupted download that can be continued while the provider still serves the same edition. */
async function readPartial(directory: Directory): Promise<PartialPack | null> {
  const manifest = new File(directory, 'partial.json');
  if (!manifest.exists || new File(directory, 'complete.json').exists) return null;
  try {
    const partial = JSON.parse(await manifest.text()) as PartialPack;
    const age = Date.now() - Date.parse(partial.createdAt);
    return partial.id === directory.name && Array.isArray(partial.bounds) && age < PARTIAL_MAX_AGE_MS ? partial : null;
  } catch { return null; }
}

export async function listOfflineMaps(): Promise<OfflineMapPack[]> {
  const packs: OfflineMapPack[] = [];
  for (const entry of packDirectories()) {
    const manifest = new File(entry, 'complete.json');
    if (!manifest.exists) {
      if (!downloading && !await readPartial(entry)) entry.delete();
      continue;
    }
    try {
      const pack = JSON.parse(await manifest.text()) as OfflineMapPack;
      if (pack.id === entry.name && /^[a-z0-9-]+$/.test(pack.id) &&
          typeof pack.name === 'string' && pack.name.trim() &&
          typeof pack.createdAt === 'string' && Number.isFinite(Date.parse(pack.createdAt)) &&
          Number.isInteger(pack.bytes) && pack.bytes > 0 && pack.bytes <= OFFLINE_MAP_MAX_BYTES &&
          Array.isArray(pack.bounds) && pack.bounds.length === 4 &&
          // The Harz outline may change with the app; its saved tiles stay usable.
          (pack.area === 'harz' ? pack.tileCount > 0
            : tilesForTarget({ ...pack, minZoom: packMinZoom(pack) }).length === pack.tileCount)) {
        packs.push(pack);
      }
    } catch { /* A corrupt pack is never exposed as ready. */ }
  }
  return packs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removeOfflineMap(pack: OfflineMapPack) {
  if (!/^[a-z0-9-]+$/.test(pack.id)) throw new Error('Ungültiges Kartenpaket.');
  const directory = offlineMapDirectory(pack);
  if (directory.exists) directory.delete();
}

async function readResource(url: string, remainingBytes: number, parentSignal: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  parentSignal.addEventListener('abort', abort);
  if (parentSignal.aborted) abort();
  const timeout = setTimeout(abort, 30_000);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'error', headers: { 'User-Agent': OFFLINE_MAP_USER_AGENT } })
      .catch(() => {
        throw new Error('Kartenquelle nicht erreichbar. Prüfe deine Internetverbindung und versuche es erneut.');
      });
    if (!response.ok) throw new Error(`Kartenquelle nicht erreichbar (HTTP ${response.status}). Bitte erneut versuchen.`);
    if (response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
      throw new Error('Die Kartenquelle hat keine Kartendaten geliefert. Bitte erneut versuchen.');
    }
    if (Number(response.headers.get('content-length') ?? 0) > remainingBytes) throw new OfflineMapLimitError('Der Download überschreitet 50 MB.');
    if (!response.body) throw new Error('Kartendaten konnten nicht gelesen werden.');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > remainingBytes) {
          controller.abort();
          throw new OfflineMapLimitError('Der Download überschreitet 50 MB.');
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const data = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
    return data;
  } finally {
    controller.abort(); // Release any unread response body after errors or byte-limit rejection.
    clearTimeout(timeout);
    parentSignal.removeEventListener('abort', abort);
  }
}

export async function saveOfflineMap(target: OfflineMapTarget, signal: AbortSignal,
  onProgress: (progress: OfflineMapProgress) => void): Promise<OfflineMapPack> {
  if (downloading) throw new Error('Es wird bereits eine Karte heruntergeladen.');
  downloading = true;
  try {
    let previous: PartialPack | null = null;
    for (const entry of packDirectories()) {
      const partial = await readPartial(entry);
      if (partial && !previous && offlineMapKey(partial) === offlineMapKey(target)) previous = partial;
      else if (!new File(entry, 'complete.json').exists) entry.delete();
    }
    const pack: OfflineMapPack = {
      id: previous?.id ?? `map-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: target.name.trim() || 'Mein Harzausschnitt', bounds: target.bounds, ...(target.area && { area: target.area }),
      minZoom: OFFLINE_MAP_MIN_ZOOM, bytes: 0, tileCount: 0, createdAt: new Date().toISOString(),
    };
    const directory = offlineMapDirectory(pack);
    const result = await downloadOfflineMap(target, {
      read: readResource,
      prepare: async edition => {
        // Tiles of different editions do not fit together at their edges.
        if (previous && previous.edition !== edition && directory.exists) directory.delete();
        directory.create({ intermediates: true, idempotent: true });
        await new File(directory, 'partial.json').write(JSON.stringify({ ...pack, edition }));
      },
      savedBytes: relativePath => {
        if (!previous) return 0;
        const file = new File(directory, ...relativePath.split('/'));
        return file.exists ? file.size : 0;
      },
      write: async (relativePath, data) => {
        const parts = relativePath.split('/');
        const fileName = parts.pop()!;
        const parent = new Directory(directory, ...parts);
        parent.create({ intermediates: true, idempotent: true });
        await new File(parent, fileName).write(data);
      },
      dropZoom: async z => {
        const level = new Directory(directory, String(z));
        if (level.exists) level.delete();
      },
    }, signal, onProgress).catch(error => {
      // Keep the tiles of a failed download so that the next attempt continues there.
      if (signal.aborted && directory.exists) directory.delete();
      throw error;
    });
    Object.assign(pack, result);
    // Commit marker is written last; partial packs are never listed as offline-ready.
    await new File(directory, 'complete.json').write(JSON.stringify(pack));
    for (const old of await listOfflineMaps()) {
      if (old.id !== pack.id && offlineMapKey(old) === offlineMapKey(pack)) await removeOfflineMap(old);
    }
    return pack;
  } finally { downloading = false; }
}

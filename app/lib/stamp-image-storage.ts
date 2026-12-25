import { Directory, File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { stampPreviewRoot } from './images';
import type { SavedPreview } from './offline-stamp-images';

const directory = () => new Directory(Paths.document, 'offline-stamp-images-v1');
export function clear() {
  const root = directory();
  if (root.exists) root.delete();
}
export function remove(saved: SavedPreview) {
  const file = new File(saved.uri);
  if (file.exists) file.delete();
}

// The filename commits the URL and validator together with the bytes. No separate
// index to get out of sync when the OS terminates the app between two writes.
export function readFiles() {
  const root = directory();
  const files = new Map<string, SavedPreview>();
  if (!root.exists) return files;
  for (const entry of root.list()) {
    if (!(entry instanceof File)) continue;
    if (!entry.name.endsWith('.webp') || !entry.size) { entry.delete(); continue; }
    try {
      const [tail, etag] = JSON.parse(atob(entry.name.slice(0, -5).replace(/_/g, '/')));
      files.set(stampPreviewRoot + tail, { etag, uri: entry.uri, bytes: entry.size });
    } catch { entry.delete(); }
  }
  return files;
}

export function validWebp(data: Uint8Array) {
  const tag = (offset: number) => String.fromCharCode(...data.slice(offset, offset + 4));
  return data.length >= 20 && tag(0) === 'RIFF' && tag(8) === 'WEBP' &&
    new DataView(data.buffer, data.byteOffset).getUint32(4, true) === data.length - 8;
}

export async function download(url: string, previous: SavedPreview | undefined, signal: AbortSignal) {
  if (!url.startsWith(stampPreviewRoot)) throw new Error('Invalid preview');
  if (Paths.availableDiskSpace < 10_000_000) throw new RangeError('Zu wenig Speicher. Bitte mindestens 10 MB freigeben.');
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort);
  const timeout = setTimeout(abort, 20000);
  try {
    const response = await fetch(url, { signal: request.signal, redirect: 'error',
      headers: previous?.etag ? { 'If-None-Match': previous.etag, 'Cache-Control': 'no-cache' } : {} });
    if (response.status === 304 && previous) return previous;
    if (response.status === 404 || response.status === 410) {
      if (previous) remove(previous);
      return null;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > 512000) throw new Error('Preview unavailable');
    const data = new Uint8Array(await response.arrayBuffer());
    if (signal.aborted || data.length > 512000 || !validWebp(data)) throw new Error('Invalid preview');
    const etag = response.headers.get('etag') ?? '';
    const name = btoa(JSON.stringify([url.slice(stampPreviewRoot.length), etag])).replace(/\//g, '_');
    const root = directory();
    root.create({ intermediates: true, idempotent: true });
    const temp = new File(root, 'download.part');
    const target = new File(root, name + '.webp');
    try {
      await temp.write(data);
      if (signal.aborted || temp.size !== data.length) throw new Error('Incomplete file');
      if (previous) remove(previous);
      temp.moveSync(target);
    } finally {
      const partial = new File(root, 'download.part');
      if (partial.exists) partial.delete();
    }
    return { uri: target.uri, bytes: data.length, etag };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
    request.abort();
  }
}

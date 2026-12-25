import { Directory, File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { sha256Hex } from './odata-etag-cache';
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

// The filename commits the URL digest and validator together with the bytes. No separate
// index to get out of sync when the OS terminates the app between two writes.
export function readFiles() {
  const root = directory();
  const files = new Map<string, SavedPreview>();
  if (!root.exists) return files;
  for (const entry of root.list()) {
    if (!(entry instanceof File)) continue;
    if (!entry.name.endsWith('.webp') || !entry.size) { entry.delete(); continue; }
    const match = /^(\w{64})-(\d+)-(.*)\.webp$/.exec(entry.name);
    if (!match) { entry.delete(); continue; }
    const [, key, , encoded] = match;
    let etag: string;
    try { etag = atob(encoded.replace(/_/g, '/')); }
    catch { entry.delete(); continue; }
    // A restart between publishing a replacement and deleting its predecessor
    // can leave two generations. Keep the newest timestamp.
    const old = files.get(key);
    if (old && new File(old.uri).name > entry.name) { entry.delete(); continue; }
    files.set(key, { etag, uri: entry.uri, bytes: entry.size });
    if (old) remove(old);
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
  const free = Paths.availableDiskSpace;
  if (free != null && free < 10_000_000) throw new RangeError('Zu wenig Speicher. Bitte mindestens 10 MB freigeben.');
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort);
  const timeout = setTimeout(abort, 20000);
  try {
    const response = await fetch(url, { signal: request.signal, redirect: 'error',
      headers: previous?.etag ? { 'If-None-Match': previous.etag, 'Cache-Control': 'no-cache' } : { 'Cache-Control': 'no-cache' } });
    if (signal.aborted) throw new Error('Cancelled');
    if (response.status === 304 && previous) return previous;
    if (response.status === 404 || response.status === 410) {
      if (previous) remove(previous);
      return null;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > 512000) throw new Error('Preview unavailable');
    const data = new Uint8Array(await response.arrayBuffer());
    if (signal.aborted || data.length > 512000 || !validWebp(data)) throw new Error('Invalid preview');
    const validator = response.headers.get('etag') ?? '';
    // A long validator can be omitted: refresh will then use an unconditional GET.
    const etag = validator.length <= 120 ? validator : '';
    const name = sha256Hex(url) + '-' + Date.now() + '-' + btoa(etag).replace(/\//g, '_');
    const root = directory();
    root.create({ intermediates: true, idempotent: true });
    const temp = new File(root, 'download.part');
    const target = new File(root, name + '.webp');
    try {
      await temp.write(data);
      if (signal.aborted || temp.size !== data.length) throw new Error('Incomplete file');
      temp.moveSync(target, { overwrite: true });
      if (previous && previous.uri !== target.uri) remove(previous);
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

import type { Stampbox, StampPhoto } from '@/lib/api';

/** Matches MAX_PHOTOS in backend/hwb/srv/stamp-photos.js and includes the title photo. */
export const MAX_STAMP_PHOTOS = 20;

/** Own photos of a stamp in display order. The title photo always comes first. */
export function getOwnStampPhotos(
  stamp?: Pick<Stampbox, 'heroImageUrl' | 'image' | 'imageCaption' | 'photos'> | null
): StampPhoto[] {
  if (!stamp) return [];
  const title = {
    url: stamp.heroImageUrl?.trim() || stamp.image?.trim() || '',
    caption: stamp.imageCaption?.trim() || undefined,
  };
  const seen = new Set<string>();
  return [title, ...(stamp.photos ?? [])].filter(({ url }) => {
    if (!url || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

export type StampPhotoDraft = { key: string; url: string; caption: string };

let nextDraftKey = 0;
export function createStampPhotoDraft(photo?: StampPhoto): StampPhotoDraft {
  return { key: `photo-${nextDraftKey++}`, url: photo?.url ?? '', caption: photo?.caption ?? '' };
}

export function moveStampPhotoDraft(drafts: StampPhotoDraft[], from: number, to: number) {
  if (to < 0 || to >= drafts.length) return drafts;
  const next = [...drafts];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Trims the drafts and skips untouched rows. The server repeats and completes the validation. */
export function parseStampPhotoDrafts(drafts: StampPhotoDraft[]): StampPhoto[] {
  const photos = drafts
    .map(({ url, caption }) => ({ url: url.trim(), caption: caption.trim() || undefined }))
    .filter(({ url, caption }) => url || caption);
  if (photos.some(({ url }) => !url)) throw new Error('Bitte für jedes Foto eine Bild-URL angeben.');
  if (new Set(photos.map(({ url }) => url)).size !== photos.length) {
    throw new Error('Jedes Foto darf nur einmal vorkommen.');
  }
  return photos;
}

export function areStampPhotosEqual(left: StampPhoto[], right: StampPhoto[]) {
  return left.length === right.length && left.every((photo, index) =>
    photo.url === right[index].url && (photo.caption || '') === (right[index].caption || ''));
}

const cds = require('@sap/cds');

const MAX_PHOTOS = 20; // including the title photo
const MAX_LENGTH = 2048;
// Uploaded attachments are readable only by their owner (see profile-pictures.js).
const ATTACHMENT_PATH = /\/odata\/v[24]\/api\/attachments[/(]/i;

const text = value => typeof value === 'string' ? value.trim() : '';

function urlProblem(url) {
  if (url.length > MAX_LENGTH) return `Bild-URLs dürfen höchstens ${MAX_LENGTH} Zeichen lang sein.`;
  let parsed;
  try { parsed = new URL(url); } catch { /* handled below */ }
  if (parsed?.protocol !== 'https:' || parsed.username || parsed.password || /\s/.test(url)) {
    return 'Bitte eine vollständige Bild-URL mit https:// angeben.';
  }
  if (ATTACHMENT_PATH.test(url)) return 'Hochgeladene private Bilder sind für andere nicht sichtbar. Bitte eine öffentliche Bild-URL angeben.';
  return null;
}

/**
 * Validates a Stampboxes write that contains `photos`, and numbers the photos in the sent
 * order. Writes without `photos` (older clients) are left alone and keep the stored photos.
 */
async function prepareStampPhotos(req) {
  const { photos } = req.data;
  if (photos === undefined) return;
  // Runs in parallel with CAP's own role check, so do not look up or validate for others.
  if (!req.user.is('admin')) return req.reject(403, 'Administrator access required');

  if (!Array.isArray(photos)) return req.reject(400, 'Ungültige Fotoliste.');

  const { SELECT } = cds.ql;
  const { Stampboxes, StampPhotos } = cds.entities('hwb.db');
  const stampId = req.data.ID ?? req.params?.at(-1)?.ID ?? req.params?.at(-1);
  // Lock the stamp so that parallel saves replace the complete list one after the other.
  const stored = req.event === 'UPDATE'
    ? await SELECT.one.from(Stampboxes).columns('ID', 'heroImageUrl', 'image').where({ ID: stampId }).forUpdate()
    : null;
  const storedPhotos = stored
    ? await SELECT.from(StampPhotos).columns('ID', 'url').where({ stamp_ID: stampId })
    : [];
  const known = new Set([stored?.heroImageUrl, stored?.image, ...storedPhotos.map(photo => photo.url)].map(text));

  const title = req.data.heroImageUrl === undefined
    ? text(stored?.heroImageUrl) || text(stored?.image)
    : text(req.data.heroImageUrl);
  const rows = photos.map(photo => ({ url: text(photo?.url), caption: text(photo?.caption) }));

  if (rows.length && !title) return req.reject(400, 'Bitte ein Titelbild festlegen.');
  if (rows.length + (title ? 1 : 0) > MAX_PHOTOS) {
    return req.reject(400, `Höchstens ${MAX_PHOTOS} Fotos je Stempelstelle sind möglich.`);
  }
  const seen = new Set();
  const captions = [text(req.data.imageCaption), ...rows.map(row => row.caption)];
  if (captions.some(caption => caption.length > MAX_LENGTH)) {
    return req.reject(400, `Bildtexte dürfen höchstens ${MAX_LENGTH} Zeichen lang sein.`);
  }
  for (const url of [...(title ? [title] : []), ...rows.map(row => row.url)]) {
    // Values that are already stored stay valid, so that old entries remain editable.
    const problem = url && known.has(url) ? null : urlProblem(url);
    if (problem) return req.reject(400, problem);
    if (seen.has(url)) return req.reject(400, 'Jedes Foto darf nur einmal vorkommen.');
    seen.add(url);
  }

  if (req.data.heroImageUrl !== undefined) {
    req.data.heroImageUrl = title || null;
    // Clients fall back to the legacy field; without a title it must not reappear.
    if (!title) req.data.image = null;
  }
  const idByUrl = new Map(storedPhotos.map(photo => [photo.url, photo.ID]));
  req.data.photos = rows.map((row, index) => ({
    ID: idByUrl.get(row.url) ?? cds.utils.uuid(),
    position: index + 1,
    url: row.url,
    caption: row.caption || null,
  }));
}

module.exports = {
  MAX_PHOTOS,
  register(service) {
    service.before(['CREATE', 'UPDATE'], 'Stampboxes', prepareStampPhotos);
  },
};

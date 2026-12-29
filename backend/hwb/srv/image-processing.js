const sharp = require('sharp');

const SETTINGS = Object.freeze({ maxDimension: 1024, quality: 70 });
const PROFILE = `webp-v1-${SETTINGS.maxDimension}-${SETTINGS.quality}`;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/tiff', 'image/avif'];
const ALLOWED_WIDTHS = Object.freeze([128, 256, 512, 1024]);
const AVIF_MAX_WIDTH = 256;
const VARIANT_QUALITY = Object.freeze({ avif: 50, webp: 68 });
const MAX_INPUT_BYTES = 20 * 1024 * 1024;

function normalizeRequestedWidth(raw) {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  for (const bucket of ALLOWED_WIDTHS) {
    if (bucket >= parsed) return bucket;
  }
  return ALLOWED_WIDTHS[ALLOWED_WIDTHS.length - 1];
}

function acceptsMime(acceptHeader, mime) {
  if (typeof acceptHeader !== 'string' || !acceptHeader) return false;
  return acceptHeader.split(',').some(part => {
    const [type, ...params] = part.trim().toLowerCase().split(';');
    if (type.trim() !== mime) return false;
    const qParam = params.find(p => p.trim().startsWith('q='));
    if (!qParam) return true;
    const q = Number(qParam.trim().slice(2));
    return Number.isFinite(q) && q > 0;
  });
}

// AVIF only pays off for thumbnails: at full size one CPU needs seconds to encode it, far longer
// than sending the few kilobytes it saves. Stored images already are WebP and go out unchanged.
function negotiateImageFormat(acceptHeader, width) {
  const avif = acceptsMime(acceptHeader, 'image/avif');
  if (avif && width && width <= AVIF_MAX_WIDTH) return 'avif';
  if (acceptsMime(acceptHeader, 'image/webp')) return 'webp';
  return avif ? 'avif' : null;
}

async function toBuffer(value, limit = MAX_INPUT_BYTES) {
  if (typeof value === 'string') value = Buffer.from(value, 'base64');
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    if (value.length > limit) throw Object.assign(new Error('Image exceeds 20 MiB'), { statusCode: 413 });
    return Buffer.from(value);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of value) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw Object.assign(new Error('Image exceeds 20 MiB'), { statusCode: 413 });
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

async function createImageVariant(buffer, mimeType, { width, format } = {}) {
  const input = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const normalizedMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (!normalizedMime || normalizedMime === 'image/svg+xml' || !IMAGE_TYPES.includes(normalizedMime)) {
    return { content: input, mimeType: mimeType || normalizedMime, changed: false };
  }

  const targetWidth = normalizeRequestedWidth(width);
  const targetFormat = format === 'avif' || format === 'webp' ? format : null;
  if (!targetWidth && !targetFormat) {
    return { content: input, mimeType: normalizedMime, changed: false };
  }

  // Stored images can be damaged, e.g. cut off. Resize what is readable instead of sending the
  // full-size original for a thumbnail; uploads are still validated strictly (optimizeImage).
  const image = sharp(input, { limitInputPixels: 40_000_000, animated: true, failOn: 'none' });
  const metadata = await image.metadata();
  if (metadata.pages > 1) {
    return { content: input, mimeType: normalizedMime, changed: false };
  }

  const resized = Boolean(targetWidth && metadata.width && metadata.width > targetWidth);
  if (!resized && targetFormat === 'webp' && normalizedMime === 'image/webp') {
    return { content: input, mimeType: normalizedMime, changed: false };
  }
  if (!resized && !targetFormat) {
    return { content: input, mimeType: normalizedMime, changed: false };
  }

  let pipeline = image.rotate();
  if (resized) {
    pipeline = pipeline.resize({ width: targetWidth, fit: 'inside', withoutEnlargement: true });
  }

  let outMime = normalizedMime;
  if (targetFormat === 'avif') {
    pipeline = pipeline.avif({ quality: VARIANT_QUALITY.avif });
    outMime = 'image/avif';
  } else if (targetFormat === 'webp' || (!targetFormat && normalizedMime === 'image/webp')) {
    pipeline = pipeline.webp({ quality: VARIANT_QUALITY.webp });
    outMime = 'image/webp';
  }

  const output = await pipeline.toBuffer();
  if (output.length >= input.length && !resized) {
    return { content: input, mimeType: normalizedMime, changed: false };
  }
  return { content: output, mimeType: outMime, changed: true };
}

async function optimizeImage(content, filename) {
  const input = await toBuffer(content);
  const image = sharp(input, { limitInputPixels: 40_000_000, animated: true });
  const metadata = await image.metadata();
  // Preserve animations and multipage documents instead of silently flattening them.
  if (metadata.pages > 1) return { content: input, changed: false, before: input.length };
  const output = await image.rotate().resize({
    width: SETTINGS.maxDimension, height: SETTINGS.maxDimension,
    fit: 'inside', withoutEnlargement: true,
  }).webp({ quality: SETTINGS.quality }).toBuffer();
  if (output.length >= input.length) return { content: input, changed: false, before: input.length };
  return {
    content: output, mimeType: 'image/webp',
    filename: `${(filename || 'image').replace(/\.[^/.]+$/, '')}.webp`,
    changed: true, before: input.length,
  };
}

module.exports = {
  SETTINGS,
  PROFILE,
  IMAGE_TYPES,
  ALLOWED_WIDTHS,
  normalizeRequestedWidth,
  negotiateImageFormat,
  createImageVariant,
  optimizeImage,
  toBuffer,
};

const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const cds = require('@sap/cds');
const {
  normalizeRequestedWidth,
  negotiateImageFormat,
  createImageVariant,
} = require('./image-processing');
const { describeFailure } = require('./background-tasks');
const serviceCaches = new Set();

const IMAGE_CACHE_CONTROL = 'private, no-cache';

function computeEtag(buffer) {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  return `W/"${hash}"`;
}

function normalizeTag(tag) {
  return tag.trim().replace(/^W\//i, '');
}

function matchesIfNoneMatch(header, etag) {
  if (typeof header !== 'string' || !header.trim() || !etag) return false;
  const target = normalizeTag(etag);
  return header.split(',').some(part => {
    const trimmed = part.trim();
    return trimmed === '*' || normalizeTag(trimmed) === target;
  });
}

function applyImageResponseHeaders(res, etag) {
  if (!res || res.headersSent) return;
  res.setHeader('ETag', etag);
  res.vary('Accept');
  res.vary('Authorization');
  res.setHeader('Cache-Control', IMAGE_CACHE_CONTROL);
}

async function readSmallImage(source, limit) {
  if (Buffer.isBuffer(source)) return source.length <= limit ? source : null;
  if (!(source instanceof Readable)) return null;

  const chunks = [];
  let size = 0;
  const iterator = source[Symbol.asyncIterator]();
  for (let item = await iterator.next(); !item.done; item = await iterator.next()) {
    const chunk = item.value;
    chunks.push(chunk);
    size += chunk.length;
    if (size > limit) {
      // Hand the consumed prefix and the rest of the stream back to CAP.
      return Readable.from((async function* () {
        try {
          yield* chunks;
          yield* iterator;
        } finally {
          await iterator.return();
        }
      })());
    }
  }
  return Buffer.concat(chunks, size);
}

function invalidateImageCachesAfterCommit(req) {
  req.on('succeeded', () => {
    for (const cache of serviceCaches) cache.clear();
    variantCache.clear();
  });
}

// Per-process LRU cache. Authorization still runs through CAP on every request.
class ImageCache {
  constructor({ ttl = 300_000, maxBytes = 32 * 1024 * 1024, maxEntryBytes = 2 * 1024 * 1024, now = Date.now } = {}) {
    Object.assign(this, { ttl, maxBytes, maxEntryBytes, now });
    this.entries = new Map();
    this.bytes = 0;
    this.generation = 0;
  }
  clear() {
    this.entries.clear();
    this.bytes = 0;
    this.generation++;
  }
  delete(key) {
    const entry = this.entries.get(key);
    if (entry) this.bytes -= entry.size;
    this.entries.delete(key);
  }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.expires <= this.now()) { this.delete(key); return; }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key, value, size) {
    if (size > this.maxEntryBytes || size > this.maxBytes) return;
    this.delete(key);
    for (const [id, entry] of this.entries) if (entry.expires <= this.now()) this.delete(id);
    while (this.bytes + size > this.maxBytes) this.delete(this.entries.keys().next().value);
    this.entries.set(key, { value, size, expires: this.now() + this.ttl });
    this.bytes += size;
  }
}

// Encoded variants only depend on the source bytes, so all authorized viewers can share them.
// Callers must pass bytes that CAP has already read and authorized for the current request.
const variantCache = new ImageCache();

async function getImageVariant(source, mimeType, options) {
  const hash = crypto.createHash('sha256').update(source).digest('hex');
  const key = JSON.stringify([hash, mimeType, options.width, options.format]);
  const cached = variantCache.get(key);
  if (cached) return cached;
  const generation = variantCache.generation;
  const variant = await createImageVariant(source, mimeType, options);
  if (variant.changed && variantCache.generation === generation) {
    variantCache.set(key, variant, variant.content.length);
  }
  return variant;
}

function registerImageCache(service) {
  const cache = new ImageCache();
  serviceCaches.add(cache);
  service.before(['CREATE', 'UPDATE', 'DELETE'], 'Attachments', req => {
    req.on('succeeded', () => cache.clear());
  });
  service.on('READ', 'Attachments', async (req, next) => {
    // Only cache media requests, never arbitrary OData projections or filters.
    if (!req.query?.SELECT?.columns?.some(c => c.as === '$mediaContentType')) return next();
    const httpReq = req.http?.req;
    const httpRes = req.http?.res;
    const requestedWidth = normalizeRequestedWidth(httpReq?.query?.w);
    const negotiatedFormat = negotiateImageFormat(httpReq?.headers?.accept, requestedWidth);
    const key = JSON.stringify([req.tenant, req.user.id, req.query.SELECT, requestedWidth, negotiatedFormat]);
    const restore = saved => {
      const row = { ...saved.row, [saved.field]: Readable.from([saved.buffer]) };
      return saved.array ? [row] : row;
    };
    const sendNotModified = etag => {
      if (!httpRes || httpRes.headersSent) return false;
      applyImageResponseHeaders(httpRes, etag);
      if (matchesIfNoneMatch(httpReq?.headers?.['if-none-match'], etag)) {
        httpRes.status(304).end();
        return true;
      }
      return false;
    };
    const saved = cache.get(key);
    if (saved) {
      // Deletion/moderation can commit on another Cloud Run instance. Recheck
      // existence using the authorized query before returning cached bytes.
      const visible = await cds.tx(req).run({ SELECT: {
        ...req.query.SELECT, columns: [{ ref: ['ID'] }],
      } });
      if (Array.isArray(visible) ? visible.length : visible) {
        if (sendNotModified(saved.etag)) return;
        return restore(saved);
      }
      cache.delete(key);
      return next();
    }
    const generation = cache.generation;
    const result = await next();
    const row = Array.isArray(result) ? result[0] : result;
    if (!row?.$mediaContentType?.startsWith('image/')) return result;
    const field = ['content', 'value'].find(name => row[name] != null);
    if (!field) return result;
    const sourceBuffer = await readSmallImage(row[field], cache.maxEntryBytes);
    if (!Buffer.isBuffer(sourceBuffer)) {
      if (sourceBuffer) row[field] = sourceBuffer;
      return result;
    }
    if (!sourceBuffer.length) {
      // An empty file is no image. Answer like an attachment without content (204).
      row[field] = null;
      return result;
    }
    let servedBuffer = sourceBuffer;
    let servedMimeType = row.$mediaContentType;
    const shouldTransform = Boolean(
      requestedWidth ||
      negotiatedFormat === 'avif' ||
      (negotiatedFormat === 'webp' && !servedMimeType.toLowerCase().startsWith('image/webp'))
    );
    if (shouldTransform) {
      try {
        const variant = await getImageVariant(sourceBuffer, servedMimeType, {
          width: requestedWidth,
          format: negotiatedFormat,
        });
        servedBuffer = variant.content;
        servedMimeType = variant.mimeType;
      } catch (error) {
        // Fall back to original bytes if variant generation fails for malformed data.
        console.warn('Image variant failed, serving the original:', describeFailure(error));
      }
    }

    const etag = computeEtag(servedBuffer);
    row.$mediaContentType = servedMimeType;
    const metadata = { ...row };
    delete metadata[field];
    const isArray = Array.isArray(result);
    req.on('succeeded', () => {
      if (cache.generation === generation) {
        cache.set(key, { row: metadata, buffer: servedBuffer, field, array: isArray, etag }, servedBuffer.length);
      }
    });

    if (sendNotModified(etag)) return;
    row[field] = Readable.from([servedBuffer]);
    return result;
  });
  return cache;
}

module.exports = {
  ImageCache,
  getImageVariant,
  registerImageCache,
  invalidateImageCachesAfterCommit,
  computeEtag,
  matchesIfNoneMatch,
};

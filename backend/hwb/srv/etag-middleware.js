const crypto = require("crypto");

const DEFAULT_MAX_BUFFER_BYTES = 16 * 1024 * 1024;

function computeWeakEtag(body) {
  const hash = crypto.createHash("sha256").update(body).digest("hex").slice(0, 16);
  return `W/"${hash}"`;
}

function isCacheableContentType(contentType) {
  if (!contentType) {
    return false;
  }

  const raw = Array.isArray(contentType) ? contentType[0] : String(contentType);
  const mime = raw.split(";")[0].trim().toLowerCase();
  return (
    mime === "application/json" ||
    mime.endsWith("+json") ||
    mime === "text/plain" ||
    mime === "application/xml" ||
    mime === "text/xml" ||
    mime.endsWith("+xml")
  );
}

function hasNoStore(cacheControl) {
  if (!cacheControl) {
    return false;
  }

  const raw = Array.isArray(cacheControl) ? cacheControl.join(",") : String(cacheControl);
  return /\bno-store\b/i.test(raw);
}

function stripWeakPrefix(tag) {
  return tag.startsWith("W/") ? tag.slice(2) : tag;
}

function matchesIfNoneMatch(ifNoneMatchHeader, etag) {
  if (!ifNoneMatchHeader || !etag) {
    return false;
  }

  const raw = Array.isArray(ifNoneMatchHeader)
    ? ifNoneMatchHeader.join(",")
    : String(ifNoneMatchHeader);
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }

  if (trimmed === "*") {
    return true;
  }

  const targetOpaque = stripWeakPrefix(String(etag).trim());
  const candidates = trimmed.match(/(?:W\/)?"(?:[^"\\]|\\.)*"/g);
  if (!candidates) {
    return false;
  }

  return candidates.some((candidate) => stripWeakPrefix(candidate) === targetOpaque);
}

function createEtagMiddleware(options = {}) {
  const defaultCacheControl = options.cacheControl || "private, no-cache";
  const maxBufferBytes =
    typeof options.maxBufferBytes === "number" && options.maxBufferBytes > 0
      ? options.maxBufferBytes
      : DEFAULT_MAX_BUFFER_BYTES;

  return function etagMiddleware(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return next();
    }

    const origWriteHead = res.writeHead;
    const origWrite = res.write;
    const origEnd = res.end;

    let passthrough = false;
    let chunks = [];
    let bufferedBytes = 0;
    let deferredStatusMessage;

    function restoreMethods() {
      res.writeHead = origWriteHead;
      res.write = origWrite;
      res.end = origEnd;
    }

    function shouldBypass() {
      if (res.headersSent) {
        return true;
      }
      if (res.statusCode !== 200) {
        return true;
      }
      if (res.getHeader("etag")) {
        return true;
      }
      if (hasNoStore(res.getHeader("cache-control"))) {
        return true;
      }
      if (!isCacheableContentType(res.getHeader("content-type"))) {
        return true;
      }
      return false;
    }

    function flushBufferedHeaders() {
      if (deferredStatusMessage !== undefined) {
        origWriteHead.call(res, res.statusCode, deferredStatusMessage);
        deferredStatusMessage = undefined;
      }
    }

    function switchToPassthrough() {
      passthrough = true;
      restoreMethods();
      flushBufferedHeaders();
      for (const buffered of chunks) {
        origWrite.call(res, buffered);
      }
      chunks = [];
      bufferedBytes = 0;
    }

    res.writeHead = function writeHead(statusCode, statusMessage, headers) {
      res.statusCode = statusCode;

      let resolvedHeaders = headers;
      if (typeof statusMessage === "string") {
        deferredStatusMessage = statusMessage;
      } else if (statusMessage && typeof statusMessage === "object") {
        resolvedHeaders = statusMessage;
      }

      if (resolvedHeaders) {
        if (Array.isArray(resolvedHeaders)) {
          for (let i = 0; i + 1 < resolvedHeaders.length; i += 2) {
            res.setHeader(resolvedHeaders[i], resolvedHeaders[i + 1]);
          }
        } else {
          for (const [key, value] of Object.entries(resolvedHeaders)) {
            if (value !== undefined) {
              res.setHeader(key, value);
            }
          }
        }
      }

      if (shouldBypass()) {
        switchToPassthrough();
        return res.headersSent ? res : origWriteHead.call(res, statusCode);
      }

      return res;
    };

    res.write = function write(chunk, encoding, callback) {
      if (passthrough) {
        return origWrite.call(res, chunk, encoding, callback);
      }

      if (shouldBypass()) {
        switchToPassthrough();
        return origWrite.call(res, chunk, encoding, callback);
      }

      let enc = encoding;
      let cb = callback;
      if (typeof enc === "function") {
        cb = enc;
        enc = undefined;
      }

      if (chunk !== undefined && chunk !== null) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc || "utf8");
        if (bufferedBytes + buf.length > maxBufferBytes) {
          switchToPassthrough();
          return origWrite.call(res, buf, undefined, cb);
        }
        chunks.push(buf);
        bufferedBytes += buf.length;
      }

      if (typeof cb === "function") {
        cb();
      }
      return true;
    };

    res.end = function end(chunk, encoding, callback) {
      let data = chunk;
      let enc = encoding;
      let cb = callback;
      if (typeof data === "function") {
        cb = data;
        data = undefined;
        enc = undefined;
      } else if (typeof enc === "function") {
        cb = enc;
        enc = undefined;
      }

      if (passthrough) {
        restoreMethods();
        return origEnd.call(res, data, enc, cb);
      }

      restoreMethods();

      if (shouldBypass()) {
        flushBufferedHeaders();
        for (const buffered of chunks) {
          origWrite.call(res, buffered);
        }
        chunks = [];
        bufferedBytes = 0;
        return origEnd.call(res, data, enc, cb);
      }

      if (data !== undefined && data !== null) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, enc || "utf8");
        if (bufferedBytes + buf.length > maxBufferBytes) {
          flushBufferedHeaders();
          for (const buffered of chunks) {
            origWrite.call(res, buffered);
          }
          chunks = [];
          bufferedBytes = 0;
          return origEnd.call(res, buf, undefined, cb);
        }
        chunks.push(buf);
        bufferedBytes += buf.length;
      }

      const body = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, bufferedBytes);
      chunks = [];
      bufferedBytes = 0;

      const etag = computeWeakEtag(body);
      res.setHeader("ETag", etag);
      res.vary("Accept-Encoding");
      if (defaultCacheControl.startsWith("private")) res.vary("Authorization");
      if (!res.getHeader("cache-control") && defaultCacheControl) {
        res.setHeader("Cache-Control", defaultCacheControl);
      }

      if (matchesIfNoneMatch(req.headers["if-none-match"], etag)) {
        res.statusCode = 304;
        res.removeHeader("Content-Length");
        res.removeHeader("Content-Type");
        res.removeHeader("Transfer-Encoding");
        return origEnd.call(res, undefined, undefined, cb);
      }

      if (!res.getHeader("transfer-encoding")) {
        res.setHeader("Content-Length", body.length);
      }
      flushBufferedHeaders();
      if (req.method === "HEAD") {
        return origEnd.call(res, undefined, undefined, cb);
      }

      return origEnd.call(res, body, undefined, cb);
    };

    return next();
  };
}

module.exports = {
  createEtagMiddleware,
  computeWeakEtag,
  isCacheableContentType,
  hasNoStore,
  matchesIfNoneMatch,
};

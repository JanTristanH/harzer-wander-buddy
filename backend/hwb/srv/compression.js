const path = require("node:path");
const zlib = require("node:zlib");

const DEFAULT_THRESHOLD = 1024;
const SUPPORTED_ENCODINGS = ["br", "gzip", "deflate"];

const INCOMPRESSIBLE_TYPES = new Set([
  "image/webp",
  "image/jpeg",
  "image/png",
  "image/avif",
  "image/gif",
  "font/woff2",
  "application/gzip",
  "application/zip",
  "application/octet-stream",
]);

const COMPRESSIBLE_EXACT_TYPES = new Set([
  "application/json",
  "application/javascript",
  "application/x-javascript",
  "application/ecmascript",
  "application/xml",
  "image/svg+xml",
  "application/wasm",
  "application/x-www-form-urlencoded",
]);

const NO_TRANSFORM_RE = /(?:^|,)\s*no-transform(?:\s*$|\s*,)/i;

function normalizeMediaType(contentType) {
  if (typeof contentType !== "string") {
    return "";
  }
  const semi = contentType.indexOf(";");
  return (semi === -1 ? contentType : contentType.slice(0, semi)).trim().toLowerCase();
}

function isCompressibleContentType(contentType) {
  const type = normalizeMediaType(contentType);
  if (!type) {
    return false;
  }
  if (
    INCOMPRESSIBLE_TYPES.has(type) ||
    type.startsWith("video/") ||
    type.startsWith("audio/")
  ) {
    return false;
  }
  if (type.startsWith("text/")) {
    return true;
  }
  if (COMPRESSIBLE_EXACT_TYPES.has(type)) {
    return true;
  }
  if (type.startsWith("application/") && (type.endsWith("+json") || type.endsWith("+xml"))) {
    return true;
  }
  return false;
}

function parseAcceptEncoding(headerValue) {
  if (typeof headerValue !== "string" || !headerValue.trim()) {
    return null;
  }

  const weights = new Map();
  let wildcardQ = null;

  for (const rawPart of headerValue.split(",")) {
    const part = rawPart.trim();
    if (!part) {
      continue;
    }

    const segments = part.split(";").map((s) => s.trim());
    const coding = segments[0].toLowerCase();
    if (!coding) {
      continue;
    }

    let q = 1;
    let valid = true;
    for (let i = 1; i < segments.length; i += 1) {
      const seg = segments[i];
      if (!seg) {
        continue;
      }
      const eq = seg.indexOf("=");
      if (eq === -1) {
        continue;
      }
      const key = seg.slice(0, eq).trim().toLowerCase();
      if (key === "q") {
        const parsed = Number(seg.slice(eq + 1).trim());
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
          valid = false;
          break;
        }
        q = parsed;
      }
    }

    if (!valid) {
      continue;
    }

    if (coding === "*") {
      wildcardQ = wildcardQ === null ? q : Math.max(wildcardQ, q);
    } else if (!weights.has(coding)) {
      weights.set(coding, q);
    } else {
      // Keep explicit 0 exclusion if present; otherwise highest q.
      const prev = weights.get(coding);
      weights.set(coding, prev === 0 || q === 0 ? 0 : Math.max(prev, q));
    }
  }

  let bestEncoding = null;
  let bestQ = 0;

  for (const encoding of SUPPORTED_ENCODINGS) {
    let q;
    if (weights.has(encoding)) {
      q = weights.get(encoding);
    } else if (wildcardQ !== null) {
      q = wildcardQ;
    } else {
      q = 0;
    }

    if (q > bestQ) {
      bestQ = q;
      bestEncoding = encoding;
    }
  }

  return bestEncoding;
}

function appendVaryAcceptEncoding(res) {
  const existing = res.getHeader("Vary");
  if (!existing) {
    res.setHeader("Vary", "Accept-Encoding");
    return;
  }

  const values = Array.isArray(existing)
    ? existing.join(",").split(",")
    : String(existing).split(",");
  const normalized = values.map((v) => v.trim()).filter(Boolean);

  if (normalized.some((v) => v === "*" || v.toLowerCase() === "accept-encoding")) {
    return;
  }

  normalized.push("Accept-Encoding");
  res.setHeader("Vary", normalized.join(", "));
}

function weakenEtag(res) {
  const etag = res.getHeader("ETag");
  if (typeof etag === "string" && etag.length > 0 && !etag.startsWith("W/")) {
    res.setHeader("ETag", `W/${etag}`);
  }
}

function hasNoTransform(res) {
  const cacheControl = res.getHeader("Cache-Control");
  if (!cacheControl) {
    return false;
  }
  const value = Array.isArray(cacheControl) ? cacheControl.join(", ") : String(cacheControl);
  return NO_TRANSFORM_RE.test(value);
}

function hasContentEncoding(res) {
  const ce = res.getHeader("Content-Encoding");
  if (!ce) {
    return false;
  }
  const value = String(ce).trim().toLowerCase();
  return value.length > 0 && value !== "identity";
}

function createCompressor(encoding, contentLength) {
  if (encoding === "br") {
    const params = {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    };
    if (Number.isInteger(contentLength) && contentLength >= 0) {
      params[zlib.constants.BROTLI_PARAM_SIZE_HINT] = contentLength;
    }
    return zlib.createBrotliCompress({ params });
  }
  if (encoding === "gzip") {
    return zlib.createGzip({ level: 6 });
  }
  if (encoding === "deflate") {
    return zlib.createDeflate({ level: 6 });
  }
  return null;
}

function parseContentLength(res) {
  const header = res.getHeader("Content-Length");
  if (header === undefined || header === null) {
    return null;
  }
  const n = Number(header);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function applyWriteHeadHeaders(res, headers) {
  if (!headers) {
    return;
  }
  if (Array.isArray(headers)) {
    for (let i = 0; i + 1 < headers.length; i += 2) {
      res.setHeader(headers[i], headers[i + 1]);
    }
    return;
  }
  if (typeof headers === "object") {
    for (const [key, value] of Object.entries(headers)) {
      if (value !== undefined) {
        res.setHeader(key, value);
      }
    }
  }
}

function createCompressionMiddleware(options = {}) {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;

  return function compressionMiddleware(req, res, next) {
    if (req.method === "HEAD") {
      next();
      return;
    }

    const origWrite = res.write;
    const origEnd = res.end;
    const origWriteHead = res.writeHead;
    const origFlushHeaders = res.flushHeaders;

    let started = false;
    let stream = null;
    let streamPaused = false;
    let ended = false;

    function cleanupStream() {
      if (stream) {
        const s = stream;
        stream = null;
        if (!s.destroyed) {
          s.destroy();
        }
      }
    }

    res.on("close", () => {
      if (!res.writableEnded) {
        cleanupStream();
      }
    });

    function decide(knownLength) {
      if (started) {
        return;
      }
      started = true;

      if (res.headersSent) {
        return;
      }

      const status = res.statusCode;
      if (status < 200 || status === 204 || status === 206 || status === 304) {
        return;
      }
      if (res.getHeader("Content-Range")) {
        return;
      }
      if (hasContentEncoding(res) || hasNoTransform(res)) {
        return;
      }

      const contentType = res.getHeader("Content-Type");
      if (!isCompressibleContentType(contentType)) {
        return;
      }

      // Always advertise Vary: Accept-Encoding on compressible responses.
      appendVaryAcceptEncoding(res);

      const contentLength = knownLength !== null ? knownLength : parseContentLength(res);
      if (contentLength !== null && contentLength < threshold) {
        return;
      }

      const encoding = parseAcceptEncoding(req.headers["accept-encoding"]);
      if (!encoding) {
        return;
      }

      const compressor = createCompressor(encoding, contentLength);
      if (!compressor) {
        return;
      }

      res.setHeader("Content-Encoding", encoding);
      res.removeHeader("Content-Length");
      weakenEtag(res);

      stream = compressor;

      stream.on("data", (chunk) => {
        if (origWrite.call(res, chunk) === false) {
          streamPaused = true;
          stream.pause();
        }
      });

      res.on("drain", () => {
        if (stream && streamPaused) {
          streamPaused = false;
          stream.resume();
        }
      });

      stream.on("drain", () => {
        if (!res.destroyed) {
          res.emit("drain");
        }
      });

      stream.on("end", () => {
        if (!ended) {
          ended = true;
          origEnd.call(res);
        }
      });

      stream.on("error", (err) => {
        cleanupStream();
        if (!res.destroyed) {
          res.destroy(err);
        }
      });
    }

    res.writeHead = function patchedWriteHead(statusCode, statusMessage, headers) {
      let msg = statusMessage;
      let hdrs = headers;
      if (typeof msg !== "string") {
        hdrs = msg;
        msg = undefined;
      }

      res.statusCode = statusCode;
      applyWriteHeadHeaders(res, hdrs);
      decide(null);

      if (msg !== undefined) {
        return origWriteHead.call(res, res.statusCode, msg);
      }
      return origWriteHead.call(res, res.statusCode);
    };

    res.flushHeaders = function patchedFlushHeaders() {
      decide(null);
      return origFlushHeaders.call(res);
    };

    res.write = function patchedWrite(chunk, encoding, callback) {
      let enc = encoding;
      let cb = callback;
      if (typeof enc === "function") {
        cb = enc;
        enc = undefined;
      }

      if (!started) {
        decide(null);
      }

      if (stream) {
        return stream.write(chunk, enc, cb);
      }
      return origWrite.call(res, chunk, enc, cb);
    };

    res.end = function patchedEnd(chunk, encoding, callback) {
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

      if (!started) {
        const knownLength =
          data === undefined || data === null
            ? 0
            : Buffer.isBuffer(data)
              ? data.length
              : Buffer.byteLength(String(data), enc);
        decide(knownLength);
      }

      if (stream) {
        if (cb) {
          res.once("finish", cb);
        }
        if (data !== undefined && data !== null) {
          stream.end(data, enc);
        } else {
          stream.end();
        }
        return res;
      }

      return origEnd.call(res, data, enc, cb);
    };

    next();
  };
}

function createStaticCacheHeaders(rootDir) {
  const resolvedRoot = path.resolve(rootDir);

  return function setStaticCacheHeaders(res, filePath) {
    const relativePath = path.relative(resolvedRoot, filePath).split(path.sep).join("/");

    if (/\.html?$/i.test(relativePath)) {
      res.setHeader("Cache-Control", "no-cache");
      return;
    }

    if (relativePath.startsWith("_expo/static/") || relativePath.startsWith("assets/")) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    }
  };
}

module.exports = {
  DEFAULT_THRESHOLD,
  createCompressionMiddleware,
  createStaticCacheHeaders,
  isCompressibleContentType,
  parseAcceptEncoding,
};

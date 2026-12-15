const DEFAULT_MAX_BUFFER_BYTES = 16 * 1024 * 1024;

const STRIPPED_METADATA_KEYS = [
  "@odata.context",
  "@odata.type",
  "@odata.id",
  "@odata.etag",
  "@odata.editLink",
  "@odata.readLink",
];

function isJsonContentType(contentType) {
  if (!contentType) {
    return false;
  }

  const raw = Array.isArray(contentType) ? contentType[0] : String(contentType);
  const mime = raw.split(";")[0].trim().toLowerCase();
  return mime === "application/json" || mime.endsWith("+json");
}

function splitHeaderList(headerValue) {
  if (!headerValue) {
    return [];
  }

  const raw = Array.isArray(headerValue) ? headerValue.join(",") : String(headerValue);
  const items = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && inQuotes) {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (ch === "," && !inQuotes) {
      const trimmed = current.trim();
      if (trimmed) {
        items.push(trimmed);
      }
      current = "";
      continue;
    }
    current += ch;
  }

  const trimmed = current.trim();
  if (trimmed) {
    items.push(trimmed);
  }
  return items;
}

function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  return trimmed;
}

function parsePreferHeader(preferHeader) {
  const result = {
    omitNulls: false,
    returnMinimal: false,
  };

  for (const entry of splitHeaderList(preferHeader)) {
    const firstPart = entry.split(";")[0].trim();
    const eqIndex = firstPart.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = firstPart.slice(0, eqIndex).trim().toLowerCase();
    const value = unquote(firstPart.slice(eqIndex + 1)).toLowerCase();
    if (name === "omit-values" && value === "nulls") {
      result.omitNulls = true;
    } else if (name === "return" && value === "minimal") {
      result.returnMinimal = true;
    }
  }

  return result;
}

function hasMetadataNone(acceptHeader) {
  for (const mediaRange of splitHeaderList(acceptHeader)) {
    const parts = mediaRange
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length < 2) {
      continue;
    }

    const mime = parts[0].toLowerCase();
    const isJsonCompatible =
      mime === "application/json" ||
      mime.endsWith("+json") ||
      mime === "application/*" ||
      mime === "*/*";
    if (!isJsonCompatible) {
      continue;
    }

    let wantsNone = false;
    let rejectedByQ = false;
    for (let i = 1; i < parts.length; i += 1) {
      const eqIndex = parts[i].indexOf("=");
      if (eqIndex <= 0) {
        continue;
      }
      const paramName = parts[i].slice(0, eqIndex).trim().toLowerCase();
      const paramValue = unquote(parts[i].slice(eqIndex + 1)).toLowerCase();
      if (paramName === "odata.metadata" && paramValue === "none") {
        wantsNone = true;
      } else if (paramName === "q") {
        const q = Number(paramValue);
        if (!Number.isNaN(q) && q <= 0) {
          rejectedByQ = true;
        }
      }
    }

    if (wantsNone && !rejectedByQ) {
      return true;
    }
  }

  return false;
}

function isStrippedMetadataKey(key) {
  if (key === "@odata.count" || key === "@odata.nextLink") {
    return false;
  }

  for (const suffix of STRIPPED_METADATA_KEYS) {
    if (key === suffix || key.endsWith(suffix)) {
      return true;
    }
  }
  return false;
}

function compactJsonValue(value, options) {
  if (Array.isArray(value)) {
    // Preserve null elements inside arrays so array indices never shift.
    return value.map((item) => compactJsonValue(item, options));
  }

  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (options.omitNulls && val === null) {
        continue;
      }
      if (options.metadataNone && isStrippedMetadataKey(key)) {
        continue;
      }
      out[key] = compactJsonValue(val, options);
    }
    return out;
  }

  return value;
}

function appendPreferenceApplied(res, token) {
  const existing = res.getHeader("preference-applied");
  const tokens = splitHeaderList(existing);
  const lower = token.toLowerCase();
  if (!tokens.some((item) => item.toLowerCase() === lower)) {
    tokens.push(token);
  }
  res.setHeader("Preference-Applied", tokens.join(", "));
}

function setMetadataNoneContentType(res) {
  const contentType = res.getHeader("content-type");
  if (!contentType) {
    return;
  }

  const raw = Array.isArray(contentType) ? contentType[0] : String(contentType);
  if (/;\s*odata\.metadata\s*=/i.test(raw)) {
    res.setHeader(
      "Content-Type",
      raw.replace(/(;\s*odata\.metadata\s*=\s*)[^;]+/i, "$1none")
    );
  }
}

function applyHeadersToResponse(res, headers) {
  if (!headers) {
    return;
  }

  if (Array.isArray(headers)) {
    for (let i = 0; i + 1 < headers.length; i += 2) {
      res.setHeader(headers[i], headers[i + 1]);
    }
    return;
  }

  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) {
      res.setHeader(key, value);
    }
  }
}

function createOdataCompactMiddleware(options = {}) {
  const maxBufferBytes =
    typeof options.maxBufferBytes === "number" && options.maxBufferBytes > 0
      ? options.maxBufferBytes
      : DEFAULT_MAX_BUFFER_BYTES;

  return function odataCompactMiddleware(req, res, next) {
    const method = req.method;
    const isGetOrHead = method === "GET" || method === "HEAD";
    const isMutation = method === "POST" || method === "PATCH" || method === "PUT";

    if (isGetOrHead) {
      res.vary("Prefer");
      res.vary("Accept");
    }

    const { omitNulls, returnMinimal } = parsePreferHeader(req.headers.prefer);
    const metadataNone = hasMetadataNone(req.headers.accept);
    const applyReturnMinimal = isMutation && returnMinimal;
    const applyJsonCompaction =
      method !== "HEAD" && !applyReturnMinimal && (omitNulls || metadataNone);

    if (!applyReturnMinimal && !applyJsonCompaction) {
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

    function shouldBypass() {
      if (res.headersSent) {
        return true;
      }
      if (applyReturnMinimal) {
        return res.statusCode !== 200 && res.statusCode !== 201;
      }
      if (res.statusCode !== 200) {
        return true;
      }
      if (res.getHeader("content-encoding")) {
        return true;
      }
      if (!isJsonContentType(res.getHeader("content-type"))) {
        return true;
      }
      return false;
    }

    res.writeHead = function writeHead(statusCode, statusMessage, headers) {
      res.statusCode = statusCode;

      let resolvedHeaders = headers;
      if (typeof statusMessage === "string") {
        deferredStatusMessage = statusMessage;
      } else if (statusMessage && typeof statusMessage === "object") {
        resolvedHeaders = statusMessage;
      }

      applyHeadersToResponse(res, resolvedHeaders);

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

      if (!applyReturnMinimal && chunk !== undefined && chunk !== null) {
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

      if (applyReturnMinimal) {
        chunks = [];
        bufferedBytes = 0;
        deferredStatusMessage = undefined;
        res.statusCode = 204;
        res.removeHeader("Content-Length");
        res.removeHeader("Content-Type");
        res.removeHeader("Transfer-Encoding");
        appendPreferenceApplied(res, "return=minimal");
        return origEnd.call(res, undefined, undefined, cb);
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

      if (body.length === 0) {
        flushBufferedHeaders();
        return origEnd.call(res, body, undefined, cb);
      }

      let parsed;
      try {
        parsed = JSON.parse(body.toString("utf8"));
      } catch {
        flushBufferedHeaders();
        return origEnd.call(res, body, undefined, cb);
      }

      const compacted = compactJsonValue(parsed, { omitNulls, metadataNone });
      const outBuffer = Buffer.from(JSON.stringify(compacted), "utf8");

      if (omitNulls) {
        appendPreferenceApplied(res, "omit-values=nulls");
        res.vary("Prefer");
      }
      if (metadataNone) {
        setMetadataNoneContentType(res);
        res.vary("Accept");
      }

      if (!res.getHeader("transfer-encoding")) {
        res.setHeader("Content-Length", outBuffer.length);
      }
      flushBufferedHeaders();
      return origEnd.call(res, outBuffer, undefined, cb);
    };

    return next();
  };
}

module.exports = {
  createOdataCompactMiddleware,
  parsePreferHeader,
  hasMetadataNone,
  isJsonContentType,
  isStrippedMetadataKey,
  compactJsonValue,
};

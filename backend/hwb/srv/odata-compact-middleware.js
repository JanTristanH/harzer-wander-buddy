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

function isBatchRequest(req) {
  const rawPath = String(req.path || req.url || "").split("?")[0];
  return /\/\$batch\/?$/i.test(rawPath);
}

function getFormatQueryParam(req) {
  if (req.query && req.query.$format !== undefined) {
    const val = req.query.$format;
    return Array.isArray(val) ? String(val[val.length - 1]) : String(val);
  }
  const rawUrl = String(req.originalUrl || req.url || "");
  const queryIndex = rawUrl.indexOf("?");
  if (queryIndex < 0) {
    return null;
  }
  try {
    const params = new URLSearchParams(rawUrl.slice(queryIndex + 1));
    return params.get("$format");
  } catch {
    return null;
  }
}

const OFFERED_JSON_PARAMS = Object.freeze({
  charset: new Set(["utf-8"]),
  "odata.streaming": new Set(["true", "false"]),
  streaming: new Set(["true", "false"]),
  ieee754compatible: new Set(["true", "false"]),
});

function parseMediaRange(mediaRange, { allowFormatShorthand = false } = {}) {
  const parts = mediaRange
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return null;
  }

  const mime = parts[0].toLowerCase();
  let specificity = -1;
  if (mime === "application/json" || (allowFormatShorthand && mime === "json")) {
    specificity = 2;
  } else if (mime === "application/*") {
    specificity = 1;
  } else if (mime === "*/*") {
    specificity = 0;
  } else {
    return null;
  }

  let metadata = null;
  let q = 1;
  let hasQ = false;
  const params = new Map();

  for (let i = 1; i < parts.length; i += 1) {
    const eqIndex = parts[i].indexOf("=");
    if (eqIndex <= 0) {
      return null;
    }
    const paramName = parts[i].slice(0, eqIndex).trim().toLowerCase();
    const paramValue = unquote(parts[i].slice(eqIndex + 1)).toLowerCase();
    if (paramName === "q") {
      if (hasQ) {
        return null;
      }
      const parsedQ = Number(paramValue);
      if (!Number.isFinite(parsedQ) || parsedQ < 0 || parsedQ > 1) {
        return null;
      }
      q = parsedQ;
      hasQ = true;
      continue;
    } else if (paramName === "odata.metadata" || paramName === "metadata") {
      metadata = paramValue;
    } else {
      params.set(paramName, paramValue);
    }
  }

  return { mime, specificity, metadata, q, params };
}

function rangeMatchesOfferedParams(params) {
  for (const [name, value] of params.entries()) {
    if (!Object.prototype.hasOwnProperty.call(OFFERED_JSON_PARAMS, name)) {
      return false;
    }
    if (!OFFERED_JSON_PARAMS[name].has(value)) {
      return false;
    }
  }
  return true;
}

function resolveRepresentationQuality(ranges, offeredMetadata) {
  let best = null;
  for (const range of ranges) {
    if (range.metadata !== null && range.metadata !== offeredMetadata) {
      continue;
    }
    if (!rangeMatchesOfferedParams(range.params)) {
      continue;
    }
    const metadataSpecified = range.metadata !== null ? 1 : 0;
    const paramCount = metadataSpecified + range.params.size;
    if (
      !best ||
      range.specificity > best.specificity ||
      (range.specificity === best.specificity && paramCount > best.paramCount) ||
      (range.specificity === best.specificity &&
        paramCount === best.paramCount &&
        range.q > best.q)
    ) {
      best = {
        specificity: range.specificity,
        metadataSpecified,
        paramCount,
        q: range.q,
      };
    }
  }
  return best || { specificity: -1, metadataSpecified: 0, paramCount: 0, q: 0 };
}

function hasMetadataNone(acceptHeader, formatParam = null) {
  if (formatParam !== null && formatParam !== undefined && String(formatParam).trim() !== "") {
    const parsedFormat = parseMediaRange(String(formatParam).trim(), {
      allowFormatShorthand: true,
    });
    return Boolean(
      parsedFormat &&
        parsedFormat.q > 0 &&
        parsedFormat.metadata === "none" &&
        rangeMatchesOfferedParams(parsedFormat.params)
    );
  }

  const ranges = [];
  for (const mediaRange of splitHeaderList(acceptHeader)) {
    const parsed = parseMediaRange(mediaRange);
    if (parsed) {
      ranges.push(parsed);
    }
  }
  if (ranges.length === 0) {
    return false;
  }

  const noneScore = resolveRepresentationQuality(ranges, "none");
  if (noneScore.q <= 0) {
    return false;
  }

  const minimalScore = resolveRepresentationQuality(ranges, "minimal");
  const fullScore = resolveRepresentationQuality(ranges, "full");
  const bestOtherQ = Math.max(minimalScore.q, fullScore.q);

  if (noneScore.q > bestOtherQ) {
    return true;
  }
  if (noneScore.q < bestOtherQ) {
    return false;
  }

  const otherExplicitAtSameQ =
    (minimalScore.q === noneScore.q && minimalScore.metadataSpecified > 0) ||
    (fullScore.q === noneScore.q && fullScore.metadataSpecified > 0);
  return noneScore.metadataSpecified > 0 && !otherExplicitAtSameQ;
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
    const entries = Object.entries(value);
    let annotatedProps = null;
    if (options.omitNulls) {
      for (let i = 0; i < entries.length; i += 1) {
        const key = entries[i][0];
        const atIndex = key.indexOf("@");
        if (atIndex > 0) {
          if (!annotatedProps) {
            annotatedProps = new Set();
          }
          annotatedProps.add(key.slice(0, atIndex));
        }
      }
    }

    const out = {};
    for (let i = 0; i < entries.length; i += 1) {
      const [key, val] = entries[i];
      if (options.metadataNone && isStrippedMetadataKey(key)) {
        continue;
      }
      if (options.omitNulls && val === null && !(annotatedProps && annotatedProps.has(key))) {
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
  const odataVersion = String(res.getHeader("odata-version") || "").trim();
  const paramName = odataVersion === "4.01" ? "metadata" : "odata.metadata";

  if (/;\s*(?:odata\.)?metadata\s*=/i.test(raw)) {
    res.setHeader(
      "Content-Type",
      raw.replace(/;\s*(?:odata\.)?metadata\s*=\s*[^;]+/i, `;${paramName}=none`)
    );
    return;
  }

  const semiIndex = raw.indexOf(";");
  if (semiIndex >= 0) {
    res.setHeader(
      "Content-Type",
      `${raw.slice(0, semiIndex)};${paramName}=none${raw.slice(semiIndex)}`
    );
  } else {
    res.setHeader("Content-Type", `${raw};${paramName}=none`);
  }
}

function resolveEntityIdHeader(res, req) {
  const existing = res.getHeader("odata-entityid");
  if (existing) {
    return Array.isArray(existing) ? existing[0] : String(existing);
  }
  const location = res.getHeader("location");
  if (!location) {
    return null;
  }
  const rawLocation = Array.isArray(location) ? location[0] : String(location);
  if (/^https?:\/\//i.test(rawLocation) || rawLocation.startsWith("/")) {
    return rawLocation;
  }
  const basePath = String(req.baseUrl || "").replace(/\/+$/, "");
  return basePath ? `${basePath}/${rawLocation.replace(/^\/+/, "")}` : rawLocation;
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
    const batchRequest = isBatchRequest(req);

    if (isGetOrHead) {
      res.vary("Prefer");
      res.vary("Accept");
    }

    const { omitNulls, returnMinimal } = parsePreferHeader(req.headers.prefer);
    const formatParam = getFormatQueryParam(req);
    const metadataNone = !batchRequest && hasMetadataNone(req.headers.accept, formatParam);
    const applyOmitNulls = isGetOrHead && !batchRequest && omitNulls;
    const applyReturnMinimal = isMutation && !batchRequest && returnMinimal;
    const applyJsonCompaction =
      method !== "HEAD" && !applyReturnMinimal && (applyOmitNulls || metadataNone);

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
        if (method === "POST") {
          return res.statusCode !== 201 || !resolveEntityIdHeader(res, req);
        }
        return res.statusCode !== 200;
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
        if (method === "POST" && !res.getHeader("odata-entityid")) {
          const entityId = resolveEntityIdHeader(res, req);
          if (entityId) {
            res.setHeader("OData-EntityId", entityId);
          }
        }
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

      const compacted = compactJsonValue(parsed, {
        omitNulls: applyOmitNulls,
        metadataNone,
      });
      const outBuffer = Buffer.from(JSON.stringify(compacted), "utf8");

      if (applyOmitNulls) {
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

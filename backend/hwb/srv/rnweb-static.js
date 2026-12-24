const fs = require("node:fs");
const path = require("node:path");

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const EXPO_STATIC_IMMUTABLE_RE =
  /(?:[-.][a-f0-9]{8,32})\.(?:chunk\.js|js|css|woff2?|ttf|otf|png|webp|jpe?g|svg|avif)$/i;
const ASSETS_IMMUTABLE_RE = /\.[a-f0-9]{16,32}\.[a-z0-9]+$/i;
const PRECOMPRESSIBLE_EXT_RE = /\.(?:js|css)$/i;

const SUPPORTED_ENCODINGS = ["br", "gzip"];
const ENCODING_EXTENSIONS = {
  br: ".br",
  gzip: ".gz",
};

function isImmutableRnWebAsset(relativePath) {
  const normalized = relativePath.split(path.sep).join("/");
  if (normalized.startsWith("_expo/static/")) {
    return EXPO_STATIC_IMMUTABLE_RE.test(normalized);
  }
  if (normalized.startsWith("assets/")) {
    return ASSETS_IMMUTABLE_RE.test(normalized);
  }
  return false;
}

function isPrecompressibleRnWebAsset(relativePath) {
  return isImmutableRnWebAsset(relativePath) && PRECOMPRESSIBLE_EXT_RE.test(relativePath);
}

function parseAcceptEncoding(header) {
  const raw = Array.isArray(header) ? header.join(",") : header;
  if (typeof raw !== "string" || !raw.trim()) {
    return [];
  }

  const explicit = new Map();
  let wildcardQ = null;

  for (const rawPart of raw.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;

    const [rawCoding, ...params] = part.split(";");
    let coding = rawCoding.trim().toLowerCase();
    if (!coding) continue;
    if (coding === "x-gzip") coding = "gzip";

    let q = 1;
    let valid = true;
    for (const rawParam of params) {
      const eq = rawParam.indexOf("=");
      if (eq === -1) continue;
      const key = rawParam.slice(0, eq).trim().toLowerCase();
      if (key !== "q") continue;
      const val = rawParam.slice(eq + 1).trim();
      if (!/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(val)) {
        valid = false;
        break;
      }
      q = Number(val);
    }
    if (!valid) continue;

    if (coding === "*") {
      wildcardQ = wildcardQ === null ? q : Math.max(wildcardQ, q);
    } else if (SUPPORTED_ENCODINGS.includes(coding)) {
      const prev = explicit.get(coding);
      explicit.set(coding, prev === undefined ? q : Math.max(prev, q));
    }
  }

  const ranked = [];
  for (let i = 0; i < SUPPORTED_ENCODINGS.length; i++) {
    const coding = SUPPORTED_ENCODINGS[i];
    const q = explicit.has(coding) ? explicit.get(coding) : (wildcardQ ?? 0);
    if (q > 0) {
      ranked.push({ coding, q, priority: i });
    }
  }

  ranked.sort((a, b) => b.q - a.q || a.priority - b.priority);
  return ranked.map((entry) => entry.coding);
}

function resolveSafeAssetPath(rootDir, requestPath) {
  if (typeof requestPath !== "string" || !requestPath) {
    return null;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }

  if (decoded.includes("\0") || decoded.includes("\\")) {
    return null;
  }

  const relativeInput = decoded.replace(/^\/+/, "");
  if (!relativeInput) {
    return null;
  }

  const filePath = path.resolve(rootDir, relativeInput);
  const relativePath = path.relative(rootDir, filePath);
  if (!relativePath || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return null;
  }

  return {
    relativePath: relativePath.split(path.sep).join("/"),
    filePath,
  };
}

function isRegularFile(filePath) {
  try {
    return fs.lstatSync(filePath).isFile();
  } catch {
    return false;
  }
}

function precompressedStatic(root) {
  const rootDir = path.resolve(root);

  return function precompressedStaticMiddleware(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return next();
    }

    const resolved = resolveSafeAssetPath(rootDir, req.path);
    if (!resolved || !isPrecompressibleRnWebAsset(resolved.relativePath)) {
      return next();
    }

    // Let express.static handle byte-range requests against the uncompressed file.
    if (req.headers.range) {
      res.vary("Accept-Encoding");
      return next();
    }

    const candidates = parseAcceptEncoding(req.headers["accept-encoding"]);
    for (const encoding of candidates) {
      const compressedPath = resolved.filePath + ENCODING_EXTENSIONS[encoding];
      if (!isRegularFile(compressedPath)) {
        continue;
      }

      res.type(path.extname(resolved.filePath));
      res.setHeader("Content-Encoding", encoding);
      res.vary("Accept-Encoding");
      res.setHeader("Cache-Control", IMMUTABLE_CACHE_CONTROL);
      return res.sendFile(compressedPath, { dotfiles: "ignore" }, (err) => {
        if (!err || res.headersSent || err.code === "ECONNABORTED" || err.code === "EPIPE") {
          return;
        }
        res.removeHeader("Content-Encoding");
        next();
      });
    }

    if (isRegularFile(resolved.filePath + ".br") || isRegularFile(resolved.filePath + ".gz")) {
      res.vary("Accept-Encoding");
    }
    return next();
  };
}

module.exports = {
  IMMUTABLE_CACHE_CONTROL,
  isImmutableRnWebAsset,
  isPrecompressibleRnWebAsset,
  parseAcceptEncoding,
  resolveSafeAssetPath,
  precompressedStatic,
};

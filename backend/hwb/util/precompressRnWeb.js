const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const MIN_BYTES = 256;
const EXPO_STATIC_PRECOMPRESS_RE = /(?:[-.][a-f0-9]{8,32})\.(?:chunk\.js|js|css)$/i;
const ASSETS_PRECOMPRESS_RE = /\.[a-f0-9]{16,32}\.(?:js|css)$/i;

function isPrecompressibleRelativePath(relativePath) {
  const normalized = relativePath.split(path.sep).join("/");
  if (normalized.startsWith("_expo/static/")) {
    return EXPO_STATIC_PRECOMPRESS_RE.test(normalized);
  }
  if (normalized.startsWith("assets/")) {
    return ASSETS_PRECOMPRESS_RE.test(normalized);
  }
  return false;
}

function walkFiles(dir, baseDir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, baseDir, results);
    } else if (entry.isFile()) {
      const relativePath = path.relative(baseDir, fullPath);
      if (isPrecompressibleRelativePath(relativePath)) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

function precompressDir(distDir) {
  const rootDir = path.resolve(distDir);
  const startedAt = Date.now();
  const files = walkFiles(rootDir, rootDir);
  let totalRaw = 0;
  let totalBr = 0;
  let totalGz = 0;
  let writtenBr = 0;
  let writtenGz = 0;

  for (const filePath of files) {
    const raw = fs.readFileSync(filePath);
    if (raw.length < MIN_BYTES) {
      continue;
    }
    totalRaw += raw.length;

    const br = zlib.brotliCompressSync(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
      },
    });
    if (br.length < raw.length) {
      fs.writeFileSync(`${filePath}.br`, br);
      totalBr += br.length;
      writtenBr += 1;
    }

    const gz = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION });
    if (gz.length < raw.length) {
      fs.writeFileSync(`${filePath}.gz`, gz);
      totalGz += gz.length;
      writtenGz += 1;
    }
  }

  return {
    files: files.length,
    writtenBr,
    writtenGz,
    totalRaw,
    totalBr,
    totalGz,
    elapsedMs: Date.now() - startedAt,
  };
}

if (require.main === module) {
  const targetDir = process.argv[2];
  if (!targetDir) {
    console.error("Usage: node precompressRnWeb.js <dist-dir>");
    process.exit(1);
  }
  const stats = precompressDir(targetDir);
  console.log(
    `[precompress] ${stats.files} immutable JS/CSS files (${stats.totalRaw} B -> br: ${stats.totalBr} B [${stats.writtenBr}], gz: ${stats.totalGz} B [${stats.writtenGz}]) in ${stats.elapsedMs} ms`
  );
}

module.exports = { isPrecompressibleRelativePath, precompressDir };

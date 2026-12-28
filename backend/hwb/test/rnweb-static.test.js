const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { test, after } = require("node:test");
const zlib = require("node:zlib");
const compression = require("compression");
const express = require("express");

const {
  IMMUTABLE_CACHE_CONTROL,
  isImmutableRnWebAsset,
  parseAcceptEncoding,
  precompressedStatic,
  resolveSafeAssetPath,
} = require("../srv/rnweb-static");
const { precompressDir } = require("../util/precompressRnWeb");

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), "hwb-rnweb-static-"));
const root = path.join(tempBase, "rnweb");
const outsideFile = path.join(tempBase, "secret-abcdef12.js");
fs.writeFileSync(outsideFile, "const secret = 'outside';\n".repeat(40));
fs.writeFileSync(`${outsideFile}.br`, zlib.brotliCompressSync(fs.readFileSync(outsideFile)));

const jsRel = "_expo/static/js/web/entry-abcdef123456.js";
const cssRel = "_expo/static/css/styles-123456abcdef.css";
const fallbackJsRel = "_expo/static/js/web/uncompressed-fedcba987654.js";
const nonHashedJsRel = "_expo/static/js/web/plain.js";
const pngRel = "_expo/static/media/icon-abcdef123456.png";
const tinyJsRel = "_expo/static/js/web/tiny-abcdef123456.js";

const jsBody = Buffer.from(
  "export function renderStampList() { return 'Harzer Wander Buddy '.repeat(10); }\n".repeat(80)
);
const cssBody = Buffer.from(".stamp-card { background: #f7f3eb; color: #1f2e1f; }\n".repeat(80));
const fallbackJsBody = Buffer.from("export const fallback = 'runtime-compressed';\n".repeat(80));

for (const [rel, content] of [
  [jsRel, jsBody],
  [cssRel, cssBody],
  [fallbackJsRel, fallbackJsBody],
  [nonHashedJsRel, jsBody],
  [pngRel, Buffer.alloc(1024, 0x89)],
  [tinyJsRel, Buffer.from("export const x = 1;")],
  ["index.html", Buffer.from("<!doctype html><html><body>HWB</body></html>")],
]) {
  const fullPath = path.join(root, rel);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

const precompressStats = precompressDir(root);
// Remove precompressed variants for the fallback fixture to simulate local/preview builds.
fs.rmSync(path.join(root, `${fallbackJsRel}.br`), { force: true });
fs.rmSync(path.join(root, `${fallbackJsRel}.gz`), { force: true });

// Symlink pointing outside root must never be served as a precompressed asset.
const symlinkBr = path.join(root, "_expo/static/js/web/link-abcdef123456.js.br");
fs.symlinkSync(`${outsideFile}.br`, symlinkBr);

const app = express();
app.use(
  compression({
    threshold: 256,
    brotli: { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } },
    filter(req, res) {
      const etag = res.getHeader("ETag");
      return (
        res.statusCode === 200 &&
        !res.hasHeader("Content-Range") &&
        !(typeof etag === "string" && !etag.startsWith("W/")) &&
        compression.filter(req, res)
      );
    },
  })
);
app.use("/app/rnweb", precompressedStatic(root));
app.use(
  "/app/rnweb",
  express.static(root, {
    extensions: ["html"],
    setHeaders(res, filePath) {
      const relativePath = path.relative(root, filePath);
      if (/\.html?$/i.test(relativePath)) {
        res.setHeader("Cache-Control", "no-cache");
      } else if (isImmutableRnWebAsset(relativePath)) {
        res.setHeader("Cache-Control", IMMUTABLE_CACHE_CONTROL);
      }
    },
  })
);

let server;
let baseUrl;

function requestRaw(urlPath, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(new URL(urlPath, baseUrl), { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () =>
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        })
      );
    });
    req.on("error", reject);
    req.end();
  });
}

const ready = new Promise((resolve) => {
  server = app.listen(0, "127.0.0.1", () => {
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    resolve();
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempBase, { recursive: true, force: true });
});

test("precompressDir only compresses hashed JS/CSS assets above threshold", () => {
  assert.equal(precompressStats.writtenBr, 3);
  assert.equal(precompressStats.writtenGz, 3);
  assert.equal(fs.existsSync(path.join(root, `${jsRel}.br`)), true);
  assert.equal(fs.existsSync(path.join(root, `${jsRel}.gz`)), true);
  assert.equal(fs.existsSync(path.join(root, `${cssRel}.br`)), true);
  assert.equal(fs.existsSync(path.join(root, `${nonHashedJsRel}.br`)), false);
  assert.equal(fs.existsSync(path.join(root, `${pngRel}.br`)), false);
  assert.equal(fs.existsSync(path.join(root, `${tinyJsRel}.br`)), false);
  assert.equal(fs.existsSync(path.join(root, "index.html.br")), false);
});

test("serves precompressed br and gzip without double compression and preserves headers", async () => {
  await ready;
  const expectedBr = fs.readFileSync(path.join(root, `${jsRel}.br`));
  const expectedGz = fs.readFileSync(path.join(root, `${jsRel}.gz`));

  const brRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: { "Accept-Encoding": "gzip, deflate, br" },
  });
  assert.equal(brRes.status, 200);
  assert.equal(brRes.headers["content-encoding"], "br");
  assert.match(brRes.headers["content-type"], /javascript/i);
  assert.match(brRes.headers.vary, /Accept-Encoding/i);
  assert.equal(brRes.headers["cache-control"], IMMUTABLE_CACHE_CONTROL);
  assert.ok(brRes.headers.etag);
  assert.deepEqual(brRes.body, expectedBr);
  assert.deepEqual(zlib.brotliDecompressSync(brRes.body), jsBody);

  const gzRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: { "Accept-Encoding": "gzip" },
  });
  assert.equal(gzRes.status, 200);
  assert.equal(gzRes.headers["content-encoding"], "gzip");
  assert.match(gzRes.headers["content-type"], /javascript/i);
  assert.match(gzRes.headers.vary, /Accept-Encoding/i);
  assert.equal(gzRes.headers["cache-control"], IMMUTABLE_CACHE_CONTROL);
  assert.notEqual(gzRes.headers.etag, brRes.headers.etag);
  assert.deepEqual(gzRes.body, expectedGz);
  assert.deepEqual(zlib.gunzipSync(gzRes.body), jsBody);

  const cssRes = await requestRaw(`/app/rnweb/${cssRel}`, {
    headers: { "Accept-Encoding": "br" },
  });
  assert.equal(cssRes.status, 200);
  assert.equal(cssRes.headers["content-encoding"], "br");
  assert.match(cssRes.headers["content-type"], /text\/css/i);
  assert.deepEqual(zlib.brotliDecompressSync(cssRes.body), cssBody);
});

test("serves uncompressed response for identity and respects Accept-Encoding q-values", async () => {
  await ready;
  assert.deepEqual(parseAcceptEncoding("gzip, br;q=0"), ["gzip"]);
  assert.deepEqual(parseAcceptEncoding("gzip;q=1.0, br;q=0.5"), ["gzip", "br"]);
  assert.deepEqual(parseAcceptEncoding("br;q=0, *"), ["gzip"]);
  assert.deepEqual(parseAcceptEncoding("*;q=0"), []);

  const identityRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: { "Accept-Encoding": "identity" },
  });
  assert.equal(identityRes.status, 200);
  assert.equal(identityRes.headers["content-encoding"], undefined);
  assert.match(identityRes.headers.vary, /Accept-Encoding/i);
  assert.equal(identityRes.headers["cache-control"], IMMUTABLE_CACHE_CONTROL);
  assert.deepEqual(identityRes.body, jsBody);

  const brZeroGzipRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: { "Accept-Encoding": "gzip, br;q=0" },
  });
  assert.equal(brZeroGzipRes.status, 200);
  assert.equal(brZeroGzipRes.headers["content-encoding"], "gzip");
  assert.deepEqual(zlib.gunzipSync(brZeroGzipRes.body), jsBody);

  const brZeroOnlyRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: { "Accept-Encoding": "br;q=0" },
  });
  assert.equal(brZeroOnlyRes.status, 200);
  assert.equal(brZeroOnlyRes.headers["content-encoding"], undefined);
  assert.deepEqual(brZeroOnlyRes.body, jsBody);

  const preferGzipRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: { "Accept-Encoding": "gzip;q=1.0, br;q=0.5" },
  });
  assert.equal(preferGzipRes.status, 200);
  assert.equal(preferGzipRes.headers["content-encoding"], "gzip");
});

test("falls back cleanly when precompressed files are absent", async () => {
  await ready;
  const res = await requestRaw(`/app/rnweb/${fallbackJsRel}`, {
    headers: { "Accept-Encoding": "br" },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-encoding"], "br");
  assert.equal(res.headers["cache-control"], IMMUTABLE_CACHE_CONTROL);
  assert.match(res.headers.vary, /Accept-Encoding/i);
  assert.deepEqual(zlib.brotliDecompressSync(res.body), fallbackJsBody);
});

test("handles ETag/304, HEAD, and Range requests correctly", async () => {
  await ready;
  const brRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: { "Accept-Encoding": "br" },
  });

  const notModified = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: {
      "Accept-Encoding": "br",
      "If-None-Match": brRes.headers.etag,
    },
  });
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.etag, brRes.headers.etag);
  assert.match(notModified.headers.vary, /Accept-Encoding/i);
  assert.equal(notModified.headers["cache-control"], IMMUTABLE_CACHE_CONTROL);
  assert.equal(notModified.body.length, 0);

  // A Brotli ETag must not short-circuit a gzip request.
  const gzWithBrEtag = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: {
      "Accept-Encoding": "gzip",
      "If-None-Match": brRes.headers.etag,
    },
  });
  assert.equal(gzWithBrEtag.status, 200);
  assert.equal(gzWithBrEtag.headers["content-encoding"], "gzip");

  const headRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    method: "HEAD",
    headers: { "Accept-Encoding": "br" },
  });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers["content-encoding"], "br");
  assert.equal(Number(headRes.headers["content-length"]), brRes.body.length);
  assert.equal(headRes.headers["cache-control"], IMMUTABLE_CACHE_CONTROL);
  assert.match(headRes.headers.vary, /Accept-Encoding/i);
  assert.equal(headRes.body.length, 0);

  const rangeRes = await requestRaw(`/app/rnweb/${jsRel}`, {
    headers: {
      "Accept-Encoding": "br",
      Range: "bytes=0-19",
    },
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers["content-encoding"], undefined);
  assert.equal(rangeRes.headers["content-range"], `bytes 0-19/${jsBody.length}`);
  assert.equal(rangeRes.headers["cache-control"], IMMUTABLE_CACHE_CONTROL);
  assert.match(rangeRes.headers.vary, /Accept-Encoding/i);
  assert.deepEqual(rangeRes.body, jsBody.subarray(0, 20));
});

test("rejects path traversal and symlinks escaping the web root", async () => {
  await ready;
  assert.equal(resolveSafeAssetPath(root, "/%2e%2e/secret-abcdef12.js"), null);
  assert.equal(resolveSafeAssetPath(root, "/_expo/static/../../../secret-abcdef12.js"), null);
  assert.equal(resolveSafeAssetPath(root, "/_expo/static/%00entry-abcdef12.js"), null);
  assert.equal(resolveSafeAssetPath(root, "/_expo/static/..\\..\\secret-abcdef12.js"), null);
  assert.equal(resolveSafeAssetPath(root, "/%broken"), null);

  for (const badPath of [
    "/app/rnweb/%2e%2e/secret-abcdef12.js",
    "/app/rnweb/_expo/static/js/web/link-abcdef123456.js",
  ]) {
    const res = await requestRaw(badPath, { headers: { "Accept-Encoding": "br" } });
    assert.equal(res.status, 404);
  }
});

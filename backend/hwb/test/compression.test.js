const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { after, before, describe, test } = require("node:test");
const zlib = require("node:zlib");
const express = require("express");

const {
  createCompressionMiddleware,
  createStaticCacheHeaders,
  isCompressibleContentType,
  parseAcceptEncoding,
} = require("../srv/compression");

function httpRequest(port, reqPath, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
        res.on("error", reject);
      }
    );
    req.on("error", reject);
    req.end();
  });
}

function buildRealisticStampboxesODataPayload(count = 222) {
  const regions = [
    "Oberharz",
    "Mittelharz",
    "Unterharz",
    "Suedharz",
    "Brockengebiet",
    "Bodetal",
  ];
  const value = [];
  for (let i = 1; i <= count; i += 1) {
    const number = String(i).padStart(3, "0");
    value.push({
      ID: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      number,
      name: `Stempelstelle ${number} - Aussichtspunkt Harz ${i}`,
      description:
        "Beliebte Stempelstelle der Harzer Wandernadel am gut ausgeschilderten Wanderweg mit Blick ueber das Tal und Rastbank in der Naehe.",
      latitude: Number((51.6 + (i % 40) * 0.0085).toFixed(6)),
      longitude: Number((10.4 + (i % 50) * 0.0125).toFixed(6)),
      elevation: 320 + ((i * 17) % 820),
      region: regions[i % regions.length],
      image: `/odata/v4/public/Stampboxes(00000000-0000-4000-8000-${String(i).padStart(12, "0")})/image`,
      heroImageUrl: `https://example.invalid/stamps/${number}.webp`,
      isStamped: i % 3 === 0,
      hasVisited: i % 3 === 0,
      hasNote: i % 7 === 0,
      nearestParkingDistanceMeters: 850 + (i % 12) * 250,
      validFrom: "2020-01-01",
      validTo: null,
      createdAt: "2024-03-15T10:00:00.000Z",
      modifiedAt: "2026-04-01T14:30:00.000Z",
    });
  }

  return {
    "@odata.context": "$metadata#Stampboxes",
    value,
  };
}

describe("parseAcceptEncoding", () => {
  test("prefers br > gzip > deflate on equal quality weights", () => {
    assert.equal(parseAcceptEncoding("gzip, deflate, br"), "br");
    assert.equal(parseAcceptEncoding("deflate, gzip"), "gzip");
    assert.equal(parseAcceptEncoding("deflate"), "deflate");
  });

  test("respects q weights and q=0 exclusions", () => {
    assert.equal(parseAcceptEncoding("br;q=0.5, gzip;q=1.0"), "gzip");
    assert.equal(parseAcceptEncoding("br;q=0, gzip;q=0.8, deflate;q=0.5"), "gzip");
    assert.equal(parseAcceptEncoding("br;q=0, gzip;q=0, deflate;q=0"), null);
    assert.equal(parseAcceptEncoding("br;q=0, *;q=0.5"), "gzip");
    assert.equal(parseAcceptEncoding("*"), "br");
    assert.equal(parseAcceptEncoding("identity"), null);
    assert.equal(parseAcceptEncoding(""), null);
    assert.equal(parseAcceptEncoding(undefined), null);
  });
});

describe("isCompressibleContentType", () => {
  test("matches text, JSON, JS, CSS, SVG, XML, CSV, and OData media types", () => {
    assert.equal(isCompressibleContentType("application/json; charset=utf-8"), true);
    assert.equal(
      isCompressibleContentType("application/json; odata.metadata=minimal; charset=utf-8"),
      true
    );
    assert.equal(isCompressibleContentType("text/html; charset=utf-8"), true);
    assert.equal(isCompressibleContentType("text/css"), true);
    assert.equal(isCompressibleContentType("text/csv; charset=utf-8"), true);
    assert.equal(isCompressibleContentType("application/javascript"), true);
    assert.equal(isCompressibleContentType("image/svg+xml"), true);
    assert.equal(isCompressibleContentType("application/xml"), true);
    assert.equal(isCompressibleContentType("application/manifest+json"), true);
  });

  test("skips already-compressed binary media types", () => {
    for (const type of [
      "image/webp",
      "image/jpeg",
      "image/png",
      "image/avif",
      "image/gif",
      "font/woff2",
      "application/gzip",
      "application/zip",
      "application/octet-stream",
      "video/mp4",
      "audio/mpeg",
    ]) {
      assert.equal(isCompressibleContentType(type), false, type);
    }
  });
});

describe("HTTP compression middleware and static Cache-Control", () => {
  let server;
  let port;
  let tempStaticDir;
  const stampboxesPayload = buildRealisticStampboxesODataPayload(222);
  const stampboxesJson = JSON.stringify(stampboxesPayload);

  before(async () => {
    tempStaticDir = fs.mkdtempSync(path.join(os.tmpdir(), "hwb-compression-test-"));
    fs.mkdirSync(path.join(tempStaticDir, "_expo", "static", "js", "web"), { recursive: true });
    fs.mkdirSync(path.join(tempStaticDir, "assets", "icons"), { recursive: true });

    fs.writeFileSync(
      path.join(tempStaticDir, "index.html"),
      `<!doctype html><html><body>${"<p>Harzer Wander Buddy</p>".repeat(80)}</body></html>`
    );
    fs.writeFileSync(
      path.join(tempStaticDir, "_expo", "static", "js", "web", "entry-deadbeef.js"),
      `export const stamps = ${JSON.stringify(stampboxesPayload.value.slice(0, 20))};\n`
    );
    fs.writeFileSync(
      path.join(tempStaticDir, "assets", "icons", "pin-123456.svg"),
      `<svg xmlns="http://www.w3.org/2000/svg">${"<circle cx='10' cy='10' r='5'/>".repeat(80)}</svg>`
    );

    const app = express();
    app.set("etag", "strong");
    app.use(createCompressionMiddleware());

    app.get("/odata/v4/public/Stampboxes", (_req, res) => {
      res.setHeader("Vary", "Origin");
      res.setHeader("Content-Type", "application/json; odata.metadata=minimal; charset=utf-8");
      res.setHeader("ETag", '"stampboxes-v1"');
      res.send(stampboxesJson);
    });

    app.get("/weak-etag", (_req, res) => {
      res.setHeader("ETag", 'W/"already-weak"');
      res.type("text/plain").send("Harzer Wander Buddy ".repeat(120));
    });

    app.get("/small", (_req, res) => {
      res.type("application/json").send(JSON.stringify({ ok: true }));
    });

    app.get("/small-with-length", (_req, res) => {
      const buf = Buffer.from("short text payload");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Content-Length", String(buf.length));
      res.write(buf);
      res.end();
    });

    app.get("/image.webp", (_req, res) => {
      res.setHeader("Content-Type", "image/webp");
      res.send(Buffer.alloc(4096, 0xab));
    });

    app.get("/no-transform", (_req, res) => {
      res.setHeader("Cache-Control", "public, no-transform, max-age=60");
      res.type("text/plain").send("x".repeat(4096));
    });

    app.get("/pre-encoded", (_req, res) => {
      const gz = zlib.gzipSync("pre-encoded ".repeat(200));
      res.setHeader("Content-Type", "text/plain");
      res.setHeader("Content-Encoding", "gzip");
      res.send(gz);
    });

    app.get("/no-content", (_req, res) => {
      res.status(204).end();
    });

    app.get("/not-modified", (_req, res) => {
      res.status(304).end();
    });

    app.get("/streamed", (_req, res) => {
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        ETag: '"csv-stream"',
      });
      res.flushHeaders();
      for (let i = 0; i < 60; i += 1) {
        res.write(`"${i}","Stempelstelle ${i}","Harzer Wandernadel"\n`);
      }
      res.end();
    });

    app.use(
      "/app/rnweb",
      express.static(tempStaticDir, {
        extensions: ["html"],
        setHeaders: createStaticCacheHeaders(tempStaticDir),
      })
    );

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        port = server.address().port;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (tempStaticDir) {
      fs.rmSync(tempStaticDir, { recursive: true, force: true });
    }
  });

  test("negotiates br, gzip, deflate, and identity on realistic Stampboxes OData JSON", async () => {
    const rawRes = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      headers: { "Accept-Encoding": "identity" },
    });
    assert.equal(rawRes.statusCode, 200);
    assert.equal(rawRes.headers["content-encoding"], undefined);
    assert.equal(rawRes.headers.etag, '"stampboxes-v1"');
    assert.match(rawRes.headers.vary, /Origin/i);
    assert.match(rawRes.headers.vary, /Accept-Encoding/i);
    assert.equal(rawRes.body.toString("utf8"), stampboxesJson);

    const brRes = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      headers: { "Accept-Encoding": "gzip, deflate, br" },
    });
    assert.equal(brRes.statusCode, 200);
    assert.equal(brRes.headers["content-encoding"], "br");
    assert.equal(brRes.headers["content-length"], undefined);
    assert.equal(brRes.headers.etag, 'W/"stampboxes-v1"');
    assert.match(brRes.headers.vary, /Accept-Encoding/i);
    assert.equal(zlib.brotliDecompressSync(brRes.body).toString("utf8"), stampboxesJson);

    const gzRes = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      headers: { "Accept-Encoding": "gzip, deflate" },
    });
    assert.equal(gzRes.statusCode, 200);
    assert.equal(gzRes.headers["content-encoding"], "gzip");
    assert.equal(gzRes.headers["content-length"], undefined);
    assert.equal(gzRes.headers.etag, 'W/"stampboxes-v1"');
    assert.equal(zlib.gunzipSync(gzRes.body).toString("utf8"), stampboxesJson);

    const defRes = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      headers: { "Accept-Encoding": "deflate" },
    });
    assert.equal(defRes.statusCode, 200);
    assert.equal(defRes.headers["content-encoding"], "deflate");
    assert.equal(zlib.inflateSync(defRes.body).toString("utf8"), stampboxesJson);

    const rawBytes = rawRes.body.length;
    const brBytes = brRes.body.length;
    const gzBytes = gzRes.body.length;
    const brReductionPct = ((1 - brBytes / rawBytes) * 100).toFixed(1);
    const gzReductionPct = ((1 - gzBytes / rawBytes) * 100).toFixed(1);

    console.log(
      `[compression-benchmark] Stampboxes OData JSON (222 items): raw=${rawBytes} B, gzip=${gzBytes} B (-${gzReductionPct}%), br=${brBytes} B (-${brReductionPct}%)`
    );

    assert.ok(brBytes < rawBytes * 0.5, `Expected >=50% reduction with br (${brBytes} vs ${rawBytes})`);
    assert.ok(gzBytes < rawBytes * 0.5, `Expected >=50% reduction with gzip (${gzBytes} vs ${rawBytes})`);
  });

  test("respects q=0 exclusions and q weights over HTTP", async () => {
    const excludeBr = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      headers: { "Accept-Encoding": "br;q=0, gzip;q=0.7" },
    });
    assert.equal(excludeBr.headers["content-encoding"], "gzip");
    assert.equal(zlib.gunzipSync(excludeBr.body).toString("utf8"), stampboxesJson);

    const preferGzip = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      headers: { "Accept-Encoding": "br;q=0.4, gzip;q=0.9" },
    });
    assert.equal(preferGzip.headers["content-encoding"], "gzip");

    const excludeAll = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      headers: { "Accept-Encoding": "br;q=0, gzip;q=0, deflate;q=0" },
    });
    assert.equal(excludeAll.headers["content-encoding"], undefined);
    assert.equal(excludeAll.body.toString("utf8"), stampboxesJson);
  });

  test("does not double-weaken an already-weak ETag", async () => {
    const res = await httpRequest(port, "/weak-etag", {
      headers: { "Accept-Encoding": "br" },
    });
    assert.equal(res.headers["content-encoding"], "br");
    assert.equal(res.headers.etag, 'W/"already-weak"');
  });

  test("skips small payloads, image/webp, HEAD, 204, 304, no-transform, and pre-encoded responses", async () => {
    const small = await httpRequest(port, "/small", {
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(small.headers["content-encoding"], undefined);
    assert.match(small.headers.vary, /Accept-Encoding/i);
    assert.equal(small.body.toString("utf8"), '{"ok":true}');

    const smallWithLen = await httpRequest(port, "/small-with-length", {
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(smallWithLen.headers["content-encoding"], undefined);
    assert.equal(smallWithLen.body.toString("utf8"), "short text payload");

    const webp = await httpRequest(port, "/image.webp", {
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(webp.headers["content-encoding"], undefined);
    assert.equal(webp.headers.vary, undefined);
    assert.equal(webp.body.length, 4096);

    const head = await httpRequest(port, "/odata/v4/public/Stampboxes", {
      method: "HEAD",
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(head.statusCode, 200);
    assert.equal(head.headers["content-encoding"], undefined);
    assert.equal(head.body.length, 0);

    const noTransform = await httpRequest(port, "/no-transform", {
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(noTransform.headers["content-encoding"], undefined);
    assert.equal(noTransform.body.length, 4096);

    const preEncoded = await httpRequest(port, "/pre-encoded", {
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(preEncoded.headers["content-encoding"], "gzip");
    assert.equal(zlib.gunzipSync(preEncoded.body).toString("utf8"), "pre-encoded ".repeat(200));

    const noContent = await httpRequest(port, "/no-content", {
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(noContent.statusCode, 204);
    assert.equal(noContent.headers["content-encoding"], undefined);

    const notModified = await httpRequest(port, "/not-modified", {
      headers: { "Accept-Encoding": "br, gzip" },
    });
    assert.equal(notModified.statusCode, 304);
    assert.equal(notModified.headers["content-encoding"], undefined);
  });

  test("handles writeHead, flushHeaders, and multi-chunk streaming responses", async () => {
    const res = await httpRequest(port, "/streamed", {
      headers: { "Accept-Encoding": "br" },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["content-encoding"], "br");
    assert.equal(res.headers.etag, 'W/"csv-stream"');
    assert.match(res.headers.vary, /Accept-Encoding/i);

    const decoded = zlib.brotliDecompressSync(res.body).toString("utf8");
    const lines = decoded.trim().split("\n");
    assert.equal(lines.length, 60);
    assert.equal(lines[0], '"0","Stempelstelle 0","Harzer Wandernadel"');
    assert.equal(lines[59], '"59","Stempelstelle 59","Harzer Wandernadel"');
  });

  test("applies immutable Cache-Control to hashed static assets and no-cache to HTML", async () => {
    const htmlRes = await httpRequest(port, "/app/rnweb/index.html", {
      headers: { "Accept-Encoding": "br" },
    });
    assert.equal(htmlRes.statusCode, 200);
    assert.equal(htmlRes.headers["cache-control"], "no-cache");
    assert.equal(htmlRes.headers["content-encoding"], "br");
    assert.match(zlib.brotliDecompressSync(htmlRes.body).toString("utf8"), /Harzer Wander Buddy/);

    const jsRes = await httpRequest(port, "/app/rnweb/_expo/static/js/web/entry-deadbeef.js", {
      headers: { "Accept-Encoding": "br" },
    });
    assert.equal(jsRes.statusCode, 200);
    assert.equal(jsRes.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(jsRes.headers["content-encoding"], "br");
    assert.match(zlib.brotliDecompressSync(jsRes.body).toString("utf8"), /export const stamps/);

    const assetRes = await httpRequest(port, "/app/rnweb/assets/icons/pin-123456.svg", {
      headers: { "Accept-Encoding": "gzip" },
    });
    assert.equal(assetRes.statusCode, 200);
    assert.equal(assetRes.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(assetRes.headers["content-encoding"], "gzip");
    assert.match(zlib.gunzipSync(assetRes.body).toString("utf8"), /<svg/);
  });
});

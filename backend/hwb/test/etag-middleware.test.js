const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { test } = require("node:test");
const express = require("express");
process.env.CDS_ENV = "dev-basic";
const cds = require("@sap/cds/lib");

const {
  createEtagMiddleware,
  computeWeakEtag,
  matchesIfNoneMatch,
  isCacheableContentType,
  hasNoStore,
} = require("../srv/etag-middleware");

const server = cds.test("serve", "all", "--in-memory").in(path.resolve(__dirname, ".."));

async function startTestApp(setupRoutes) {
  const app = express();
  app.disable("etag");
  setupRoutes(app);

  const httpServer = http.createServer(app);
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const { port } = httpServer.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => httpServer.close(resolve)),
  };
}

test("matchesIfNoneMatch supports weak/strong comparison, lists, and wildcard", () => {
  const etag = computeWeakEtag(Buffer.from('{"ok":true}'));
  const strong = etag.slice(2); // "..."

  assert.match(etag, /^W\/"[0-9a-f]{16}"$/);
  assert.equal(matchesIfNoneMatch(etag, etag), true);
  assert.equal(matchesIfNoneMatch(strong, etag), true);
  assert.equal(matchesIfNoneMatch(`"other", ${etag}, "another"`, etag), true);
  assert.equal(matchesIfNoneMatch(`"other", ${strong}`, etag), true);
  assert.equal(matchesIfNoneMatch("*", etag), true);
  assert.equal(matchesIfNoneMatch('W/"0000000000000000"', etag), false);
  assert.equal(matchesIfNoneMatch("", etag), false);
  assert.equal(matchesIfNoneMatch(undefined, etag), false);
});

test("content-type and no-store helpers classify responses accurately", () => {
  assert.equal(isCacheableContentType("application/json; charset=utf-8"), true);
  assert.equal(
    isCacheableContentType("application/json;odata.metadata=minimal;IEEE754Compatible=true"),
    true
  );
  assert.equal(isCacheableContentType("application/xml"), true);
  assert.equal(isCacheableContentType("text/plain; charset=utf-8"), true);
  assert.equal(isCacheableContentType("image/png"), false);
  assert.equal(isCacheableContentType("application/octet-stream"), false);
  assert.equal(isCacheableContentType(undefined), false);

  assert.equal(hasNoStore("no-store"), true);
  assert.equal(hasNoStore("private, NO-STORE, max-age=0"), true);
  assert.equal(hasNoStore("private, no-cache"), false);
  assert.equal(hasNoStore(undefined), false);
});

test("etag middleware handles 200/304, weak/strong matching, no-store, binary, and non-GET bypass", async () => {
  const appServer = await startTestApp((app) => {
    app.use("/api", createEtagMiddleware({ cacheControl: "private, no-cache" }));
    app.use(
      "/public",
      createEtagMiddleware({
        cacheControl: "public, max-age=60, stale-while-revalidate=300",
      })
    );

    app.get("/api/items", (_req, res) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ value: [{ id: 1, name: "Brocken" }] }));
    });

    app.post("/api/items", (_req, res) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ created: true }));
    });

    app.get("/public/no-store", (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ announcement: "live" }));
    });

    app.get("/public/image", (_req, res) => {
      res.setHeader("Content-Type", "image/png");
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    });

    app.get("/api/preset-etag", (_req, res) => {
      res.setHeader("ETag", '"custom-etag"');
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true }));
    });

    app.get("/api/error", (_req, res) => {
      res.status(404).setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "not found" }));
    });
  });

  try {
    // 1. Initial GET returns 200 with ETag and Cache-Control
    const first = await fetch(`${appServer.url}/api/items`);
    assert.equal(first.status, 200);
    const etag = first.headers.get("etag");
    assert.match(etag, /^W\/"[0-9a-f]{16}"$/);
    assert.equal(first.headers.get("cache-control"), "private, no-cache");
    const body = await first.text();
    assert.ok(body.length > 0);

    // 2. Repeat GET with matching weak ETag returns 304 and 0 body bytes
    const second = await fetch(`${appServer.url}/api/items`, {
      headers: { "If-None-Match": etag },
    });
    assert.equal(second.status, 304);
    assert.equal(second.headers.get("etag"), etag);
    const secondBuf = Buffer.from(await second.arrayBuffer());
    assert.equal(secondBuf.byteLength, 0);

    // 3. Repeat GET with strong form of same ETag also returns 304 (RFC 9110 weak comparison)
    const strongTag = etag.slice(2);
    const third = await fetch(`${appServer.url}/api/items`, {
      headers: { "If-None-Match": `"stale", ${strongTag}` },
    });
    assert.equal(third.status, 304);
    assert.equal((await third.arrayBuffer()).byteLength, 0);

    // 4. Repeat GET with wildcard * returns 304
    const wildcard = await fetch(`${appServer.url}/api/items`, {
      headers: { "If-None-Match": "*" },
    });
    assert.equal(wildcard.status, 304);
    assert.equal((await wildcard.arrayBuffer()).byteLength, 0);

    // 5. Repeat GET with mismatched ETag returns 200 with full body
    const miss = await fetch(`${appServer.url}/api/items`, {
      headers: { "If-None-Match": 'W/"ffffffffffffffff"' },
    });
    assert.equal(miss.status, 200);
    assert.equal(await miss.text(), body);

    // 6. Cache-Control: no-store bypasses ETag completely
    const noStoreRes = await fetch(`${appServer.url}/public/no-store`);
    assert.equal(noStoreRes.status, 200);
    assert.equal(noStoreRes.headers.get("cache-control"), "no-store");
    assert.equal(noStoreRes.headers.get("etag"), null);
    await noStoreRes.arrayBuffer();

    // 7. Binary image/* bypasses ETag
    const imgRes = await fetch(`${appServer.url}/public/image`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get("etag"), null);
    assert.equal((await imgRes.arrayBuffer()).byteLength, 4);

    // 8. Existing ETag is preserved untouched
    const presetRes = await fetch(`${appServer.url}/api/preset-etag`);
    assert.equal(presetRes.status, 200);
    assert.equal(presetRes.headers.get("etag"), '"custom-etag"');
    await presetRes.arrayBuffer();

    // 9. Non-200 responses bypass ETag
    const errRes = await fetch(`${appServer.url}/api/error`);
    assert.equal(errRes.status, 404);
    assert.equal(errRes.headers.get("etag"), null);
    await errRes.arrayBuffer();

    // 10. Non-GET requests bypass ETag
    const postRes = await fetch(`${appServer.url}/api/items`, { method: "POST" });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.headers.get("etag"), null);
    await postRes.arrayBuffer();
  } finally {
    await appServer.close();
  }
});

test("CAP OData endpoints emit ETag, honor If-None-Match 304, expose ETag via CORS, and bypass AppAnnouncements", async () => {
  // Public OData GET -> 200 + ETag + public Cache-Control + CORS Access-Control-Expose-Headers
  const pubFirst = await fetch(`${server.url}/odata/v4/public/Stampboxes?$top=5`, {
    headers: {
      Origin: "http://localhost:8081",
      Accept: "application/json",
    },
  });
  assert.equal(pubFirst.status, 200);
  const pubEtag = pubFirst.headers.get("etag");
  assert.match(pubEtag, /^W\/"[0-9a-f]{16}"$/);
  assert.equal(
    pubFirst.headers.get("cache-control"),
    "public, max-age=60, stale-while-revalidate=300"
  );
  assert.match(pubFirst.headers.get("access-control-expose-headers") || "", /\bETag\b/i);
  const pubBodyBytes = (await pubFirst.arrayBuffer()).byteLength;
  assert.ok(pubBodyBytes > 0);

  // Repeat public OData GET with If-None-Match -> 304 with 0 bytes
  const pubSecond = await fetch(`${server.url}/odata/v4/public/Stampboxes?$top=5`, {
    headers: {
      Origin: "http://localhost:8081",
      Accept: "application/json",
      "If-None-Match": pubEtag,
    },
  });
  assert.equal(pubSecond.status, 304);
  assert.equal(pubSecond.headers.get("etag"), pubEtag);
  assert.equal((await pubSecond.arrayBuffer()).byteLength, 0);

  // AppAnnouncements sets Cache-Control: no-store -> must bypass ETag
  const announcementRes = await fetch(`${server.url}/odata/v4/public/AppAnnouncements?$top=1`, {
    headers: { Accept: "application/json" },
  });
  assert.equal(announcementRes.status, 200);
  assert.equal(announcementRes.headers.get("cache-control"), "no-store");
  assert.equal(announcementRes.headers.get("etag"), null);
  await announcementRes.arrayBuffer();

  // Authenticated OData GET -> 200 + ETag + private, no-cache -> repeat 304
  const authHeader = `Basic ${Buffer.from("user1@hwb.de:user1@hwb.deA").toString("base64")}`;
  const apiFirst = await fetch(`${server.url}/odata/v4/api/Stampboxes?$top=5`, {
    headers: {
      Authorization: authHeader,
      Accept: "application/json",
    },
  });
  assert.equal(apiFirst.status, 200);
  const apiEtag = apiFirst.headers.get("etag");
  assert.match(apiEtag, /^W\/"[0-9a-f]{16}"$/);
  assert.equal(apiFirst.headers.get("cache-control"), "private, no-cache");
  const apiBodyBytes = (await apiFirst.arrayBuffer()).byteLength;
  assert.ok(apiBodyBytes > 0);

  const apiSecond = await fetch(`${server.url}/odata/v4/api/Stampboxes?$top=5`, {
    headers: {
      Authorization: authHeader,
      Accept: "application/json",
      "If-None-Match": apiEtag,
    },
  });
  assert.equal(apiSecond.status, 304);
  assert.equal(apiSecond.headers.get("etag"), apiEtag);
  assert.equal((await apiSecond.arrayBuffer()).byteLength, 0);
});

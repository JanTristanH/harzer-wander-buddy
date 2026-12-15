const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { before, test } = require("node:test");
const { brotliDecompressSync } = require("node:zlib");
const express = require("express");

process.env.CDS_ENV = "dev-basic";
const cds = require("@sap/cds/lib");

const { createEtagMiddleware, computeWeakEtag } = require("../srv/etag-middleware");
const {
  createOdataCompactMiddleware,
  parsePreferHeader,
  hasMetadataNone,
  compactJsonValue,
} = require("../srv/odata-compact-middleware");

const server = cds.test("serve", "all", "--in-memory").in(path.resolve(__dirname, ".."));
const AUTH_HEADER = `Basic ${Buffer.from("user1@hwb.de:user1@hwb.deA").toString("base64")}`;

function requestRaw(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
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
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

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

let db;
const STAMP_VISITED_ID = randomUUID();
const STAMP_SMALL_ID = randomUUID();

before(async () => {
  await server;
  db = await cds.connect.to("db");

  await db.run(
    INSERT.into("hwb.db.ExternalUsers").entries([
      {
        ID: "user1@hwb.de",
        name: "Wanderer One",
        picture: "https://example.test/u1.png",
        onboardingCompleted: true,
        contentRestricted: false,
      },
      {
        ID: "other@hwb.de",
        name: "Other Hiker",
        picture: "https://example.test/u2.png",
        onboardingCompleted: false,
        contentRestricted: false,
      },
    ])
  );

  await db.run(
    INSERT.into("hwb.db.Stampboxes").entries([
      {
        ID: STAMP_VISITED_ID,
        number: "901",
        name: "Compact Test Brocken",
        description: null,
        heroImageUrl: null,
        imageCaption: null,
        latitude: 51.7991,
        longitude: 10.6156,
        validFrom: "2020-01-01T00:00:00Z",
        validTo: "2099-01-01T00:00:00Z",
      },
      {
        ID: STAMP_SMALL_ID,
        number: "902",
        name: "Small Payload Stamp",
        description: "Harzer Wander Buddy compact compression test payload ".repeat(6),
        latitude: 51.8,
        longitude: 10.62,
        validFrom: "2020-01-01T00:00:00Z",
        validTo: "2099-01-01T00:00:00Z",
      },
    ])
  );

  await db.run(
    INSERT.into("hwb.db.Stampings").entries({
      ID: randomUUID(),
      stamp_ID: STAMP_VISITED_ID,
      createdBy: "user1@hwb.de",
    })
  );

  await db.run(
    INSERT.into("hwb.db.StampNotes").entries([
      {
        ID: randomUUID(),
        stamp_ID: STAMP_VISITED_ID,
        note: "My private note",
        createdBy: "user1@hwb.de",
      },
      {
        ID: randomUUID(),
        stamp_ID: STAMP_VISITED_ID,
        note: "Someone else's secret note",
        createdBy: "other@hwb.de",
      },
    ])
  );
});

test("header parsers and recursive JSON compaction handle OData 4.0/4.01 edge cases", () => {
  assert.deepEqual(parsePreferHeader("omit-values=nulls"), {
    omitNulls: true,
    returnMinimal: false,
  });
  assert.deepEqual(parsePreferHeader('RETURN=MINIMAL, OMIT-VALUES="nulls"; foo=bar'), {
    omitNulls: true,
    returnMinimal: true,
  });
  assert.deepEqual(parsePreferHeader("x-omit-values=nulls, omit-values=nulls-extra"), {
    omitNulls: false,
    returnMinimal: false,
  });
  assert.deepEqual(parsePreferHeader(undefined), {
    omitNulls: false,
    returnMinimal: false,
  });

  assert.equal(hasMetadataNone("application/json;odata.metadata=none"), true);
  assert.equal(
    hasMetadataNone("text/plain;q=0.5, APPLICATION/JSON; ODATA.METADATA=NONE; IEEE754Compatible=true"),
    true
  );
  assert.equal(hasMetadataNone("application/json;odata.metadata=none;q=0"), false);
  assert.equal(hasMetadataNone("application/json;odata.metadata=minimal"), false);
  assert.equal(hasMetadataNone("text/html;odata.metadata=none"), false);

  const sample = {
    "@odata.context": "$metadata#Stampboxes",
    "@odata.count": 2,
    "@odata.nextLink": "Stampboxes?$skip=2",
    "@odata.etag": 'W/"1"',
    value: [
      {
        "@odata.type": "#api.Stampboxes",
        "@odata.id": "Stampboxes(1)",
        "@odata.editLink": "Stampboxes(1)",
        "@odata.readLink": "Stampboxes(1)",
        ID: "1",
        nullable: null,
        flag: false,
        zero: 0,
        empty: "",
        emptyArr: [],
        emptyObj: {},
        arrWithNulls: [1, null, "two", { keep: 0, drop: null }],
      },
    ],
  };

  assert.deepEqual(compactJsonValue(sample, { omitNulls: true, metadataNone: false }), {
    "@odata.context": "$metadata#Stampboxes",
    "@odata.count": 2,
    "@odata.nextLink": "Stampboxes?$skip=2",
    "@odata.etag": 'W/"1"',
    value: [
      {
        "@odata.type": "#api.Stampboxes",
        "@odata.id": "Stampboxes(1)",
        "@odata.editLink": "Stampboxes(1)",
        "@odata.readLink": "Stampboxes(1)",
        ID: "1",
        flag: false,
        zero: 0,
        empty: "",
        emptyArr: [],
        emptyObj: {},
        arrWithNulls: [1, null, "two", { keep: 0 }],
      },
    ],
  });

  assert.deepEqual(compactJsonValue(sample, { omitNulls: true, metadataNone: true }), {
    "@odata.count": 2,
    "@odata.nextLink": "Stampboxes?$skip=2",
    value: [
      {
        ID: "1",
        flag: false,
        zero: 0,
        empty: "",
        emptyArr: [],
        emptyObj: {},
        arrWithNulls: [1, null, "two", { keep: 0 }],
      },
    ],
  });
});

test("middleware wrapping order computes ETag on compacted body and enforces safety guards", async () => {
  const payload = {
    "@odata.context": "$metadata#Items",
    "@odata.count": 1,
    value: [{ id: 1, empty: "", zero: 0, flag: false, dropMe: null, list: [null, 2] }],
  };
  const appServer = await startTestApp((app) => {
    app.use(
      "/odata",
      createEtagMiddleware({ cacheControl: "private, no-cache" }),
      createOdataCompactMiddleware({ maxBufferBytes: 192 })
    );

    app.get("/odata/items", (_req, res) => {
      res.setHeader("Content-Type", "application/json;odata.metadata=minimal;charset=utf-8");
      res.setHeader("Preference-Applied", "odata.maxpagesize=50");
      res.end(JSON.stringify(payload));
    });

    app.get("/odata/malformed", (_req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end("{not-json");
    });

    app.get("/odata/oversized", (_req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ pad: "x".repeat(200), drop: null }));
    });

    app.get("/odata/plain", (_req, res) => {
      res.setHeader("Content-Type", "text/plain");
      res.end('{"drop":null}');
    });

    app.post("/odata/create", (_req, res) => {
      res.setHeader("Location", "/odata/create(42)");
      res.status(201).json({ id: 42, extra: null });
    });

    app.post("/odata/create-no-id", (_req, res) => {
      res.status(201).json({ id: 42, extra: null });
    });

    app.patch("/odata/update", (_req, res) => {
      res.status(200).json({ id: 42, updated: true });
    });

    app.put("/odata/replace", (_req, res) => {
      res.status(200).json({ id: 42, replaced: true });
    });

    app.post("/odata/fail", (_req, res) => {
      res.status(400).json({ error: { code: "400", message: "bad input", detail: null } });
    });
  });

  try {
    // Baseline without Prefer or metadata=none
    const full = await fetch(`${appServer.url}/odata/items`);
    assert.equal(full.status, 200);
    const fullText = await full.text();
    const fullEtag = full.headers.get("etag");
    assert.match(full.headers.get("vary") || "", /\bPrefer\b/i);

    // Compacted with both Prefer: omit-values=nulls and Accept: odata.metadata=none
    const compact = await fetch(`${appServer.url}/odata/items`, {
      headers: {
        Prefer: "omit-values=nulls",
        Accept: "application/json;odata.metadata=none",
      },
    });
    assert.equal(compact.status, 200);
    const compactText = await compact.text();
    const compactEtag = compact.headers.get("etag");
    assert.notEqual(compactEtag, fullEtag);
    assert.equal(compactEtag, computeWeakEtag(Buffer.from(compactText, "utf8")));
    assert.equal(compact.headers.get("preference-applied"), "odata.maxpagesize=50, omit-values=nulls");
    assert.match(compact.headers.get("content-type") || "", /odata\.metadata=none/i);
    assert.match(compact.headers.get("vary") || "", /\bPrefer\b/i);
    assert.match(compact.headers.get("vary") || "", /\bAccept\b/i);
    assert.deepEqual(JSON.parse(compactText), {
      "@odata.count": 1,
      value: [{ id: 1, empty: "", zero: 0, flag: false, list: [null, 2] }],
    });
    assert.ok(compactText.length < fullText.length);

    // Conditional GET with compacted ETag -> 304 Not Modified
    const notModified = await fetch(`${appServer.url}/odata/items`, {
      headers: {
        Prefer: "omit-values=nulls",
        Accept: "application/json;odata.metadata=none",
        "If-None-Match": compactEtag,
      },
    });
    assert.equal(notModified.status, 304);
    assert.equal(notModified.headers.get("etag"), compactEtag);
    assert.match(notModified.headers.get("vary") || "", /\bPrefer\b/i);
    assert.equal((await notModified.arrayBuffer()).byteLength, 0);

    // HEAD bypasses JSON parsing
    const headRes = await fetch(`${appServer.url}/odata/items`, {
      method: "HEAD",
      headers: { Prefer: "omit-values=nulls" },
    });
    assert.equal(headRes.status, 200);
    assert.match(headRes.headers.get("vary") || "", /\bPrefer\b/i);

    // Malformed JSON falls back unmodified without Preference-Applied
    const malformed = await fetch(`${appServer.url}/odata/malformed`, {
      headers: { Prefer: "omit-values=nulls" },
    });
    assert.equal(malformed.status, 200);
    assert.equal(await malformed.text(), "{not-json");
    assert.equal(malformed.headers.get("preference-applied"), null);

    // Oversized JSON (> maxBufferBytes) falls back unmodified
    const oversized = await fetch(`${appServer.url}/odata/oversized`, {
      headers: { Prefer: "omit-values=nulls" },
    });
    assert.equal(oversized.status, 200);
    const oversizedJson = await oversized.json();
    assert.equal(oversizedJson.drop, null);

    // Non-JSON passes through unmodified
    const plain = await fetch(`${appServer.url}/odata/plain`, {
      headers: { Prefer: "omit-values=nulls" },
    });
    assert.equal(plain.status, 200);
    assert.equal(await plain.text(), '{"drop":null}');

    // Prefer: return=minimal converts eligible 200/201 POST/PATCH/PUT to 204 No Content
    for (const [method, endpoint] of [
      ["POST", "/odata/create"],
      ["PATCH", "/odata/update"],
      ["PUT", "/odata/replace"],
    ]) {
      const res = await fetch(`${appServer.url}${endpoint}`, {
        method,
        headers: { Prefer: "return=minimal" },
      });
      assert.equal(res.status, 204, `${method} ${endpoint}`);
      assert.equal(res.headers.get("preference-applied"), "return=minimal");
      assert.equal(res.headers.get("content-type"), null);
      if (method === "POST") {
        assert.equal(res.headers.get("odata-entityid"), "/odata/create(42)");
      }
      assert.equal((await res.arrayBuffer()).byteLength, 0);
    }

    // POST 201 without Location/OData-EntityId is not stripped to 204 by middleware
    const noEntityIdRes = await fetch(`${appServer.url}/odata/create-no-id`, {
      method: "POST",
      headers: { Prefer: "return=minimal" },
    });
    assert.equal(noEntityIdRes.status, 201);
    assert.equal((await noEntityIdRes.json()).id, 42);

    // Prefer: return=minimal leaves 4xx error responses untouched
    const failRes = await fetch(`${appServer.url}/odata/fail`, {
      method: "POST",
      headers: { Prefer: "return=minimal" },
    });
    assert.equal(failRes.status, 400);
    assert.equal(failRes.headers.get("preference-applied"), null);
    assert.equal((await failRes.json()).error.message, "bad input");
  } finally {
    await appServer.close();
  }
});

test("CAP OData endpoints apply omit-values=nulls, odata.metadata=none, ETag 304, and Brotli together", async () => {
  const url = `${server.url}/odata/v4/public/Stampboxes?$count=true&$filter=${encodeURIComponent(
    `ID eq ${STAMP_VISITED_ID}`
  )}`;

  const fullRes = await requestRaw(url, {
    headers: {
      Origin: "http://localhost:8081",
      Accept: "application/json",
      "Accept-Encoding": "identity",
    },
  });
  assert.equal(fullRes.status, 200, fullRes.body.toString());
  const fullJson = JSON.parse(fullRes.body.toString("utf8"));
  assert.ok("@odata.context" in fullJson);
  assert.equal(fullJson.value[0].description, null);
  assert.match(fullRes.headers.vary || "", /\bPrefer\b/i);

  const compactRes = await requestRaw(url, {
    headers: {
      Origin: "http://localhost:8081",
      Accept: "application/json;odata.metadata=none",
      Prefer: "omit-values=nulls",
      "Accept-Encoding": "identity",
    },
  });
  assert.equal(compactRes.status, 200, compactRes.body.toString());
  const compactJson = JSON.parse(compactRes.body.toString("utf8"));
  assert.equal("@odata.context" in compactJson, false);
  assert.equal(compactJson["@odata.count"], 1);
  assert.equal("description" in compactJson.value[0], false);
  assert.equal("heroImageUrl" in compactJson.value[0], false);
  assert.equal(compactJson.value[0].hasVisited, false);
  assert.equal(compactJson.value[0].totalGroupStampings, 0);
  assert.match(compactRes.headers["preference-applied"] || "", /\bomit-values=nulls\b/i);
  assert.match(compactRes.headers["access-control-expose-headers"] || "", /\bPreference-Applied\b/i);
  assert.match(compactRes.headers.vary || "", /\bPrefer\b/i);
  assert.match(compactRes.headers.vary || "", /\bAccept\b/i);
  assert.ok(compactRes.body.length < fullRes.body.length);
  assert.notEqual(compactRes.headers.etag, fullRes.headers.etag);

  // Verify Brotli + compacted payload + matching ETag + 304 Not Modified
  const brotliRes = await requestRaw(url, {
    headers: {
      Accept: "application/json;odata.metadata=none",
      Prefer: "omit-values=nulls",
      "Accept-Encoding": "br",
    },
  });
  assert.equal(brotliRes.status, 200);
  assert.equal(brotliRes.headers["content-encoding"], "br");
  assert.equal(brotliRes.headers.etag, compactRes.headers.etag);
  assert.deepEqual(brotliDecompressSync(brotliRes.body), compactRes.body);

  const notModified = await requestRaw(url, {
    headers: {
      Accept: "application/json;odata.metadata=none",
      Prefer: "omit-values=nulls",
      "Accept-Encoding": "br",
      "If-None-Match": compactRes.headers.etag,
    },
  });
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.etag, compactRes.headers.etag);
  assert.equal(notModified.body.length, 0);
});

test("CAP OData mutations honor Prefer: return=minimal and leave 4xx errors intact", async () => {
  const createRes = await fetch(`${server.url}/odata/v4/api/StampNotes`, {
    method: "POST",
    headers: {
      Authorization: AUTH_HEADER,
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      stamp_ID: STAMP_SMALL_ID,
      note: "Created via return=minimal",
    }),
  });
  assert.equal(createRes.status, 204);
  assert.match(createRes.headers.get("preference-applied") || "", /\breturn=minimal\b/i);
  assert.equal((await createRes.arrayBuffer()).byteLength, 0);

  const [createdNote] = await db.run(
    SELECT.from("hwb.db.StampNotes").where({
      stamp_ID: STAMP_SMALL_ID,
      createdBy: "user1@hwb.de",
    })
  );
  assert.equal(createdNote?.note, "Created via return=minimal");

  const patchRes = await fetch(`${server.url}/odata/v4/api/StampNotes(${createdNote.ID})`, {
    method: "PATCH",
    headers: {
      Authorization: AUTH_HEADER,
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ note: "Patched via return=minimal" }),
  });
  assert.equal(patchRes.status, 204);
  assert.match(patchRes.headers.get("preference-applied") || "", /\breturn=minimal\b/i);
  assert.equal((await patchRes.arrayBuffer()).byteLength, 0);

  const [updatedNote] = await db.run(
    SELECT.from("hwb.db.StampNotes").where({ ID: createdNote.ID })
  );
  assert.equal(updatedNote?.note, "Patched via return=minimal");

  const badMutation = await fetch(
    `${server.url}/odata/v4/api/StampNotes(${randomUUID()})`,
    {
      method: "PATCH",
      headers: {
        Authorization: AUTH_HEADER,
        "Content-Type": "application/json",
        Accept: "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ note: "Should fail 400" }),
    }
  );
  assert.equal(badMutation.status, 400);
  const errBody = await badMutation.json();
  assert.ok(errBody.error);
});

test("onStampboxesRead respects $select, slims stampedUsers to ID/name/picture, and preserves privacy", async () => {
  const filter = encodeURIComponent(`ID eq ${STAMP_VISITED_ID}`);

  // 1. $select without any synthetic fields omits all 5 synthetic fields and activeNotices
  const minimalRes = await fetch(
    `${server.url}/odata/v4/api/Stampboxes?$select=ID,name&$filter=${filter}`,
    { headers: { Authorization: AUTH_HEADER, Accept: "application/json" } }
  );
  assert.equal(minimalRes.status, 200);
  const minimalBox = (await minimalRes.json()).value[0];
  assert.equal(minimalBox.ID, STAMP_VISITED_ID);
  assert.equal(minimalBox.name, "Compact Test Brocken");
  for (const field of [
    "hasVisited",
    "groupSize",
    "totalGroupStampings",
    "stampedUserIds",
    "stampedUsers",
    "activeNotices",
  ]) {
    assert.equal(field in minimalBox, false, `unselected ${field} should be omitted`);
  }

  // 2. $select with only hasVisited returns hasVisited without stampedUsers/groupSize
  const visitedOnlyRes = await fetch(
    `${server.url}/odata/v4/api/Stampboxes?$select=ID,hasVisited&$filter=${filter}`,
    { headers: { Authorization: AUTH_HEADER, Accept: "application/json" } }
  );
  assert.equal(visitedOnlyRes.status, 200);
  const visitedOnlyBox = (await visitedOnlyRes.json()).value[0];
  assert.equal(visitedOnlyBox.hasVisited, true);
  assert.equal("stampedUsers" in visitedOnlyBox, false);
  assert.equal("groupSize" in visitedOnlyBox, false);
  assert.equal("totalGroupStampings" in visitedOnlyBox, false);
  assert.equal("stampedUserIds" in visitedOnlyBox, false);

  // 3. $select with stampedUsers returns slimmed { ID, name, picture } entries only
  const usersRes = await fetch(
    `${server.url}/odata/v4/api/Stampboxes?$select=ID,stampedUsers&$filter=${filter}`,
    { headers: { Authorization: AUTH_HEADER, Accept: "application/json" } }
  );
  assert.equal(usersRes.status, 200);
  const usersBox = (await usersRes.json()).value[0];
  assert.deepEqual(usersBox.stampedUsers, [
    {
      ID: "user1@hwb.de",
      name: "Wanderer One",
      picture: "https://example.test/u1.png",
    },
  ]);
  assert.deepEqual(Object.keys(usersBox.stampedUsers[0]).sort(), ["ID", "name", "picture"]);

  // 4. Full read without $select preserves all 5 synthetic fields with slimmed stampedUsers
  const fullRes = await fetch(
    `${server.url}/odata/v4/api/Stampboxes?$filter=${filter}`,
    { headers: { Authorization: AUTH_HEADER, Accept: "application/json" } }
  );
  assert.equal(fullRes.status, 200);
  const fullBox = (await fullRes.json()).value[0];
  assert.equal(fullBox.hasVisited, true);
  assert.equal(fullBox.groupSize, 1);
  assert.equal(fullBox.totalGroupStampings, 1);
  assert.deepEqual(fullBox.stampedUserIds, ["user1@hwb.de"]);
  assert.deepEqual(fullBox.stampedUsers, [
    {
      ID: "user1@hwb.de",
      name: "Wanderer One",
      picture: "https://example.test/u1.png",
    },
  ]);

  // 5. Private expansions remain filtered even when no synthetic fields are selected
  const notesRes = await fetch(
    `${server.url}/odata/v4/api/Stampboxes?$select=ID,name&$expand=StampNotes&$filter=${filter}`,
    { headers: { Authorization: AUTH_HEADER, Accept: "application/json" } }
  );
  assert.equal(notesRes.status, 200);
  const notesBox = (await notesRes.json()).value[0];
  assert.equal(notesBox.StampNotes.length, 1);
  assert.equal(notesBox.StampNotes[0].createdBy, "user1@hwb.de");
  assert.equal("stampedUsers" in notesBox, false);
});

test("compression threshold compresses 300B-1000B JSON responses with Brotli", async () => {
  const url = `${server.url}/odata/v4/public/Stampboxes(${STAMP_SMALL_ID})?$select=ID,number,name,description`;
  const identity = await requestRaw(url, {
    headers: { Accept: "application/json", "Accept-Encoding": "identity" },
  });
  assert.equal(identity.status, 200, identity.body.toString());
  assert.ok(
    identity.body.length >= 300 && identity.body.length < 1000,
    `expected 300-999B body, got ${identity.body.length}B`
  );

  const brotli = await requestRaw(url, {
    headers: { Accept: "application/json", "Accept-Encoding": "br" },
  });
  assert.equal(brotli.status, 200);
  assert.equal(brotli.headers["content-encoding"], "br");
  assert.ok(brotli.body.length < identity.body.length);
  assert.deepEqual(brotliDecompressSync(brotli.body), identity.body);
});

test("static asset cache headers cover /app/pbc and hashed /app/rnweb assets", async () => {
  // /app/pbc headers
  const manifestRes = await fetch(`${server.url}/app/pbc/manifest.json`);
  assert.equal(manifestRes.status, 200);
  assert.equal(manifestRes.headers.get("cache-control"), "public, max-age=300");
  await manifestRes.arrayBuffer();

  const iconRes = await fetch(`${server.url}/app/pbc/images/icons/BuddyWithMap.webp`);
  assert.equal(iconRes.status, 200);
  assert.equal(
    iconRes.headers.get("cache-control"),
    "public, max-age=86400, stale-while-revalidate=604800"
  );
  await iconRes.arrayBuffer();

  // /app/rnweb headers (create temporary fixtures and always clean up)
  const rnwebRoot = path.resolve(__dirname, "..", "app", "rnweb");
  const rnwebExisted = fs.existsSync(rnwebRoot);
  const testTag = randomUUID().replace(/-/g, "").slice(0, 12);
  const fixtures = [
    [`cache-test-${testTag}.html`, "<!doctype html><html></html>", "no-cache"],
    [
      `_expo/static/js/web/app-${testTag}0123456789abcdef0123.js`,
      "console.log(1);",
      "public, max-age=31536000, immutable",
    ],
    [
      `_expo/static/css/web-${testTag}abcd.css`,
      "body{margin:0}",
      "public, max-age=31536000, immutable",
    ],
    [
      `_expo/static/fonts/icons-${testTag}0123456789abcdef0123.woff2`,
      "font-bytes",
      "public, max-age=31536000, immutable",
    ],
    [
      `_expo/static/js/web/vendor-${testTag}.chunk.js`,
      "console.log(2);",
      "public, max-age=31536000, immutable",
    ],
    [
      `assets/images/logo-${testTag}.0123456789abcdef.webp`,
      "webp-bytes",
      "public, max-age=31536000, immutable",
    ],
  ];
  const unhashedFixtures = [
    [`_expo/static/js/web/unhashed-z${testTag}.js`, "console.log(3);"],
    [`_expo/static/js/web/unhashed-z${testTag}.chunk.js`, "console.log(4);"],
    [`assets/images/unhashed-${testTag}.png`, "png-bytes"],
  ];

  const createdFiles = [];
  try {
    for (const [relPath, content] of [...fixtures, ...unhashedFixtures]) {
      const absPath = path.join(rnwebRoot, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content);
      createdFiles.push(absPath);
    }

    for (const [relPath, _content, expectedCacheControl] of fixtures) {
      const res = await fetch(`${server.url}/app/rnweb/${relPath}`);
      assert.equal(res.status, 200, relPath);
      assert.equal(res.headers.get("cache-control"), expectedCacheControl, relPath);
      await res.arrayBuffer();
    }

    for (const [relPath] of unhashedFixtures) {
      const res = await fetch(`${server.url}/app/rnweb/${relPath}`);
      assert.equal(res.status, 200, relPath);
      assert.doesNotMatch(res.headers.get("cache-control") || "", /\bimmutable\b/i, relPath);
      await res.arrayBuffer();
    }
  } finally {
    if (!rnwebExisted) {
      fs.rmSync(rnwebRoot, { recursive: true, force: true });
    } else {
      for (const absPath of createdFiles) {
        fs.rmSync(absPath, { force: true });
      }
    }
  }
});

test("POST /$batch with outer Prefer: return=minimal preserves batch envelope and subresponses", async () => {
  const res = await fetch(`${server.url}/odata/v4/public/$batch`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      requests: [
        {
          id: "1",
          method: "GET",
          url: `Stampboxes(${STAMP_SMALL_ID})?$select=ID,name`,
        },
      ],
    }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.responses), "batch responses array should be preserved");
  assert.equal(body.responses.length, 1);
  assert.equal(body.responses[0].status, 200);
  assert.equal(body.responses[0].body.ID, STAMP_SMALL_ID);
});

test("OData metadata negotiation honors $format precedence, Accept q-weights, and sets Content-Type", async () => {
  const baseUrl = `${server.url}/odata/v4/public/Stampboxes(${STAMP_SMALL_ID})?$select=ID,name`;

  // 1. $format=json overrides Accept: application/json;odata.metadata=none
  const formatOverrideRes = await fetch(`${baseUrl}&$format=json`, {
    headers: { Accept: "application/json;odata.metadata=none" },
  });
  assert.equal(formatOverrideRes.status, 200);
  const formatOverrideJson = await formatOverrideRes.json();
  assert.ok("@odata.context" in formatOverrideJson, "$format=json must keep @odata.context");

  // 2. Accept quality weights ranking minimal above none keeps @odata.context
  const weightedRes = await fetch(baseUrl, {
    headers: {
      Accept: "application/json;odata.metadata=minimal;q=0.9, application/json;odata.metadata=none;q=0.5",
    },
  });
  assert.equal(weightedRes.status, 200);
  const weightedJson = await weightedRes.json();
  assert.ok("@odata.context" in weightedJson, "higher-weighted minimal must keep @odata.context");

  // 3. Unmatched vendor +json subtype must not outrank application/json minimal
  const vendorRes = await fetch(baseUrl, {
    headers: {
      Accept:
        "application/vnd.example+json;odata.metadata=none;q=1, application/json;odata.metadata=minimal;q=0.8",
    },
  });
  assert.equal(vendorRes.status, 200);
  const vendorJson = await vendorRes.json();
  assert.ok("@odata.context" in vendorJson, "unmatched vendor +json subtype must keep @odata.context");

  // 4. Specific q=0 exclusion overrides a broader wildcard metadata=none range
  const excludedRes = await fetch(baseUrl, {
    headers: {
      Accept:
        "application/json;odata.metadata=none;q=0, application/*;odata.metadata=none;q=1, application/json;odata.metadata=minimal;q=0.8",
    },
  });
  assert.equal(excludedRes.status, 200);
  const excludedJson = await excludedRes.json();
  assert.ok("@odata.context" in excludedJson, "specific q=0 exclusion must override wildcard");

  // 5. Non-matching media-type parameter (charset=iso-8859-1) neither excludes nor selects UTF-8 metadata=none
  const isoExcludedRes = await fetch(baseUrl, {
    headers: {
      Accept:
        "application/json;odata.metadata=none;charset=iso-8859-1;q=0, application/json;odata.metadata=none;q=1, application/json;odata.metadata=minimal;q=0.8",
    },
  });
  assert.equal(isoExcludedRes.status, 200);
  const isoExcludedJson = await isoExcludedRes.json();
  assert.equal(
    "@odata.context" in isoExcludedJson,
    false,
    "iso-8859-1 exclusion must not apply to UTF-8 representation"
  );

  const isoSelectedRes = await fetch(baseUrl, {
    headers: {
      Accept:
        "application/json;odata.metadata=none;charset=iso-8859-1;q=1, application/json;odata.metadata=minimal;q=0.8",
    },
  });
  assert.equal(isoSelectedRes.status, 200);
  const isoSelectedJson = await isoSelectedRes.json();
  assert.ok(
    "@odata.context" in isoSelectedJson,
    "iso-8859-1 metadata=none range must not match UTF-8 representation"
  );

  // 5c. Post-weight media parameters (charset after q) are still matched against UTF-8
  const postQSelectedRes = await fetch(baseUrl, {
    headers: {
      Accept:
        "application/json;odata.metadata=none;q=1;charset=iso-8859-1, application/json;odata.metadata=minimal;q=0.8",
    },
  });
  assert.equal(postQSelectedRes.status, 200);
  const postQSelectedJson = await postQSelectedRes.json();
  assert.ok(
    "@odata.context" in postQSelectedJson,
    "post-q iso-8859-1 metadata=none range must not select metadata=none for UTF-8"
  );

  const postQExcludedRes = await fetch(baseUrl, {
    headers: {
      Accept:
        "application/json;odata.metadata=none;q=0;charset=iso-8859-1, application/*;odata.metadata=none;q=1, application/json;odata.metadata=minimal;q=0.8",
    },
  });
  assert.equal(postQExcludedRes.status, 200);
  const postQExcludedJson = await postQExcludedRes.json();
  assert.equal(
    "@odata.context" in postQExcludedJson,
    false,
    "post-q iso-8859-1 exclusion must not block wildcard metadata=none for UTF-8"
  );

  // 6. Explicit odata.metadata=none sets metadata parameter on Content-Type
  const noneRes = await fetch(baseUrl, {
    headers: { Accept: "application/json;odata.metadata=none" },
  });
  assert.equal(noneRes.status, 200);
  assert.match(
    noneRes.headers.get("content-type") || "",
    /;\s*(?:odata\.)?metadata=none\b/i
  );
  const noneJson = await noneRes.json();
  assert.equal("@odata.context" in noneJson, false);
});

test("Prefer: omit-values=nulls preserves cleared nulls on PATCH and preserves annotated nulls on reads", async () => {
  const tourId = randomUUID();
  await db.run(
    INSERT.into("hwb.db.Tours").entries({
      ID: tourId,
      name: "Initial Tour Name",
      createdBy: "user1@hwb.de",
    })
  );

  const patchRes = await fetch(`${server.url}/odata/v4/api/Tours(${tourId})`, {
    method: "PATCH",
    headers: {
      Authorization: AUTH_HEADER,
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: "return=representation, omit-values=nulls",
    },
    body: JSON.stringify({ name: null }),
  });
  assert.equal(patchRes.status, 200);
  assert.doesNotMatch(
    patchRes.headers.get("preference-applied") || "",
    /\bomit-values=nulls\b/i
  );
  const patched = await patchRes.json();
  assert.equal("name" in patched, true, "explicitly cleared null field must remain in PATCH response");
  assert.equal(patched.name, null);

  // Instance-annotated null property must be preserved on reads
  const compacted = compactJsonValue(
    {
      ID: "1",
      plainNull: null,
      annotatedNull: null,
      "annotatedNull@custom.note": "keep",
    },
    { omitNulls: true, metadataNone: false }
  );
  assert.equal("plainNull" in compacted, false);
  assert.equal("annotatedNull" in compacted, true);
  assert.equal(compacted.annotatedNull, null);
  assert.equal(compacted["annotatedNull@custom.note"], "keep");
});

test("POI endpoints round coordinates to 6 decimals and omit X-Powered-By header", async () => {
  const noisyStampId = randomUUID();
  const noisyParkingId = randomUUID();
  const noisyLat = 51.799110000000035;
  const noisyLon = 10.615559999999982;

  await db.run(
    INSERT.into("hwb.db.Stampboxes").entries({
      ID: noisyStampId,
      number: "998",
      orderBy: "998",
      name: "Noisy Coord Stamp",
      latitude: noisyLat,
      longitude: noisyLon,
    })
  );
  await db.run(
    INSERT.into("hwb.db.ParkingSpots").entries({
      ID: noisyParkingId,
      name: "Noisy Coord Parking",
      latitude: noisyLat,
      longitude: noisyLon,
    })
  );

  const stampFilter = encodeURIComponent(`ID eq ${noisyStampId}`);
  const parkingFilter = encodeURIComponent(`ID eq ${noisyParkingId}`);

  const checks = [
    {
      url: `${server.url}/odata/v4/api/Stampboxes?$select=ID,latitude,longitude&$filter=${stampFilter}`,
      headers: { Authorization: AUTH_HEADER, Accept: "application/json" },
    },
    {
      url: `${server.url}/odata/v4/public/Stampboxes?$select=ID,latitude,longitude&$filter=${stampFilter}`,
      headers: { Accept: "application/json" },
    },
    {
      url: `${server.url}/odata/v4/api/ParkingSpots?$select=ID,latitude,longitude&$filter=${parkingFilter}`,
      headers: { Authorization: AUTH_HEADER, Accept: "application/json" },
    },
    {
      url: `${server.url}/odata/v4/public/ParkingSpots?$select=ID,latitude,longitude&$filter=${parkingFilter}`,
      headers: { Accept: "application/json" },
    },
    {
      url: `${server.url}/odata/v4/api/AllPointsOfInterest?$select=ID,latitude,longitude&$filter=${parkingFilter}`,
      headers: { Authorization: AUTH_HEADER, Accept: "application/json" },
    },
  ];

  for (const check of checks) {
    const res = await fetch(check.url, { headers: check.headers });
    assert.equal(res.status, 200, check.url);
    assert.equal(res.headers.get("x-powered-by"), null, `X-Powered-By must be omitted for ${check.url}`);
    const body = await res.json();
    assert.equal(body.value.length, 1, check.url);
    assert.equal(body.value[0].latitude, 51.79911, check.url);
    assert.equal(body.value[0].longitude, 10.61556, check.url);
  }

  // Single-entity by-key and $top=1 reads must preserve full raw coordinates for admin editors
  const rawChecks = [
    {
      url: `${server.url}/odata/v4/api/Stampboxes(${noisyStampId})?$select=ID,latitude,longitude`,
      isCollection: false,
    },
    {
      url: `${server.url}/odata/v4/api/Stampboxes?$select=ID,latitude,longitude&$filter=${stampFilter}&$top=1`,
      isCollection: true,
    },
    {
      url: `${server.url}/odata/v4/api/ParkingSpots(${noisyParkingId})?$select=ID,latitude,longitude`,
      isCollection: false,
    },
    {
      url: `${server.url}/odata/v4/api/ParkingSpots?$select=ID,latitude,longitude&$filter=${parkingFilter}&$top=1`,
      isCollection: true,
    },
  ];

  for (const check of rawChecks) {
    const res = await fetch(check.url, {
      headers: { Authorization: AUTH_HEADER, Accept: "application/json" },
    });
    assert.equal(res.status, 200, check.url);
    const body = await res.json();
    const row = check.isCollection ? body.value[0] : body;
    assert.equal(row.latitude, noisyLat, check.url);
    assert.equal(row.longitude, noisyLon, check.url);
  }
});


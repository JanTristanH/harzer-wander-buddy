const assert = require("node:assert/strict");
const http = require("node:http");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const { brotliDecompressSync, gunzipSync } = require("node:zlib");
const cds = require("@sap/cds/lib");

cds.env.requires.auth = { kind: "mocked" };
const server = cds.test("serve", "all", "--in-memory");

function getRawResponse(path, headers) {
  return new Promise((resolve, reject) => {
    http.get(new URL(path, server.url), { headers }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }));
    }).on("error", reject);
  });
}

test("public OData responses negotiate Brotli and gzip and preserve the JSON payload", async () => {
  await server;
  const db = await cds.connect.to("db");
  const id = randomUUID();
  await db.run(cds.ql.INSERT.into("hwb.db.Stampboxes").entries({
    ID: id,
    number: "9900",
    name: "Compression test",
    description: "Harzer Wander Buddy ".repeat(100),
  }));
  const path = `/odata/v4/public/Stampboxes(${id})?$select=ID,number,name,description`;
  const identity = await getRawResponse(path, { "Accept-Encoding": "identity" });
  assert.equal(identity.status, 200, identity.body.toString());
  assert.ok(identity.body.length > 1024);
  assert.equal(identity.headers["content-encoding"], undefined);
  assert.match(identity.headers.vary, /Accept-Encoding/i);
  assert.match(identity.headers.etag, /^W\//);

  for (const [encoding, decompress] of [["br", brotliDecompressSync], ["gzip", gunzipSync]]) {
    const compressed = await getRawResponse(path, { "Accept-Encoding": encoding });
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers["content-encoding"], encoding);
    assert.deepEqual(decompress(compressed.body), identity.body);
    assert.ok(compressed.body.length < identity.body.length);
    assert.equal(compressed.headers.etag, identity.headers.etag);
    const notModified = await getRawResponse(path, {
      "Accept-Encoding": encoding,
      "If-None-Match": identity.headers.etag,
    });
    assert.equal(notModified.status, 304);
    assert.equal(notModified.headers.etag, identity.headers.etag);
    assert.match(notModified.headers.vary, /Accept-Encoding/i);
    assert.equal(notModified.body.length, 0);
  }
});

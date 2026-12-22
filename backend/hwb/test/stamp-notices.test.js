const assert = require("node:assert/strict");
const { test } = require("node:test");
const cds = require("@sap/cds/lib");
const { parseOfficialNotices, SOURCE_URL } = require("../srv/official-notices");
const stampId = "b8124910-ce23-420a-a555-16a606ff1111";
const secondId = "b8124910-ce23-420a-a555-16a606ff2222";
const stamps = [{ ID: stampId, number: "12", name: "Achtermannshöhe", latitude: 51.8, longitude: 10.6 }];
const page = (entries) =>
  `<h2>Aktuell gemeldete Defekte</h2><h4>Numerische Stempelstellen</h4><ul>${entries.map((e) => `<li>${e}</li>`).join("")}</ul><h3>Defekt melden</h3><ul><li>HWN 1 Not a report</li></ul>`;
let html = page(["HWN 12 Achtermannshöhe"]);
let failFetch = false;
require("node-fetch");
require.cache[require.resolve("node-fetch")].exports = { default: async (url) => {
  assert.equal(url, SOURCE_URL);
  if (failFetch) throw new Error("network failure");
  return {
    ok: true,
    headers: new Map([["content-type", "text/html"]]),
    text: async () => html,
  };
} };
cds.env.requires.auth = {
  kind: "mocked",
  users: {
    alice: { password: "pass", roles: ["authenticated-user"] },
    admin: { password: "pass", roles: ["authenticated-user", "admin"] },
  },
};
const server = cds.test("serve", "all", "--in-memory");
async function request(path, user = "alice", data, method) {
  const response = await fetch(`${server.url}/odata/v4/${path}`, {
    method: method || (data ? "POST" : "GET"),
    headers: {
      accept: "application/json",
      ...(user
        ? {
            authorization: `Basic ${Buffer.from(`${user}:pass`).toString("base64")}`,
          }
        : {}),
      ...(data ? { "content-type": "application/json" } : {}),
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  if (path.startsWith("api/StampNotices") && response.ok && !data)
    assert.match(response.headers.get("cache-control") || "", /no-store/);
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

test("parser distinguishes defects, closures and relocations; rejects unexpected pages", () => {
  const result = parseOfficialNotices(
    page([
      "HWN 12 Achtermannshöhe",
      "Stempelstelle 146 – Großes Wehr ist nicht zu erreichen.",
      "Die Stempelstelle HWN 99 wurde versetzt.",
      "Feen\u00adhöhe",
    ]),
    [...stamps, { ID: secondId, number: "S1", name: "Feenhöhe" }],
  );
  assert.equal(result.length, 4);
  assert.equal(result[0].stamp_ID, stampId);
  assert.equal(result[1].kind, "closure");
  assert.equal(result[1].stamp_ID, null);
  assert.equal(result[2].kind, "info");
  assert.equal(result[3].stamp_ID, secondId);
  assert.equal(
    parseOfficialNotices(page(["HWN 12 Achtermannshöhe"]), [
      ...stamps,
      ...stamps,
    ])[0].stamp_ID,
    null,
  );
  assert.equal(
    parseOfficialNotices(page(["HWN 12 und HWN 13: Weg gesperrt"]), stamps)[0]
      .stamp_ID,
    null,
  );
  assert.throws(() => parseOfficialNotices("<h1>Access denied</h1>", stamps));
  assert.throws(() => parseOfficialNotices(page([]), stamps));
});

test("moderation, privacy, authorization and official reconciliation", async () => {
  const db = await cds.connect.to("db");
  await INSERT.into(cds.entities("hwb.db").Stampboxes).entries([
    ...stamps,
    {
      ID: secondId,
      number: "146",
      name: "Großes Wehr",
      latitude: 51.75,
      longitude: 10.54,
    },
  ]);
  for (const action of ["syncOfficialNotices", "reviewStampNotice"]) {
    const denied = await request(
      `api/${action}`,
      "alice",
      action === "syncOfficialNotices"
        ? { preview: true }
        : { noticeId: stampId, status: "approved" },
    );
    assert.equal(denied.status, 403, JSON.stringify(denied.body));
  }
  assert.equal((await request("api/StampNotices")).status, 403);
  assert.equal(
    (
      await request("api/reportStampNotice", null, {
        stampId,
        kind: "defect",
        message: "Testmeldung mit Text",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await request("api/reportStampNotice", "alice", {
        stampId,
        kind: "defect",
        message: "kurz",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("api/reportStampNotice", "alice", {
        stampId: "b8124910-ce23-420a-a555-16a606ff9999",
        kind: "defect",
        message: "Stempelkasten fehlt vor Ort.",
      })
    ).status,
    404,
  );
  const created = await request("api/reportStampNotice", "alice", {
    stampId,
    kind: "closure",
    message: "Der Zugang ist durch umgestürzte Bäume versperrt.",
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const pendingCount = "api/StampNotices/$count?$filter=source eq 'community' and status eq 'pending'";
  assert.equal((await request(pendingCount)).status, 403);
  assert.deepEqual(await request(pendingCount, "admin"), { status: 200, body: 1 });
  const ID = created.body.value;
  const cooldownPath = `api/getStampNoticeReportCooldown(stampId=${stampId})`;
  const cooldown = await request(cooldownPath);
  assert.equal(cooldown.status, 200);
  assert.ok(Date.parse(cooldown.body.until) > Date.now() + 23 * 60 * 60 * 1000);
  assert.equal((await request(cooldownPath, "admin")).body.until, null);
  assert.equal((await request(`api/getStampNoticeReportCooldown(stampId=${secondId})`)).body.until, null);
  const repeat = () => request("api/reportStampNotice", "alice", { stampId, kind: "defect", message: "Erneute Meldung nach Prüfung." });
  assert.equal((await repeat()).status, 429);
  const readPublic = async () => {
    const res = await request(
      `public/Stampboxes(${stampId})?$select=ID,activeNotices`,
      null,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return JSON.parse(res.body.activeNotices);
  };
  assert.deepEqual(await readPublic(), []);
  assert.equal(
    (await request("api/StampNotices", "admin", { ID, status: "approved" }))
      .status,
    405,
  );
  assert.equal(
    (
      await request("api/reviewStampNotice", "admin", {
        noticeId: ID,
        status: "approved",
      })
    ).status,
    200,
  );
  assert.deepEqual(await request(pendingCount, "admin"), { status: 200, body: 0 });
  const published = await readPublic();
  assert.equal(published.length, 1);
  assert.equal(published[0].source, "community");
  const neighbors = await request(
    `api/NeighborsStampStamp?$filter=ID eq ${secondId}&$expand=neighborStamp($select=ID,activeNotices)`,
  );
  assert.equal(neighbors.status, 200, JSON.stringify(neighbors.body));
  assert.equal(
    JSON.parse(neighbors.body.value[0].neighborStamp.activeNotices).length,
    1,
  );

  assert.equal("createdBy" in published[0], false);
  assert.equal("reviewedBy" in published[0], false);
  const privateData = await request("api/StampNotices?$expand=stamp", "admin");
  assert.equal(privateData.status, 200, JSON.stringify(privateData.body));
  assert.equal(privateData.body.value[0].stamp.name, "Achtermannshöhe");
  const authenticated = await request(
    `api/Stampboxes?$filter=ID eq ${stampId}&$select=ID,activeNotices`,
  );
  assert.equal(authenticated.status, 200, JSON.stringify(authenticated.body));
  assert.equal(JSON.parse(authenticated.body.value[0].activeNotices).length, 1);
  assert.equal(
    (
      await request("api/reviewStampNotice", "admin", {
        noticeId: ID,
        status: "rejected",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await request("api/reviewStampNotice", "admin", {
        noticeId: ID,
        status: "resolved",
      })
    ).status,
    200,
  );
  assert.deepEqual(await readPublic(), []);
  assert.equal((await repeat()).status, 429, "moderation does not remove the cooldown");
  await UPDATE(cds.entities("hwb.db").StampNotices).set({ createdAt: new Date(Date.now() - 86400001).toISOString() }).where({ ID });
  assert.equal((await request(cooldownPath)).body.until, null);
  assert.equal((await repeat()).status, 200, "reporting is allowed after 24 hours");
  let result = await request("api/syncOfficialNotices", "admin", {
    preview: true,
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(JSON.parse(result.body.value).matched.length, 1);
  assert.deepEqual(await readPublic(), []);
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await request("api/syncOfficialNotices", "admin", { preview: false }))
        .status,
      200,
    );
  assert.equal((await readPublic()).length, 1, "repeated sync is idempotent");
  failFetch = true;
  assert.equal(
    (await request("api/syncOfficialNotices", "admin", { preview: false }))
      .status,
    502,
  );
  assert.equal((await readPublic()).length, 1);
  failFetch = false;
  html = "<h1>Unexpected redesign</h1>";
  assert.equal(
    (await request("api/syncOfficialNotices", "admin", { preview: false }))
      .status,
    502,
  );
  assert.equal((await readPublic()).length, 1);
  html = page(["HWN 13 Unbekannte Stempelstelle"]);
  result = await request("api/syncOfficialNotices", "admin", {
    preview: false,
  });
  assert.equal(JSON.parse(result.body.value).unmatched.length, 1);
  assert.equal(
    (await readPublic()).length,
    1,
    "unmatched entries preserve existing warnings",
  );
  const previousWarningId = (await readPublic())[0].ID;
  html = require("node:fs").readFileSync(
    require("node:path").join(__dirname, "fixtures/official-notices-2026-11-07.html"),
    "utf8",
  ).replace("HWN 12 Achtermannshöhe", "HWN 12 Achtermannshöhe – aktualisierter Hinweis");
  result = await request("api/syncOfficialNotices", "admin", { preview: true });
  assert.ok(JSON.parse(result.body.value).unmatched.some((e) => e.message === "Brandberg"));
  assert.equal((await readPublic()).length, 1, "live-source fixture preview writes nothing");
  for (let i = 0; i < 2; i++) {
    result = await request("api/syncOfficialNotices", "admin", { preview: false });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(JSON.parse(result.body.value).retainedPrevious, true);
    const warnings = await readPublic();
    assert.equal(warnings.length, 2, "unresolved special stamps retain the previous warning even after a matched text changes");
    assert.ok(warnings.some((n) => n.ID === previousWarningId));
  }
  html = page(["HWN 12 Achtermannshöhe – Stempel fehlt"]);
  assert.equal(
    (await request("api/syncOfficialNotices", "admin", { preview: false }))
      .status,
    200,
  );
  assert.equal(
    (await readPublic()).length,
    1,
    "replaced official warning is resolved",
  );

  const noticeId = (await readPublic())[0].ID;
  const remove = (id, user = "admin") =>
    request("api/reviewStampNotice", user, { noticeId: id, status: "removed" });
  assert.equal((await remove(noticeId, "alice")).status, 403);
  assert.equal((await remove(ID)).status, 409);
  assert.equal((await remove(noticeId)).status, 200);
  assert.equal((await remove(noticeId)).status, 409);
  const sync = async () => {
    const response = await request("api/syncOfficialNotices", "admin", { preview: false });
    assert.equal(response.status, 200);
  };
  await sync();
  assert.deepEqual(await readPublic(), []);
  const all = await request("api/StampNotices?$select=ID,stamp_ID,source,status,kind,message,createdAt&$expand=stamp($select=number,name)", "admin");
  assert.ok(all.body.value.some((entry) => entry.source === "community" && entry.status === "pending"));
  assert.ok(all.body.value.some((entry) => entry.ID === noticeId && entry.stamp.name === "Achtermannshöhe"));
  const archived = await request(`api/StampNotices(${noticeId})`, "admin");
  assert.equal(archived.body.status, "removed");
  assert.equal(archived.body.reviewedBy, "admin");
  assert.ok(archived.body.reviewedAt);
  const defectPage = html;
  const adminNotice = async (id) => {
    const response = await request(`api/StampNotices(${id})`, "admin");
    assert.equal(response.status, 200);
    return response.body;
  };
  html = page(["HWN 13 Unbekannte Stempelstelle"]);
  await sync();
  assert.equal((await adminNotice(noticeId)).status, "removed");
  html = defectPage;
  await sync();
  assert.deepEqual(await readPublic(), [], "partial feed cannot end suppression");
  assert.equal((await adminNotice(noticeId)).status, "removed");
  html = page(["HWN 12 Achtermannshöhe – gesperrt"]);
  await sync();
  assert.equal((await remove((await readPublic())[0].ID)).status, 409);
  html = page(["HWN 12 Achtermannshöhe – Stempel fehlt"]);
  await sync();
  const recurring = await readPublic();
  assert.equal(recurring.length, 1, "a recurring defect is published again");
  const newId = recurring[0].ID;
  assert.notEqual(newId, noticeId);
  const current = await adminNotice(newId);
  assert.equal(current.status, "approved");
  assert.equal(current.reviewedAt, null);
  assert.equal(current.reviewedBy, null);
  const history = await adminNotice(noticeId);
  assert.equal(history.status, "resolved");
  assert.equal(history.reviewedAt, archived.body.reviewedAt);
  assert.equal(history.reviewedBy, "admin");
  assert.equal(history.sourceKey, current.sourceKey);
  await sync();
  assert.deepEqual((await readPublic()).map((n) => n.ID), [newId]);
  assert.equal((await remove(newId)).status, 200);
  await sync();
  assert.deepEqual(await readPublic(), []);
  assert.equal((await adminNotice(newId)).status, "removed");
  assert.deepEqual(await adminNotice(noticeId), history);
});

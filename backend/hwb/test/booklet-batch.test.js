const assert = require('node:assert/strict');
const { before, test } = require('node:test');

const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: { alice: { password: 'pass', roles: ['authenticated-user'] } },
};

const server = cds.test('serve', 'all', '--in-memory');
const Stampboxes = 'hwb.db.Stampboxes';
const Stampings = 'hwb.db.Stampings';
const boxes = ['201', '202', '203'].map(number => ({ ID: cds.utils.uuid(), number, name: `Batch ${number}` }));
let db;

// Same request shape as createStampings in app/lib/api.ts.
function postBatch(stampIds, visitIds = stampIds.map(() => cds.utils.uuid())) {
  return fetch(`${server.url}/odata/v4/api/$batch`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      requests: stampIds.map((ID, i) => ({
        id: String(i), atomicityGroup: 'stamps', method: 'POST', url: 'Stampings',
        headers: { 'content-type': 'application/json' }, body: { ID: visitIds[i], stamp: { ID } },
      })),
    }),
  });
}

const count = ids => db.run(SELECT.one.from(Stampings).columns('count(*) as n')
  .where({ createdBy: 'alice', stamp_ID: { in: ids } })).then(row => Number(row.n));

before(async () => {
  await server;
  db = await cds.connect.to('db');
  await db.run(INSERT.into(Stampboxes).entries(boxes));
});

test('one $batch request saves every booklet stamp and a retry cannot duplicate it', async () => {
  const ids = boxes.slice(0, 2).map(box => box.ID);
  const visits = ids.map(() => cds.utils.uuid());
  const response = await postBatch(ids, visits);
  assert.equal(response.status, 200);
  const { responses } = await response.json();
  assert.deepEqual(responses.map(item => item.status), [201, 201]);
  assert.equal(await count(ids), 2);
  // A client that lost the response resends the same visit IDs.
  const retry = await (await postBatch(ids, visits)).json();
  assert.ok(retry.responses.some(item => item.status >= 400));
  assert.equal(await count(ids), 2);
});

test('an unknown stamp rolls back the whole $batch', async () => {
  const response = await postBatch([boxes[2].ID, cds.utils.uuid()]);
  const { responses } = await response.json();
  assert.ok(responses.some(item => item.status >= 400));
  assert.equal(await count([boxes[2].ID]), 0);
});

// Same request shape as updateStampingDates in app/lib/api.ts.
async function patchDates(visitIds, visitedAt) {
  const response = await fetch(`${server.url}/odata/v4/api/$batch`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      requests: visitIds.map((ID, i) => ({
        id: String(i), atomicityGroup: 'stamps', method: 'PATCH', url: `Stampings(${ID})`,
        headers: { 'content-type': 'application/json' }, body: { visitedAt },
      })),
    }),
  });
  return (await response.json()).responses;
}

test('one $batch request redates own visits only as a whole', async () => {
  const [own, other, foreign] = [cds.utils.uuid(), cds.utils.uuid(), cds.utils.uuid()];
  const before = '2025-06-10T12:30:00.000Z';
  const after = '2024-05-03T12:30:00.000Z';
  await db.run(INSERT.into(Stampings).entries([own, other, foreign].map(ID => (
    { ID, stamp_ID: boxes[0].ID, visitedAt: before, createdBy: ID === foreign ? 'bob' : 'alice' }))));
  const dates = async () => (await db.run(SELECT.from(Stampings).columns('ID', 'visitedAt')
    .where({ ID: { in: [own, other, foreign] } }))).map(row => new Date(row.visitedAt).toISOString());

  // A foreign visit and one deleted elsewhere each leave every date unchanged and create nothing.
  const missing = cds.utils.uuid();
  for (const blocked of [foreign, missing]) {
    assert.ok((await patchDates([own, blocked], after)).some(item => item.status >= 400));
    assert.deepEqual(await dates(), [before, before, before]);
  }
  assert.equal(await db.run(SELECT.one.from(Stampings).where({ ID: missing })), undefined);

  assert.deepEqual((await patchDates([own, other], after)).map(item => item.status), [200, 200]);
  assert.deepEqual((await dates()).sort(), [after, after, before]);
});

// Same request shape as deleteStampings in app/lib/api.ts.
test('one $batch request deletes own visits, and a visit can return with its ID and date', async () => {
  const batch = async requests => (await (await fetch(`${server.url}/odata/v4/api/$batch`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ requests: requests.map((request, i) => ({
      id: String(i), atomicityGroup: 'stamps', headers: { 'content-type': 'application/json' }, ...request })) }),
  })).json()).responses;
  const [first, second, foreign] = [cds.utils.uuid(), cds.utils.uuid(), cds.utils.uuid()];
  const visitedAt = '2021-05-03T08:15:00.000Z';
  await db.run(INSERT.into(Stampings).entries([first, second, foreign].map(ID => (
    { ID, stamp_ID: boxes[1].ID, visitedAt, createdBy: ID === foreign ? 'bob' : 'alice' }))));
  const left = async () => (await db.run(SELECT.from(Stampings).columns('ID').where({ ID: { in: [first, second, foreign] } })))
    .map(row => row.ID).sort();
  const remove = ids => batch(ids.map(ID => ({ method: 'DELETE', url: `Stampings(${ID})` })));

  // A visit that is gone or belongs to someone else keeps all others.
  assert.ok((await remove([first, foreign])).some(item => item.status >= 400));
  assert.deepEqual(await left(), [first, second, foreign].sort());

  assert.deepEqual((await remove([first, second])).map(item => item.status), [204, 204]);
  assert.deepEqual(await left(), [foreign]);

  const [restored] = await batch([{ method: 'POST', url: 'Stampings', body: { ID: first, stamp: { ID: boxes[1].ID }, visitedAt } }]);
  assert.equal(restored.status, 201);
  const row = await db.run(SELECT.one.from(Stampings).where({ ID: first }));
  assert.equal(new Date(row.visitedAt).toISOString(), visitedAt);
});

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
function postBatch(stampIds) {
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
        headers: { 'content-type': 'application/json' }, body: { stamp: { ID } },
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

test('one $batch request saves every booklet stamp', async () => {
  const ids = boxes.slice(0, 2).map(box => box.ID);
  const response = await postBatch(ids);
  assert.equal(response.status, 200);
  const { responses } = await response.json();
  assert.deepEqual(responses.map(item => item.status), [201, 201]);
  assert.equal(await count(ids), 2);
});

test('an unknown stamp rolls back the whole $batch', async () => {
  const response = await postBatch([boxes[2].ID, cds.utils.uuid()]);
  const { responses } = await response.json();
  assert.ok(responses.some(item => item.status >= 400));
  assert.equal(await count([boxes[2].ID]), 0);
});

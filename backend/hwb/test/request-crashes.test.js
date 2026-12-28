const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

// Google is always mocked: this route has no geometry, which used to end the process.
process.env.GOOLGE_MAPS_API_KEY = 'test-only-not-a-real-key';
require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = { default: async () => ({
  ok: true,
  json: async () => ({ routes: [{ duration: '60s', distanceMeters: 50 }] }),
}) };

cds.env.requires.auth = { kind: 'mocked', users: { alice: { password: 'pass', roles: ['authenticated-user'] } } };
const server = cds.test('serve', 'all', '--in-memory');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function call(path, data) {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, {
    method: data ? 'POST' : 'GET',
    headers: { authorization: `Basic ${Buffer.from('alice:pass').toString('base64')}`, 'content-type': 'application/json' },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(10000),
  });
  const text = await response.text();
  return { status: response.status, body: text.startsWith('{') ? JSON.parse(text) : text };
}

before(async () => {
  await server;
  await INSERT.into('hwb.db.Stampboxes').entries([1, 2].map(n => ({ ID: uuid(n), number: String(n), name: `Stempel ${n}`, latitude: 51.8, longitude: 10.5 + n / 100 })));
  await INSERT.into('hwb.db.Tours').entries({ ID: uuid(10), name: 'Leer', createdBy: 'alice' });
});

test('empty lists below a stamp or tour are empty instead of a server error', async () => {
  for (const path of [`Stampboxes(${uuid(1)})/StampNotes`, `Stampboxes(${uuid(1)})/Stampings`, `Stampboxes(${uuid(1)})/photos`, `Tours(${uuid(10)})/path`]) {
    const list = await call(path);
    assert.equal(list.status, 200, `${path}: ${JSON.stringify(list.body)}`);
    assert.deepEqual(list.body.value, [], path);
    const count = await call(`${path}/$count`);
    assert.equal(count.status, 200, path);
    assert.equal(Number(count.body), 0, path);
  }
});

test('unknown stamps and tours stay not found', async () => {
  for (const path of [`Stampboxes(${uuid(99)})`, `Stampboxes(${uuid(99)})/StampNotes`, `Tours(${uuid(99)})`, `Tours(${uuid(99)})/path`]) {
    assert.equal((await call(path)).status, 404, path);
  }
});

test('an incomplete Google route rejects the request instead of leaving it open', async () => {
  const { status } = await call('updateTourByPOIList', { TourID: uuid(10), POIList: `${uuid(1)};${uuid(2)}` });
  assert.equal(status, 422);
});

test('a programming error in one request does not shut the server down for everyone', () => {
  assert.equal(cds.env.server.shutdown_on_uncaught_errors, false);
});

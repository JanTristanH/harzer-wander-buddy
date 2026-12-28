const assert = require('node:assert/strict');
const { test } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
for (const id of ['alice', 'bob']) {
  cds.env.requires.auth.users[id] = { password: 'pass', roles: ['authenticated-user'] };
}
const server = cds.test('serve', 'all', '--in-memory');
const { SELECT } = cds.ql;

const request = (route, user, options = {}) => fetch(`${server.url}/odata/v4/api/${route}`, {
  ...options,
  headers: { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`, 'content-type': 'application/json' },
});
const create = (user, body) => request('Tours', user, { method: 'POST', body: JSON.stringify(body) });

// The app repeats a tour creation with the same ID when the answer was lost.
test('a repeated tour ID is rejected with 400 and never changes the existing tour', async () => {
  const ID = cds.utils.uuid();
  const created = await create('alice', { ID, name: 'Neue Tour', idListTravelTimes: '' });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).ID, ID);

  for (const user of ['alice', 'bob']) {
    const repeated = await create(user, { ID, name: 'Andere Tour', idListTravelTimes: '' });
    assert.equal(repeated.status, 400);
    assert.equal((await repeated.json()).error.code, 'ENTITY_ALREADY_EXISTS');
  }

  const existing = await (await request(`Tours(${ID})`, 'alice')).json();
  assert.equal(existing.name, 'Neue Tour');
  assert.equal(existing.createdBy, 'alice');
  assert.equal((await SELECT.from('hwb.db.Tours').where({ ID })).length, 1);
});

test('two simultaneous requests with the same ID create one tour', async () => {
  const ID = cds.utils.uuid();
  const responses = await Promise.all([1, 2].map(() => create('alice', { ID, name: 'Neue Tour', idListTravelTimes: '' })));
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 400]);
});

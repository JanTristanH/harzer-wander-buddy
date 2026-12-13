const assert = require('node:assert/strict');
const { test } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
cds.env.requires.auth.users = Object.fromEntries(['owner', 'friend', 'other'].map(id =>
  [id, { password: 'pass', roles: ['authenticated-user'] }]));
const server = cds.test('serve', 'all', '--in-memory');
async function post(user, action, body) {
  const headers = { 'content-type': 'application/json' };
  if (user) headers.authorization = 'Basic ' + Buffer.from(user + ':pass').toString('base64');
  return fetch(server.url + '/odata/v4/api/' + action, { method: 'POST', headers, body: JSON.stringify(body) });
}
async function result(response) {
  assert.equal(response.status, 200);
  return JSON.parse((await response.json()).value);
}
const sync = changes => post('owner', 'syncDogPass', { owner: 'owner', changes: JSON.stringify(changes) }).then(result);
const shared = user => post(user, 'readSharedDog', { userId: 'owner' }).then(result);

test('dog data syncs per owner and only a shared summary is visible to accepted, unblocked friends', async () => {
  const { ExternalUsers, Friendships, Stampboxes, UserBlocks } = cds.entities('hwb.db');
  await INSERT.into(ExternalUsers).entries(['owner', 'friend', 'other'].map(ID => ({ ID, name: ID })));
  await INSERT.into(Friendships).entries({ ID: cds.utils.uuid(), fromUser_ID: 'owner', toUser_ID: 'friend', status: 'accepted' });
  const stampId = cds.utils.uuid();
  await INSERT.into(Stampboxes).entries({ ID: stampId, name: 'Test', number: '1' });
  const add = { type: 'add', id: 'one', stampId, visitedAt: '2025-01-01T10:00:00Z' };
  const picture = 'data:image/jpeg;base64,' + (await require('sharp')({
    create: { width: 10, height: 10, channels: 3, background: 'white' },
  }).jpeg().toBuffer()).toString('base64');
  const first = await sync([{ type: 'profile', name: 'Lotte', picture }, add]);
  assert.match(first.picture, /^data:image\/jpeg/);
  assert.equal(first.shared, false);
  assert.equal(await shared('friend'), null);
  assert.equal((await sync([add])).history.length, 1);
  const changes = JSON.stringify([{ type: 'share', shared: true }]);
  assert.equal((await post('other', 'syncDogPass', { owner: 'owner', changes })).status, 403);
  assert.equal((await post(null, 'syncDogPass', { owner: 'owner', changes })).status, 401);
  await sync([{ type: 'share', shared: true }, { ...add, id: 'two' }]);
  assert.deepEqual(await shared('friend'), { name: 'Lotte', picture: first.picture, frame: null, count: 1 });
  assert.equal(await shared('other'), null);
  await INSERT.into(UserBlocks).entries({ fromUser: 'friend', toUser: 'owner' });
  assert.equal(await shared('friend'), null);
  await DELETE.from(UserBlocks).where({ fromUser: 'friend' });
  await sync([{ type: 'share', shared: false }, { type: 'delete', id: 'one' },
    { type: 'edit', id: 'two', visitedAt: '2025-03-01T11:00:00Z' }]);
  assert.equal(await shared('friend'), null);
  assert.deepEqual((await sync([])).history, [{ id: 'two', stampId, visitedAt: '2025-03-01T11:00:00Z' }]);
  assert.equal((await post('owner', 'syncDogPass', { owner: 'owner', changes: '[{"type":"profile","name":""}]' })).status, 400);
});

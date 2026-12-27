const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

// Visits (incl. visitedAt), and progress are visible only to the owner, mutual
// friends and admins. Everything else is omitted silently (empty result, no 403).
const users = ['alice', 'friend', 'pending', 'stranger', 'blocked', 'oneway', 'admin'];
cds.env.requires.auth = {
  kind: 'mocked',
  users: Object.fromEntries(users.map(id => [id, {
    password: 'pass', roles: ['authenticated-user', ...(id === 'admin' ? ['admin'] : [])],
  }])),
};
const server = cds.test('serve', 'all', '--in-memory');
const STAMP = '44444444-4444-4444-8444-444444444444';
const OTHER_STAMP = '55555555-5555-4555-8555-555555555555';
const visitIds = {};

const headers = user => ({
  authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`,
  'content-type': 'application/json',
});
async function get(path, user = 'alice') {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, { headers: headers(user) });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}
async function post(path, data, user = 'alice') {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, {
    method: 'POST', headers: headers(user), body: JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}
const owners = rows => [...new Set(rows.map(row => row.createdBy))].sort();
const friendship = (fromUser_ID, toUser_ID, status = 'accepted') =>
  ({ ID: cds.utils.uuid(), fromUser_ID, toUser_ID, status, createdBy: fromUser_ID });

before(async () => {
  await server;
  const db = await cds.connect.to('db');
  await db.run(INSERT.into('hwb.db.ExternalUsers').entries(users.map(ID => ({ ID, name: ID }))));
  await db.run(INSERT.into('hwb.db.Stampboxes').entries([
    { ID: STAMP, number: '1', name: 'Eins' }, { ID: OTHER_STAMP, number: '2', name: 'Zwei' },
  ]));
  for (const user of users.filter(id => id !== 'admin')) {
    visitIds[user] = cds.utils.uuid();
    await db.run(INSERT.into('hwb.db.Stampings').entries({
      ID: visitIds[user], stamp_ID: STAMP, createdBy: user, visitedAt: '2026-05-01T10:00:00Z',
    }));
  }
  await db.run(INSERT.into('hwb.db.Friendships').entries([
    friendship('alice', 'friend'), friendship('friend', 'alice'),
    // Outgoing request that was never accepted.
    friendship('alice', 'pending', 'pending'),
    // Accepted friendship, but one side blocked the other afterwards.
    friendship('alice', 'blocked'), friendship('blocked', 'alice'),
    // The other side removed the friend: only alice's row remains.
    friendship('alice', 'oneway'),
  ]));
  await db.run(INSERT.into('hwb.db.UserBlocks').entries({ fromUser: 'blocked', toUser: 'alice' }));
  // Stale showcases (badge not unlocked) reveal whether an album was evaluated.
  await db.run(INSERT.into('hwb.db.BadgeProfiles').entries(['friend', 'stranger', 'blocked'].map(userId => ({
    userId, featured: '["bronze"]', title: '', frame: '', selectionChanged: false,
  }))));
});

test('Stampings: own and mutual friends only, also by key and navigation', async () => {
  assert.deepEqual(owners((await get('Stampings')).value), ['alice', 'friend']);
  assert.deepEqual(owners((await get('Stampings?$filter=createdBy eq \'friend\'')).value), ['friend']);
  for (const other of ['pending', 'stranger', 'blocked', 'oneway']) {
    assert.deepEqual((await get(`Stampings?$filter=createdBy eq '${other}'`)).value, [], other);
    const byKey = await fetch(`${server.url}/odata/v4/api/Stampings(${visitIds[other]})`, { headers: headers('alice') });
    assert.equal(byKey.status, 404, other);
  }
  // An "or" in the client filter must not bypass the restriction.
  const bypass = await get(`Stampings?$filter=createdBy eq 'stranger' or stamp_ID ne null`);
  assert.deepEqual(owners(bypass.value), ['alice', 'friend']);
  const nested = await get(`Stampboxes(${STAMP})/Stampings`);
  assert.deepEqual(owners(nested.value), ['alice', 'friend']);
  // The removed friend no longer sees alice either.
  assert.deepEqual(owners((await get('Stampings', 'oneway')).value), ['oneway']);
  assert.deepEqual(owners((await get('Stampings', 'stranger')).value), ['stranger']);
});

test('admins keep operator read access to all visits', async () => {
  assert.deepEqual(owners((await get('Stampings', 'admin')).value),
    ['alice', 'blocked', 'friend', 'oneway', 'pending', 'stranger']);
  const { status, body } = await post('getUsersProgress', { sGroupUserIds: 'stranger,friend' }, 'admin');
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(body.value).map(row => row.userId), ['stranger', 'friend']);
});

test('getUsersProgress omits strangers, pending and one-sided friendships', async () => {
  const { status, body } = await post('getUsersProgress', {
    sGroupUserIds: 'alice,friend,pending,stranger,oneway,unknown',
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(JSON.parse(body.value), [
    { userId: 'alice', visitedCount: 1, completionPercent: 50 },
    { userId: 'friend', visitedCount: 1, completionPercent: 50 },
  ]);
  const strangersOnly = await post('getUsersProgress', { sGroupUserIds: 'stranger,pending' });
  assert.deepEqual(JSON.parse(strangersOnly.body.value), []);
  // Blocked users stay rejected as before.
  assert.equal((await post('getUsersProgress', { sGroupUserIds: 'blocked' })).status, 403);
});

test('group filters on stamps count only self and mutual friends', async () => {
  const filter = encodeURIComponent("groupFilterStampings ne 'alice,friend,stranger,pending,oneway'");
  const boxes = await get(`Stampboxes?$filter=${filter}&$select=ID,groupSize,totalGroupStampings,stampedUserIds`);
  const box = boxes.value.find(row => row.ID === STAMP);
  assert.equal(box.groupSize, 2);
  assert.equal(box.totalGroupStampings, 2);
  assert.deepEqual([...box.stampedUserIds].sort(), ['alice', 'friend']);
  const onlyStranger = encodeURIComponent("groupFilterStampings ne 'stranger'");
  const strangerBox = (await get(`Stampboxes?$filter=${onlyStranger}&$select=ID,totalGroupStampings,stampedUserIds`))
    .value.find(row => row.ID === STAMP);
  assert.equal(strangerBox.totalGroupStampings, 0);
  assert.deepEqual(strangerBox.stampedUserIds, []);
});

test('friend visit details are limited to mutual friends', async () => {
  const { status, body } = await post('getStampFriendVisits', { sStampId: STAMP, sGroupUserIds: 'friend,oneway,pending' });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(JSON.parse(body.value).map(visit => visit.friendId), ['friend']);
  // The app asks for all friends this way.
  const all = await post('getStampFriendVisits', { sStampId: STAMP, sGroupUserIds: '' });
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.deepEqual(JSON.parse(all.body.value).map(visit => visit.friendId), ['friend']);
});

test('getBadgeAlbum respects blocks and removes stale selections for non-friends too', async () => {
  const album = async (userId, user = 'alice') => JSON.parse((await get(`getBadgeAlbum(userId='${userId}')`, user)).value);
  assert.ok((await album('alice')).entries.length > 0);
  for (const other of ['stranger', 'pending', 'oneway']) {
    assert.deepEqual(await album(other), {
      entries: [], selection: { featured: [], title: '', frame: '' }, selectionChanged: false,
    }, other);
  }
  assert.deepEqual((await album('blocked')).entries, []);
  const blocked = await SELECT.one.from('hwb.db.BadgeProfiles').where({ userId: 'blocked' });
  assert.equal(blocked.featured, '["bronze"]');
  const friendAlbum = await album('friend');
  assert.equal(friendAlbum.selectionChanged, false);
  const profiles = await SELECT.from('hwb.db.BadgeProfiles').where({ userId: { in: ['friend', 'stranger'] } });
  assert.equal(profiles.find(row => row.userId === 'friend').featured, '[]');
  assert.equal(profiles.find(row => row.userId === 'stranger').featured, '[]');
});

test('tour group progress ignores strangers', async () => {
  const db = await cds.connect.to('db');
  const [tour, edge] = [cds.utils.uuid(), cds.utils.uuid()];
  await db.run(INSERT.into('hwb.db.Tours').entries({ ID: tour, name: 'Gruppentour', createdBy: 'alice' }));
  await db.run(INSERT.into('hwb.db.TravelTimes').entries({ ID: edge, fromPoi: STAMP, toPoi: OTHER_STAMP }));
  await db.run(INSERT.into('hwb.db.Tour2TravelTime').entries({ tour_ID: tour, travelTime_ID: edge, rank: 1 }));
  // "admin" has no visits; as a stranger to alice it must not lower or raise the average.
  const tours = filter => get(`Tours?$filter=${encodeURIComponent(`groupFilterStampings ne '${filter}'`)}`);
  const withStranger = (await tours('alice,friend,admin,stranger')).value.find(row => row.ID === tour);
  const friendsOnly = (await tours('alice,friend')).value.find(row => row.ID === tour);
  assert.equal(withStranger.AverageGroupStampings, friendsOnly.AverageGroupStampings);
  assert.equal(friendsOnly.AverageGroupStampings, 1);
});

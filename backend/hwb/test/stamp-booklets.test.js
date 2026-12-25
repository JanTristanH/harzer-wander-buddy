const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const cds = require('@sap/cds/lib');

const users = ['alice', 'friend', 'stranger', 'group'];
cds.env.requires.auth = {
  kind: 'mocked',
  users: Object.fromEntries(users.map(id => [id, { password: 'pass', roles: ['authenticated-user'] }])),
};
const server = cds.test('serve', 'all', '--in-memory');
const uuid = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const SECOND = '99999999-9999-4999-8999-999999999999';
let db;

async function call(path, { user = 'alice', method = 'GET', data } = {}) {
  const response = await fetch(`${server.url}/odata/v4/api/${path}`, { method,
    headers: { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`, 'content-type': 'application/json' },
    body: data && JSON.stringify(data) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
async function ok(path, options) {
  const { status, body } = await call(path, options);
  assert.ok(status < 300, `${path}: ${status} ${JSON.stringify(body)}`);
  return body;
}
const post = (path, data, user) => ok(path, { method: 'POST', data, user });
const booklets = async (user, owner) => (await ok(`getStampBooklets(userId=${owner ? `'${owner}'` : 'null'})`, { user })).value;
const stamp = (number, booklet_ID, user) => post('Stampings', { stamp: { ID: uuid(number) }, ...(booklet_ID && { booklet_ID }) }, user);
const visited = async () => (await ok('Stampboxes?$select=ID,hasVisited,myVisitCount')).value.filter(box => box.hasVisited).map(box => box.ID);
const badge = async id => JSON.parse((await ok('getBadgeAlbum()')).value).entries.find(entry => entry.id === id);

before(async () => {
  await server;
  db = await cds.connect.to('db');
  await db.run(INSERT.into('hwb.db.ExternalUsers').entries(users.map(ID => ({ ID, name: ID }))));
  await db.run(INSERT.into('hwb.db.Stampboxes').entries(Array.from({ length: 20 }, (_, index) => ({
    ID: uuid(index + 1), number: String(index + 1), latitude: 51.7 + index / 100, longitude: 10.6, name: `Stelle ${index + 1}` }))));
  const friendship = (fromUser_ID, toUser_ID) => ({ ID: cds.utils.uuid(), fromUser_ID, toUser_ID, status: 'accepted',
    isAllowedToStampForFriend: true, createdBy: fromUser_ID });
  await db.run(INSERT.into('hwb.db.Friendships').entries([friendship('alice', 'friend'), friendship('friend', 'alice')]));
  // Visits from before booklets existed: 11 different stamps earn the first badge.
  await db.run(INSERT.into('hwb.db.Stampings').entries(Array.from({ length: 11 }, (_, index) => ({
    ID: cds.utils.uuid(), stamp_ID: uuid(index + 1), createdBy: 'alice', visitedAt: `2026-05-${10 + index}T10:00:00Z` }))));
});

test('existing visits become the primary booklet and stay unchanged', async () => {
  assert.equal((await visited()).length, 11);
  const [primary, ...others] = await booklets();
  assert.deepEqual(others, []);
  assert.equal(primary.name, 'Mein Stempelheft');
  assert.equal(primary.isPrimary, true);
  assert.equal(primary.visitedCount, 11);
  assert.equal(primary.totalCount, 20);
  assert.equal(primary.firstVisitAt.slice(0, 10), '2026-05-10');
  assert.equal((await booklets())[0].ID, primary.ID);
  assert.equal((await db.run(SELECT.from('hwb.db.Stampings').where({ booklet_ID: primary.ID }))).length, 11);
});

test('a second booklet does not affect progress, older clients or friends', async () => {
  await post('createStampBooklet', { ID: SECOND, name: ' Heft mit Mia ' });
  await post('createStampBooklet', { ID: SECOND, name: 'Heft mit Mia' }); // replay
  await stamp(12, SECOND);
  await stamp(1, SECOND);
  await stamp(13); // an older app names no booklet
  assert.deepEqual((await booklets()).map(row => [row.name, row.visitedCount]), [['Mein Stempelheft', 12], ['Heft mit Mia', 2]]);
  const boxes = await visited();
  assert.ok(boxes.includes(uuid(13)) && !boxes.includes(uuid(12)));
  assert.equal((await ok(`Stampboxes(${uuid(1)})?$select=ID,myVisitCount`)).myVisitCount, 1);
  assert.equal((await ok(`Stampboxes(${uuid(1)})?$expand=Stampings`)).Stampings.length, 1);
  assert.equal((await ok('Stampings')).value.length, 12);
  assert.equal((await ok(`Stampings?$filter=booklet_ID eq ${SECOND}`)).value.length, 2);
  assert.deepEqual(JSON.parse((await post('getUsersProgress', { sGroupUserIds: 'alice' })).value)[0].visitedCount, 12);

  assert.deepEqual((await booklets('friend', 'alice')).map(row => row.visitedCount), [12, 2]);
  assert.deepEqual(await booklets('stranger', 'alice'), []);
  assert.equal((await ok('Stampings', { user: 'friend' })).value.length, 12);
  assert.equal((await ok(`Stampings?$filter=booklet_ID eq ${SECOND}`, { user: 'friend' })).value.length, 0);
  const [hidden] = (await ok(`Stampings?$filter=booklet_ID eq ${SECOND}`)).value;
  assert.equal((await call(`Stampings(${hidden.ID})`, { user: 'friend' })).status, 404);
  assert.equal((await call(`Stampings(${hidden.ID})`)).status, 200);
  assert.deepEqual((await ok('StampBooklets', { user: 'friend' })).value.filter(row => row.createdBy === 'alice'), []);
});

test('mutual friends see which stamps a booklet contains, but no visit data', async () => {
  const read = (user, owner, ID) => call(`getFriendBookletStamps(userId='${owner}',ID=${ID})`, { user });
  const [primary, second] = await booklets('friend', 'alice');
  assert.deepEqual((await read('friend', 'alice', SECOND)).body.value, [uuid(1), uuid(12)]);
  assert.deepEqual((await read('friend', 'alice', primary.ID)).body.value,
    [...Array.from({ length: 11 }, (_, index) => uuid(index + 1)), uuid(13)]);
  assert.ok(primary.firstVisitAt);
  assert.deepEqual([second.firstVisitAt, second.lastVisitAt], [null, null]);
  assert.ok((await booklets())[1].firstVisitAt);

  // Shown before it is stored: the friend has not opened the booklets yet.
  const [unstored] = await booklets('alice', 'friend');
  assert.equal((await db.run(SELECT.from('hwb.db.StampBooklets').where({ createdBy: 'friend' }))).length, 0);
  await db.run(INSERT.into('hwb.db.Stampings').entries({ ID: uuid(801), stamp_ID: uuid(3), createdBy: 'friend' }));
  assert.deepEqual((await read('alice', 'friend', unstored.ID)).body.value, [uuid(3)]);
  await db.run(DELETE.from('hwb.db.Stampings').where({ ID: uuid(801) }));

  // Hidden, foreign and unknown booklets are indistinguishable.
  const unknown = await read('friend', 'alice', uuid(999));
  assert.equal(unknown.status, 404);
  assert.deepEqual(await read('stranger', 'alice', SECOND), unknown);
  assert.deepEqual(await read('alice', 'friend', SECOND), unknown);
  await db.run(INSERT.into('hwb.db.UserBlocks').entries({ fromUser: 'alice', toUser: 'friend' }));
  assert.deepEqual(await read('friend', 'alice', SECOND), unknown);
  await db.run(DELETE.from('hwb.db.UserBlocks').where({ fromUser: 'alice' }));
});

test('foreign and unknown booklets are rejected, stamps cannot be moved', async () => {
  assert.equal((await call('Stampings', { user: 'friend', method: 'POST', data: { stamp: { ID: uuid(1) }, booklet_ID: SECOND } })).status, 404);
  for (const action of ['setPrimaryStampBooklet', 'deleteStampBooklet', 'renameStampBooklet']) {
    const data = { ID: SECOND, ...(action === 'renameStampBooklet' && { name: 'x' }) };
    assert.equal((await call(action, { user: 'friend', method: 'POST', data })).status, 404, action);
  }
  const [visit] = (await ok('Stampings?$top=1')).value;
  assert.equal((await call(`Stampings(${visit.ID})`, { method: 'PATCH', data: { booklet_ID: SECOND } })).status, 400);
  await ok(`Stampings(${visit.ID})`, { method: 'PATCH', data: { visitedAt: visit.visitedAt } });
  assert.equal((await call('createStampBooklet', { method: 'POST', data: { name: ' ' } })).status, 400);
  const [primary] = await booklets();
  // The legal texts and moderation mails promise the word filter for booklet names, too.
  assert.equal((await call('createStampBooklet', { method: 'POST', data: { name: 'Arschloch' } })).status, 400);
  assert.equal((await call('renameStampBooklet', { method: 'POST', data: { ID: primary.ID, name: 'Arschloch' } })).status, 400);
  assert.equal((await booklets())[0].name, primary.name);
  assert.equal((await call('deleteStampBooklet', { method: 'POST', data: { ID: primary.ID } })).status, 400);
});

test('group stamps land in the primary booklet of each member', async () => {
  await post('createStampBooklet', { ID: uuid(501), name: 'Neu', isPrimary: true }, 'friend');
  await post('stampForGroup', { sStampId: uuid(14), bStampForUser: true, sGroupUserIds: 'friend' });
  const rows = await db.run(SELECT.from('hwb.db.Stampings').where({ stamp_ID: uuid(14) }));
  assert.equal(rows.find(row => row.createdBy === 'friend').booklet_ID, uuid(501));
  assert.equal(rows.find(row => row.createdBy === 'alice').booklet_ID, (await booklets())[0].ID);
});

test('further booklets join the hiking group with their own progress and stamps', async () => {
  const dog = `booklet:${SECOND}`;
  const list = async user => (await ok('getGroupBooklets()', { user })).value.map(row => [row.ID, row.name, row.ownerId, row.visitedCount]);
  assert.deepEqual((await list('alice')).map(row => row.slice(1)),
    [['Heft mit Mia', 'alice', 2], ['Mein Stempelheft', 'friend', 0]]);
  assert.deepEqual(await list('friend'), await list('alice'));
  assert.deepEqual(await list('stranger'), []);

  const group = async (number, members, user) => {
    const box = await ok(`Stampboxes?$select=ID,groupSize,totalGroupStampings,stampedUserIds,hasVisited&$filter=${
      encodeURIComponent(`ID eq ${uuid(number)} and groupFilterStampings ne '${members}'`)}`, { user });
    const { groupSize, totalGroupStampings, stampedUserIds, hasVisited } = box.value[0];
    return { groupSize, totalGroupStampings, stampedUserIds: [...stampedUserIds].sort(), hasVisited };
  };
  // Stamp 12 is only in the second booklet, stamp 2 only in the primary one, stamp 1 in both.
  assert.deepEqual(await group(12, `alice,${dog}`), { groupSize: 2, totalGroupStampings: 1, stampedUserIds: [dog], hasVisited: false });
  assert.deepEqual(await group(2, `alice,${dog}`), { groupSize: 2, totalGroupStampings: 1, stampedUserIds: ['alice'], hasVisited: true });
  assert.deepEqual(await group(1, `alice,${dog}`), { groupSize: 2, totalGroupStampings: 2, stampedUserIds: ['alice', dog], hasVisited: true });
  assert.deepEqual(await group(12, `friend,${dog}`, 'friend'), { groupSize: 2, totalGroupStampings: 1, stampedUserIds: [dog], hasVisited: false });
  assert.deepEqual(await group(12, `stranger,${dog}`, 'stranger'), { groupSize: 1, totalGroupStampings: 0, stampedUserIds: [], hasVisited: false });

  const stampGroup = (number, sGroupUserIds, bStampForUser, user = 'alice') => call('stampForGroupWithFeedback',
    { user, method: 'POST', data: { sStampId: uuid(number), bStampForUser, sGroupUserIds } });
  const rows = async number => (await db.run(SELECT.from('hwb.db.Stampings').where({ stamp_ID: uuid(number) })))
    .map(row => [row.createdBy, row.booklet_ID]).sort();
  const [primary] = await booklets();
  const { status, body } = await stampGroup(15, dog, true);
  assert.equal(status, 200);
  const feedback = JSON.parse(body.value);
  assert.equal(feedback.ownVisitIds.length, 1);
  assert.equal(feedback.friendVisitCount, 1);
  assert.deepEqual(await rows(15), [['alice', primary.ID], ['alice', SECOND]].sort());
  // The permission to stamp for a friend covers the friend's booklets, nobody else has it.
  assert.equal((await stampGroup(16, dog, false, 'friend')).status, 200);
  assert.deepEqual(await rows(16), [['alice', SECOND]]);
  assert.equal((await stampGroup(17, dog, true, 'stranger')).status, 403);
  assert.equal((await stampGroup(17, `booklet:${uuid(999)}`, true)).status, 409);
  assert.deepEqual(await rows(17), []);

  // Named as a booklet, the primary one is the person and does not count twice.
  assert.equal((await group(1, `alice,booklet:${primary.ID}`)).groupSize, 1);
  await db.run(DELETE.from('hwb.db.Stampings').where({ stamp_ID: { in: [uuid(15), uuid(16)] } }));
});

test('route planning finds stamps that only a further booklet is missing', async () => {
  const [parking, collected] = [uuid(701), uuid(2)];
  await db.run(INSERT.into('hwb.db.ParkingSpots').entries({ ID: parking, name: 'P', latitude: 51.7, longitude: 10.6 }));
  await db.run(INSERT.into('hwb.db.TravelTimes').entries([[parking, collected, 702], [collected, parking, 703]].map(([fromPoi, toPoi, id]) => ({
    ID: uuid(id), fromPoi, toPoi, durationSeconds: 600, distanceMeters: 800, travelMode: 'walk', positionString: '10.6,51.7,0;10.61,51.71,0' }))));
  const plan = (groupFilterStampings, user) => call(`calculateHikingRoute(${Object.entries({ maxDepth: 4, maxDuration: 3600, maxDistance: 5000,
    latitudeStart: "'51.7'", longitudeStart: "'10.6'", minStampCount: 1, allowDriveInRoute: false,
    groupFilterStampings: `'${encodeURIComponent(groupFilterStampings)}'`, groupMode: "'missing_any'" })
    .map(([key, value]) => `${key}=${value}`).join(',')})`, { user });
  assert.equal((await plan('')).body.results.length, 0);
  const { results } = (await plan(`booklet:${SECOND}`)).body;
  assert.equal(results.length, 1);
  assert.deepEqual([results[0].groupSize, results[0].AverageGroupStampings, results[0].newStampCountForUser], [2, 0.5, 0]);
  assert.equal((await plan(`booklet:${SECOND}`, 'friend')).status, 200);
  assert.equal((await plan(`booklet:${SECOND}`, 'stranger')).status, 403);
});

test('switching the primary booklet switches progress but keeps earned badges', async () => {
  const earned = await badge('prince');
  assert.equal(earned.unlocked, true);
  const [previous] = await booklets();
  await post('setPrimaryStampBooklet', { ID: SECOND });
  assert.deepEqual((await booklets()).map(row => [row.ID, row.isPrimary]), [[SECOND, true], [previous.ID, false]]);
  assert.deepEqual((await visited()).sort(), [uuid(1), uuid(12)]);
  assert.deepEqual(await badge('prince'), earned);
  assert.equal((await badge('silver')).progress[0].current, 2);

  // Reaching the same badge again in the new booklet is not a new badge.
  for (let number = 2; number <= 9; number++) await stamp(number);
  const last = await stamp(10);
  const feedback = JSON.parse((await post('getStampingFeedback', { visitIds: [last.ID] })).value);
  assert.equal(feedback.beforeCount, 10);
  assert.equal(feedback.afterCount, 11);
  assert.deepEqual(feedback.newBadges, []);

  await post('deleteStampBooklet', { ID: previous.ID });
  assert.equal((await db.run(SELECT.from('hwb.db.Stampings').where({ booklet_ID: previous.ID }))).length, 0);
  assert.equal((await booklets()).length, 1);
  assert.equal((await visited()).length, 11);
});

test('an account takeover merges primary booklets and keeps the others', async () => {
  const legacy = 'auth0|legacy';
  await db.run(INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: legacy, name: 'Alt', email: 'takeover@hwb.de', email_verified: true },
    { ID: 'supabase|new', name: 'Neu', email: 'takeover@hwb.de', email_verified: true }]));
  await db.run(INSERT.into('hwb.db.StampBooklets').entries([
    { ID: uuid(601), name: 'Alt', primaryOf: legacy, createdBy: legacy },
    { ID: uuid(602), name: 'Neu', primaryOf: 'supabase|new', createdBy: 'supabase|new' },
    { ID: uuid(603), name: 'Zweites', createdBy: 'supabase|new' }]));
  await db.run(INSERT.into('hwb.db.Stampings').entries([601, 602, 603].map(booklet => ({
    ID: uuid(booklet), stamp_ID: uuid(1), booklet_ID: uuid(booklet), createdBy: booklet === 601 ? legacy : 'supabase|new' }))));
  await db.run(INSERT.into('hwb.db.Stampings').entries({ ID: uuid(604), stamp_ID: uuid(1), createdBy: 'supabase|new' }));
  await db.tx(tx => require('../srv/legacy-account-link').mergeAccountData(tx, 'supabase|new', legacy));
  const rows = await db.run(SELECT.from('hwb.db.StampBooklets').where({ createdBy: legacy }).orderBy('ID'));
  assert.deepEqual(rows.map(row => [row.ID, row.primaryOf]), [[uuid(601), legacy], [uuid(603), null]]);
  const visits = await db.run(SELECT.from('hwb.db.Stampings').where({ createdBy: legacy }).orderBy('ID'));
  assert.deepEqual(visits.map(row => row.booklet_ID), [uuid(601), uuid(601), uuid(603), uuid(601)]);
});

test('visits and notes of others cannot be probed through filters, sorting or nested expansions', async () => {
  const other = "s/createdBy eq 'friend'";
  const leaks = [];
  const [foreign] = await db.run(SELECT.from('hwb.db.Stampings').where({ createdBy: 'friend', booklet_ID: uuid(501) }));
  for (const path of [
    `Stampboxes?$filter=Stampings/any(s:${other})`,
    `Stampboxes?$filter=Stampings/any(s:s/booklet_ID eq ${uuid(501)})`,
    `Stampboxes?$filter=StampNotes/any(s:${other})`,
    'Stampboxes?$orderby=Stampings/createdBy',
    `ParkingSpots?$filter=neighborStamps/any(n:n/neighborStamp/Stampings/any(s:${other}))`,
    'NeighborsStampStamp?$top=1&$expand=neighborStamp($expand=Stampings)',
    'Stampings?$expand=stamp($expand=Stampings)',
    `Stampboxes(${uuid(1)})/Stampings?$filter=stamp/Stampings/any(s:${other})`,
    `Stampboxes(${uuid(14)})?$expand=Stampings($filter=createdBy eq 'friend';$count=true)`,
    `Stampboxes(${uuid(14)})?$expand=Stampings($count=true)`,
    `Stampboxes(${uuid(14)})?$expand=Stampings($orderby=createdBy;$top=1)`,
    `Stampings(${foreign.ID})/stamp`,
    `Stampboxes(${uuid(14)})/Stampings(${foreign.ID})/stamp`,
    `Stampings(${foreign.ID})/stamp/Stampings`,
  ]) leaks.push(...((await call(path)).status === 400 ? [] : [path]));
  assert.deepEqual(leaks, []);
  await ok('Stampboxes?$top=1&$expand=Stampings($select=ID,createdBy),StampNotes');
  await ok(`Stampboxes(${uuid(1)})/Stampings`);
});

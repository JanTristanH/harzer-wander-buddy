const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
for (const id of ['reporter', 'offender', 'admin']) {
  cds.env.requires.auth.users[id] = { password: 'pass', roles: ['authenticated-user', ...(id === 'admin' ? ['admin'] : [])] };
}
const server = cds.test('serve', 'all', '--in-memory');
const { SELECT, INSERT, UPSERT, DELETE } = cds.ql;
const { collectMyData, deleteExpiredReports } = require('../srv/account-privacy');

const call = (path, user, method, body) => fetch(`${server.url}/odata/v4/api/${path}`, { method, body: JSON.stringify(body),
  headers: { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`, 'content-type': 'application/json' } });
const ids = async () => (await SELECT.from('hwb.db.ContentReports').columns('ID')).map(row => row.ID).sort();
async function report(modifiedAt, status = 'resolved') {
  const ID = cds.utils.uuid();
  await INSERT.into('hwb.db.ContentReports').entries({ ID, targetUser: 'offender', createdBy: 'reporter',
    reason: 'Grund', status, createdAt: '2020-01-01T00:00:00.000Z', modifiedAt });
  return ID;
}
const purge = now => deleteExpiredReports(cds.db, new Date(now));

beforeEach(async () => {
  for (const name of ['ContentReports', 'StampNotices']) await DELETE.from(`hwb.db.${name}`);
});

test('closed reports expire after 12 months, open reports never; repeated runs are harmless', async () => {
  const before = await report('2027-03-10T12:00:00.001Z');
  const open = await report('2020-01-01T00:00:00.000Z', 'open');
  await report('2027-03-10T11:59:59.999Z');
  assert.equal(await purge('2028-03-10T12:00:00.000Z'), 1);
  assert.deepEqual(await ids(), [before, open].sort());
  assert.equal(await purge('2028-03-10T12:00:00.000Z'), 0);
  assert.deepEqual(await ids(), [before, open].sort());
});

test('a leap day does not shorten the period', async () => {
  await report('2027-03-01T00:00:00.000Z');
  assert.equal(await purge('2028-02-29T23:00:00.000Z'), 0);
  assert.equal(await purge('2028-03-01T00:00:00.001Z'), 1);
});

test('one run deletes at most 100 reports', async () => {
  await INSERT.into('hwb.db.ContentReports').entries(Array.from({ length: 101 }, () => ({ ID: cds.utils.uuid(),
    targetUser: 'offender', reason: 'Grund', status: 'resolved', modifiedAt: '2020-01-01T00:00:00.000Z' })));
  assert.equal(await purge('2028-01-01T00:00:00.000Z'), 100);
  assert.equal(await purge('2028-01-01T00:00:00.000Z'), 1);
});

test('only closed community notices expire; official ones keep suppressing imports', async () => {
  const [stamp] = await SELECT.from('hwb.db.Stampboxes').columns('ID').limit(1);
  const stamp_ID = stamp?.ID ?? cds.utils.uuid();
  if (!stamp) await INSERT.into('hwb.db.Stampboxes').entries({ ID: stamp_ID, number: '1', name: 'Test' });
  const rows = [['community', 'pending'], ['community', 'approved'], ['community', 'rejected'], ['community', 'resolved'],
    ['official', 'removed'], ['official', 'resolved']].map(([source, status]) => ({ ID: cds.utils.uuid(), stamp_ID,
    kind: 'defect', message: 'Stempel fehlt.', source, status, createdBy: 'reporter', modifiedAt: '2020-01-01T00:00:00.000Z' }));
  await INSERT.into('hwb.db.StampNotices').entries(rows);
  assert.equal(await purge('2020-12-31T23:59:59.999Z'), 0);
  assert.equal(await purge('2021-01-01T00:00:00.001Z'), 2);
  const left = await SELECT.from('hwb.db.StampNotices').columns('source', 'status').where({ ID: { in: rows.map(row => row.ID) } });
  assert.deepEqual(left.map(row => `${row.source}:${row.status}`).sort(),
    ['community:approved', 'community:pending', 'official:removed', 'official:resolved']);
});

test('an admin closes an unfounded report once, without touching the profile', async () => {
  const profile = () => SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'offender' });
  await UPSERT.into('hwb.db.ExternalUsers').entries({ ID: 'offender', name: 'Name' });
  const before = await profile();
  const ID = await report('2020-01-01T00:00:00.000Z', 'open');
  assert.equal((await call('closeReport', 'reporter', 'POST', { reportId: ID })).status, 403);
  assert.equal((await call('closeReport', 'admin', 'POST', { reportId: ID })).status, 200);
  const closed = await SELECT.one.from('hwb.db.ContentReports').where({ ID });
  assert.equal(closed.status, 'resolved');
  assert.ok(Date.now() - Date.parse(closed.modifiedAt) < 60000);
  assert.deepEqual(await profile(), before);
  // Recorded without a mail and not disclosed to the reported person.
  const [decision] = await SELECT.from('hwb.db.ModerationDecisions').where({ reportId: ID });
  assert.deepEqual([decision.targetUser, decision.measure, decision.deliveryStatus], ['offender', 'no_action', 'not_required']);
  assert.deepEqual((await collectMyData(cds.db, 'offender')).ModerationDecisions, []);
  // A second click must not restart the retention period.
  assert.equal((await call('closeReport', 'admin', 'POST', { reportId: ID })).status, 409);
  assert.equal((await SELECT.one.from('hwb.db.ContentReports').where({ ID })).modifiedAt, closed.modifiedAt);
});

test('moderation and reopening restart the period; a run keeps blocks, profiles and tours', async () => {
  await UPSERT.into('hwb.db.ExternalUsers').entries(['reporter', 'offender'].map(ID => ({ ID, name: ID })));
  await INSERT.into('hwb.db.Tours').entries({ ID: cds.utils.uuid(), name: 'Tour', createdBy: 'offender' });
  await INSERT.into('hwb.db.UserBlocks').entries({ fromUser: 'reporter', toUser: 'offender', createdAt: '2020-01-01T00:00:00.000Z' });
  const old = '2020-01-01T00:00:00.000Z';
  const closedNow = await report(old, 'open');
  const reopened = await report(old);
  await report(old);
  assert.equal((await call('moderateReportedUser', 'admin', 'POST', { reportId: closedNow, reason: 'Der Inhalt verstößt gegen die Nutzungshinweise.' })).status, 200);
  assert.equal((await call(`ContentReports(${reopened})`, 'admin', 'PATCH', { status: 'open' })).status, 200);

  assert.equal(await deleteExpiredReports(cds.db), 1);
  assert.deepEqual(await ids(), [closedNow, reopened].sort());

  // Closing again counts from now, not from the first closing.
  assert.equal((await call(`ContentReports(${reopened})`, 'admin', 'PATCH', { status: 'resolved' })).status, 200);
  assert.equal(await deleteExpiredReports(cds.db), 0);

  for (const [entity, where] of [['UserBlocks', { fromUser: 'reporter' }], ['ExternalUsers', { ID: 'offender' }],
    ['ExternalUsers', { ID: 'reporter' }], ['Tours', { createdBy: 'offender' }]]) {
    assert.equal((await SELECT.from(`hwb.db.${entity}`).where(where)).length, 1, entity);
  }
  // Lifting a block deletes the row at once.
  assert.equal((await call('unblockUser', 'reporter', 'POST', { targetUser: 'offender' })).status, 200);
  assert.equal((await SELECT.from('hwb.db.UserBlocks')).length, 0);
});

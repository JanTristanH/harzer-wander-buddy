const assert = require('node:assert/strict');
const { test, before } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
for (const id of ['owner', 'viewer', 'reporter', 'admin']) {
  cds.env.requires.auth.users[id] = { password: 'pass', roles: ['authenticated-user', ...(id === 'admin' ? ['admin'] : [])] };
}
const server = cds.test('serve', 'all', '--in-memory');
const { SELECT, INSERT } = cds.ql;
const { containsBlockedTerm } = require('../srv/content-filter');

const request = (path, user, options = {}) => fetch(`${server.url}/odata/v4/api/${path}`, {
  ...options, headers: { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`,
    'content-type': 'application/json', ...options.headers },
});
const patch = (path, user, body) => request(path, user, { method: 'PATCH', body: JSON.stringify(body) });
const post = (path, user, body) => request(path, user, { method: 'POST', body: JSON.stringify(body) });
const pictureUrl = id => `https://hwb.example/odata/v2/api/Attachments/${id}/content`;
const APPROVED = 'https://hwb.example/approved.png';
async function profileAs(user, id = 'owner') {
  const response = await request(`Users('${id}')?$select=ID,name,picture,pictureInReview`, user);
  return response.status === 200 ? response.json() : { status: response.status };
}

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'owner', name: 'Owner', picture: APPROVED, onboardingCompleted: true },
    { ID: 'viewer', name: 'Viewer', onboardingCompleted: true },
    { ID: 'reporter', name: 'Reporter', onboardingCompleted: true },
  ]);
});

test('name filter blocks offensive names, also disguised ones, and keeps ordinary names', () => {
  for (const name of ['Hitler Fan', 'F.i.c.k dich', 'H1tler', 'fuuuuck', 'Nazi Tour', 'Scheiße', 'Arsch'])
    assert.equal(containsBlockedTerm(name), true, name);
  for (const name of ['Hasselfelde Runde', 'Scunthorpe', 'Sascha', 'Torpedo', 'Therapist', 'Hurenberg', 'Tour Sa 12.5.'])
    assert.equal(containsBlockedTerm(name), false, name);
});

test('blocked profile and tour names are rejected before they are published', async () => {
  let response = await patch("Users('owner')", 'owner', { name: 'Sieg Heil' });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /nicht zulässigen Begriff/);
  assert.equal((await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'owner' })).name, 'Owner');

  response = await post('Tours', 'owner', { name: 'Fick-Tour' });
  assert.equal(response.status, 400);
  response = await post('Tours', 'owner', { name: 'Brockenrunde' });
  assert.equal(response.status, 201);
  const tour = await response.json();
  response = await patch(`Tours(${tour.ID})`, 'owner', { name: 'Hurensohn Runde' });
  assert.equal(response.status, 400);
  assert.equal((await SELECT.one.from('hwb.db.Tours').where({ ID: tour.ID })).name, 'Brockenrunde');
});

test('a second account sees a new profile picture only after admin approval', async () => {
  const first = pictureUrl(cds.utils.uuid());
  let response = await patch("Users('owner')", 'owner', { name: 'Brockenfan', picture: first });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.picture, first);
  assert.equal(saved.pictureInReview, true);

  // Before approval: the owner sees the new picture, everyone else the approved one.
  const seen = await profileAs('viewer');
  assert.deepEqual([seen.name, seen.picture, seen.pictureInReview], ['Brockenfan', APPROVED, false]);
  assert.equal((await profileAs('owner')).picture, first);
  const own = await (await request('getCurrentUser()', 'owner')).json();
  assert.equal(own.picture, first);
  assert.equal(own.pictureInReview, true);
  assert.equal(own.pendingPicture, undefined);
  // Saving the name again with the shown picture keeps the review request unchanged.
  assert.equal((await patch("Users('owner')", 'owner', { name: 'Brockenfan', picture: first })).status, 200);

  assert.equal((await request('PendingProfilePictures', 'viewer')).status, 403);
  const queue = (await (await request('PendingProfilePictures', 'admin')).json()).value;
  assert.deepEqual(queue.map(row => [row.ID, row.pendingPicture, row.picture]), [['owner', first, APPROVED]]);

  response = await post('reviewProfilePicture', 'viewer', { userId: 'owner', picture: first, approve: true });
  assert.equal(response.status, 403);
  // An admin approves only the picture they looked at.
  response = await post('reviewProfilePicture', 'admin', { userId: 'owner', picture: APPROVED, approve: true });
  assert.equal(response.status, 409);
  response = await post('reviewProfilePicture', 'admin', { userId: 'owner', picture: first, approve: true });
  assert.equal(response.status, 200);

  // After approval: the second account sees the new picture.
  assert.equal((await profileAs('viewer')).picture, first);
  assert.equal((await profileAs('owner')).pictureInReview, false);
  assert.equal((await (await request('PendingProfilePictures', 'admin')).json()).value.length, 0);
});

test('a rejected picture is deleted and never shown to others', async () => {
  const approved = (await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'owner' })).picture;
  const attachmentId = cds.utils.uuid();
  await INSERT.into('hwb.db.Attachments_local').entries({ ID: attachmentId, createdBy: 'owner',
    content: Buffer.from('image'), mimeType: 'image/png' });
  const rejected = pictureUrl(attachmentId);
  assert.equal((await patch("Users('owner')", 'owner', { picture: rejected })).status, 200);
  assert.equal((await profileAs('viewer')).picture, approved);

  const response = await post('reviewProfilePicture', 'admin', { userId: 'owner', picture: rejected, approve: false });
  assert.equal(response.status, 200);
  assert.ok(!await SELECT.one.from('hwb.db.Attachments_local').where({ ID: attachmentId }));
  assert.equal((await profileAs('viewer')).picture, approved);
  assert.equal((await profileAs('owner')).picture, approved);

  // Removing the own picture needs no review.
  assert.equal((await patch("Users('owner')", 'owner', { picture: null })).status, 200);
  assert.equal((await profileAs('viewer')).picture ?? null, null);
});

test('names and pictures from the login provider are filtered and held for review', async () => {
  const { upsertExternalUser } = require('../srv/auth-utils');
  const providerPicture = 'https://provider.example/avatar.png';
  assert.equal(await upsertExternalUser({ sub: 'oauth-user', name: 'Arschloch', nickname: 'Hitler88',
    email: 'max.muster@example.com', picture: providerPicture }), true);
  let row = await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'oauth-user' });
  assert.equal(row.name, 'Max Muster');
  assert.equal(row.picture, null);
  assert.equal(row.pendingPicture, providerPicture);

  await upsertExternalUser({ sub: 'oauth-rude-mail', email: 'fick.dich@example.com' });
  assert.equal((await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'oauth-rude-mail' })).name, 'Wanderbuddy');

  const response = await post('reviewProfilePicture', 'admin', { userId: 'oauth-user', picture: providerPicture, approve: false });
  assert.equal(response.status, 200);
  // The next login sync must not queue the rejected provider picture again.
  require('../srv/auth-utils').clearExternalUserCaches('oauth-user');
  await upsertExternalUser({ sub: 'oauth-user', email: 'max.muster@example.com', picture: providerPicture });
  row = await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'oauth-user' });
  assert.equal(row.picture, null);
  assert.equal(row.pendingPicture, null);
});

test('reporting and blocking keep working next to the review', async () => {
  let response = await post('reportUser', 'reporter', { targetUser: 'owner', reason: 'Anstößiger Name' });
  assert.equal(response.status, 200);
  response = await post('blockUser', 'reporter', { targetUser: 'owner' });
  assert.equal(response.status, 200);
  assert.equal((await profileAs('reporter')).status, 404);
  const report = await SELECT.one.from('hwb.db.ContentReports').where({ targetUser: 'owner' });
  await patch("Users('owner')", 'owner', { picture: pictureUrl(cds.utils.uuid()) });
  response = await post('moderateReportedUser', 'admin', { reportId: report.ID });
  assert.equal(response.status, 200);
  const owner = await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'owner' });
  assert.equal(owner.pendingPicture, null);
  assert.equal(owner.contentRestricted, true);
});

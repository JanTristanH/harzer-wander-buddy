const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
const sharp = require('sharp');
for (const id of ['owner', 'viewer', 'reporter', 'other', 'avatar-a', 'avatar-b', 'old-app', 'admin']) {
  cds.env.requires.auth.users[id] = { password: 'pass', roles: ['authenticated-user', ...(id === 'admin' ? ['admin'] : [])] };
}
const server = cds.test('serve', 'all', '--in-memory');
const { SELECT, INSERT, UPDATE } = cds.ql;
const { containsBlockedTerm } = require('../srv/content-filter');
const pictures = require('../srv/profile-pictures');
const { AVATARS } = require('../srv/default-avatars');

const auth = user => `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`;
const call = (version, route, user, options = {}) => fetch(`${server.url}/odata/${version}/api/${route}`, {
  ...options, headers: { authorization: auth(user), 'content-type': 'application/json', ...options.headers },
});
const request = (route, user, options) => call('v4', route, user, options);
const patch = (route, user, body) => request(route, user, { method: 'PATCH', body: JSON.stringify(body) });
const post = (route, user, body) => request(route, user, { method: 'POST', body: JSON.stringify(body) });
const APPROVED = 'https://hwb.example/approved.png';
const row = id => SELECT.one.from('hwb.db.ExternalUsers').where({ ID: id });
const fileExists = async id => !!await SELECT.one.from('hwb.db.Attachments_local').columns('ID').where({ ID: id });
let color = 0;
const png = () => sharp({ create: { width: 16, height: 16, channels: 3, background: { r: color++ % 255, g: 80, b: 40 } } })
  .png().toBuffer();

// Same two steps as the app: create the attachment, then upload its bytes.
async function upload(user, { filename = 'me.png', bytes } = {}) {
  const created = await post('Attachments', user, { filename, mimeType: 'image/png' });
  assert.equal(created.status, 201, await created.clone().text());
  const { ID } = await created.json();
  const put = await request(`Attachments(${ID})/content`, user, { method: 'PUT', body: bytes ?? await png(),
    headers: { 'content-type': 'image/png' } });
  assert.equal(put.status, 204, await put.text());
  return ID;
}
// Media reads through OData V4 and through the V2 adapter the app uses for pictures.
async function mediaStatus(user, id) {
  const v4 = (await request(`Attachments(${id})/content`, user)).status;
  const v2 = (await call('v2', `Attachments/${id}/content`, user)).status;
  assert.equal(v2, v4, `V2 and V4 agree for ${user}`);
  return v4;
}
async function profileAs(user, id = 'owner') {
  const response = await request(`Users('${id}')?$select=ID,name,picture,pictureInReview`, user);
  return response.status === 200 ? response.json() : { status: response.status };
}
async function queueEntry(id) {
  const queue = (await (await request('PendingProfilePictures', 'admin')).json()).value;
  return queue.find(entry => entry.ID === id);
}
const review = (entry, approve, user = 'admin') => post('reviewProfilePicture', user,
  { userId: entry.ID, picture: entry.pendingPicture, hash: entry.pendingPictureHash, approve,
    reason: 'Der Inhalt verstößt gegen die Nutzungshinweise.' });

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'owner', name: 'Owner', picture: APPROVED, onboardingCompleted: true },
    { ID: 'viewer', name: 'Viewer', onboardingCompleted: true },
    { ID: 'reporter', name: 'Reporter', onboardingCompleted: true },
    { ID: 'other', name: 'Other', onboardingCompleted: true },
    { ID: 'admin', name: 'Admin', onboardingCompleted: true },
  ]);
});

test('name filter blocks offensive names, also disguised ones, and keeps ordinary names', () => {
  for (const name of ['Hitler Fan', 'F.i.c.k dich', 'f i c k', 'H1tler', 'fuuuuck', 'niiigger', 'Fu-cker', 'Sieg Heil', 'Arsch!', 'Nazi88', 'Sex!', 'Nazi Tour', 'Scheiße', 'Arsch', 'n1gger'])
    assert.equal(containsBlockedTerm(name), true, name);
  for (const name of ['Wernigerode', 'Knut Teichmann', 'Jan Eger', 'Hasselfelde Runde', 'Scunthorpe', 'Sascha',
    'Torpedo', 'Therapist', 'Hurenberg', 'Tour Sa 12.5.', 'Johnny Depp',
    // A term that only appears across a word boundary is not one.
    'Ralf Uckermann', 'Rolf Icken', 'Opus Sylt', 'Fisch-Lampe', 'Sieg Heilbronn'])
    assert.equal(containsBlockedTerm(name), false, name);
});

test('no stamp, parking spot, tour or catalogue name from the seeds is blocked', () => {
  const root = path.join(__dirname, '..');
  const names = new Set();
  for (const file of ['hwb.db.Stampboxes.csv', 'hwb.db.ParkingSpots.csv', 'hwb.db.Tours.csv']) {
    const rows = parseCsv(fs.readFileSync(path.join(root, 'db/doNotDeploy-data', file), 'utf8'));
    const column = rows[0].indexOf('name');
    for (const cells of rows.slice(1)) if (cells[column]) names.add(cells[column]);
  }
  const walk = value => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string' && /name|title|label/i.test(key)) names.add(item);
      else walk(item);
    }
  };
  for (const file of ['catalogue/special-stamps.json', 'catalog/theme-booklets.json']) {
    walk(JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')));
  }
  assert.ok(names.size > 500, `only ${names.size} names read`);
  assert.deepEqual([...names].filter(containsBlockedTerm), []);
});

function parseCsv(text) {
  const rows = [];
  let cells = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (char === '"') quoted = false; else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { cells.push(cell); cell = ''; }
    else if (char === '\n') { cells.push(cell); rows.push(cells); cells = []; cell = ''; }
    else cell += char;
  }
  return rows;
}

test('blocked profile and tour names are rejected before they are published', async () => {
  let response = await patch("Users('owner')", 'owner', { name: 'Sieg Heil' });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /nicht zulässigen Begriff/);
  assert.equal((await row('owner')).name, 'Owner');
  response = await post('Tours', 'owner', { name: 'Fick-Tour' });
  assert.equal(response.status, 400);
  response = await post('Tours', 'owner', { name: 'Brockenrunde' });
  assert.equal(response.status, 201);
  const tour = await response.json();
  response = await patch(`Tours(${tour.ID})`, 'owner', { name: 'Hurensohn Runde' });
  assert.equal(response.status, 400);
  assert.equal((await SELECT.one.from('hwb.db.Tours').where({ ID: tour.ID })).name, 'Brockenrunde');
});

test('a submitted picture stays private and unchangeable until an admin approves it', async () => {
  const id = await upload('owner');
  // Uploaded but not approved: only the owner (and admins) can read the bytes, also in lists.
  assert.equal(await mediaStatus('viewer', id), 404);
  assert.equal(await mediaStatus('owner', id), 200);
  assert.equal(await mediaStatus('admin', id), 200);
  const listed = (await (await request('Attachments?$select=ID', 'viewer')).json()).value;
  assert.equal(listed.some(file => file.ID === id), false);

  let response = await patch("Users('owner')", 'owner', { name: 'Brockenfan',
    picture: `https://hwb.example/odata/v2/api/Attachments/${id}/content` });
  assert.equal(response.status, 200, await response.clone().text());
  const saved = await response.json();
  assert.equal(saved.picture, `/odata/v2/api/Attachments/${id}/content`);
  assert.equal(saved.pictureInReview, true);

  // The submitted bytes and the moderation fields cannot be changed by the owner.
  response = await request(`Attachments(${id})/content`, 'owner', { method: 'PUT', body: await png(),
    headers: { 'content-type': 'image/png' } });
  assert.equal(response.status, 409);
  assert.ok([400, 409].includes((await patch(`Attachments(${id})`, 'owner', { submittedAt: null })).status));
  assert.ok((await SELECT.one.from('hwb.db.Attachments_local').columns('submittedAt').where({ ID: id })).submittedAt);
  await patch("Users('owner')", 'owner', { pictureAttachment: id, pendingPictureHash: 'x', pictureOptOut: true });
  const stored = await row('owner');
  assert.equal(stored.pictureAttachment, null);
  assert.equal(stored.pictureOptOut, false);
  assert.equal(stored.pendingPictureAttachment, id);

  // Before approval: others keep the approved picture everywhere, the owner sees the new one.
  const seen = await profileAs('viewer');
  assert.deepEqual([seen.name, seen.picture, seen.pictureInReview], ['Brockenfan', APPROVED, false]);
  assert.equal((await profileAs('owner')).picture, saved.picture);
  const own = await (await request('getCurrentUser()', 'owner')).json();
  assert.deepEqual([own.picture, own.pictureInReview, own.pendingPictureHash], [saved.picture, true, undefined]);
  const tour = await (await post('Tours', 'owner', { name: 'Runde zum Expand' })).json();
  const expanded = await (await request(`Tours(${tour.ID})?$expand=creator($select=picture)`, 'viewer')).json();
  assert.equal(expanded.creator.picture, APPROVED);
  assert.equal(await mediaStatus('viewer', id), 404);

  // Saving again with the shown picture keeps the request unchanged.
  assert.equal((await patch("Users('owner')", 'owner', { name: 'Brockenfan', picture: saved.picture })).status, 200);
  assert.equal((await row('owner')).pendingPictureAttachment, id);

  assert.equal((await request('PendingProfilePictures', 'viewer')).status, 403);
  const entry = await queueEntry('owner');
  assert.equal(entry.pendingPicture, saved.picture);
  assert.equal((await review(entry, true, 'viewer')).status, 403);
  assert.equal((await review({ ...entry, pendingPictureHash: 'f'.repeat(64) }, true)).status, 409);
  assert.equal((await review(entry, true)).status, 200);

  // After approval: the second account sees and can load the new picture.
  assert.equal((await profileAs('viewer')).picture, saved.picture);
  assert.equal(await mediaStatus('viewer', id), 200);
  assert.equal((await profileAs('owner')).pictureInReview, false);
  assert.equal(await queueEntry('owner'), undefined);
});

test('only own, unsubmitted uploads can be submitted', async () => {
  const foreign = await upload('other');
  const response = await patch("Users('owner')", 'owner', { picture: `/odata/v2/api/Attachments/${foreign}/content` });
  assert.equal(response.status, 400);
  // Other URLs (such as the login provider picture the app knows) are never published,
  // but do not block saving the name.
  const before = await row('owner');
  assert.equal((await patch("Users('owner')", 'owner', { name: 'Brockenfan', picture: 'https://evil.example/x.png' })).status, 200);
  const after = await row('owner');
  assert.deepEqual([after.picture, after.pendingPicture], [before.picture, before.pendingPicture]);
});
const locked = async id => (await SELECT.one.from('hwb.db.Attachments_local').columns('submittedAt').where({ ID: id }))?.submittedAt;

test('a rejection deletes only the submitted file and keeps the approved picture', async () => {
  const approved = (await row('owner')).pictureAttachment;
  const replaced = await upload('owner');
  await patch("Users('owner')", 'owner', { picture: `/odata/v4/api/Attachments(${replaced})/content` });
  const rejected = await upload('owner');
  await patch("Users('owner')", 'owner', { picture: `/odata/v2/api/Attachments/${rejected}/content` });
  // Choosing another picture before the review withdraws the first one: it stays private
  // to the owner and unlocked, so onboarding can offer it again.
  assert.equal(await fileExists(replaced), true);
  assert.equal(await locked(replaced), null);
  assert.equal(await mediaStatus('viewer', replaced), 404);

  // Submitting the approved picture again only withdraws the pending one; it is not deleted.
  const entry = await queueEntry('owner');
  assert.equal(entry.pendingPicture, `/odata/v2/api/Attachments/${rejected}/content`);
  assert.equal((await review(entry, false)).status, 200);
  assert.equal(await fileExists(rejected), false);
  assert.equal(await fileExists(approved), true);
  assert.equal(await mediaStatus('viewer', approved), 200);
  assert.equal((await profileAs('owner')).picture, `/odata/v2/api/Attachments/${approved}/content`);
});

test('changed bytes after submission are not approved', async () => {
  const id = await upload('owner');
  await patch("Users('owner')", 'owner', { picture: `/odata/v2/api/Attachments/${id}/content` });
  const entry = await queueEntry('owner');
  // Simulates a write that bypasses the service rules.
  await UPDATE('hwb.db.Attachments_local').set({ content: await png() }).where({ ID: id });
  assert.equal((await review(entry, true)).status, 409);
  assert.equal(await mediaStatus('viewer', id), 404);
  // Withdraw it again for the following tests.
  await patch("Users('owner')", 'owner', { picture: (await row('owner')).picture });
  assert.equal((await row('owner')).pendingPicture, null);
  assert.equal(await locked(id), null);
});

test('removing the picture is immediate and stops later provider imports', async () => {
  const approved = (await row('owner')).pictureAttachment;
  assert.equal((await patch("Users('owner')", 'owner', { picture: null })).status, 200);
  const stored = await row('owner');
  assert.deepEqual([stored.picture, stored.pictureAttachment, stored.pictureOptOut], [null, null, true]);
  assert.equal(await locked(approved), null);
  assert.equal(await mediaStatus('viewer', approved), 404);
  const fetchImpl = () => assert.fail('no import after "no picture"');
  assert.equal(await pictures.importProviderPicture('owner', 'https://lh3.googleusercontent.com/a/owner', { fetchImpl }), false);
});

test('names and pictures from the login provider are filtered, copied and held for review', async () => {
  const { upsertExternalUser } = require('../srv/auth-utils');
  assert.equal(await upsertExternalUser({ sub: 'oauth-user', name: 'Arschloch', nickname: 'Hitler88',
    email: 'max.muster@example.com', picture: 'https://provider.example/avatar.png' }), true);
  let user = await row('oauth-user');
  assert.deepEqual([user.name, user.picture, user.pendingPicture], ['Max Muster', null, null]);
  await upsertExternalUser({ sub: 'oauth-rude-mail', email: 'fick.dich@example.com' });
  assert.equal((await row('oauth-rude-mail')).name, 'Wanderbuddy');

  // The provider picture is copied once into an own, locked attachment.
  const url = 'https://lh3.googleusercontent.com/a/oauth-user';
  const bytes = await png();
  let fetched = 0;
  const fetchImpl = async () => {
    fetched++;
    return new Response(bytes, { headers: { 'content-type': 'image/png', 'content-length': String(bytes.length) } });
  };
  assert.equal(await pictures.importProviderPicture('oauth-user', 'http://lh3.googleusercontent.com/a/x', { fetchImpl }), false);
  assert.equal(await pictures.importProviderPicture('oauth-user', url, { fetchImpl }), true);
  user = await row('oauth-user');
  assert.equal(user.picture, null);
  const file = await SELECT.one.from('hwb.db.Attachments_local').columns('createdBy', 'submittedAt')
    .where({ ID: user.pendingPictureAttachment });
  assert.equal(file.createdBy, 'oauth-user');
  assert.ok(file.submittedAt);
  assert.equal(await mediaStatus('viewer', user.pendingPictureAttachment), 404);

  const entry = await queueEntry('oauth-user');
  assert.equal((await review(entry, false)).status, 200);
  assert.equal(await fileExists(user.pendingPictureAttachment), false);
  // The next login does not import the rejected picture again.
  assert.equal(await pictures.importProviderPicture('oauth-user', url, { fetchImpl }), false);
  assert.equal(fetched, 1);
  assert.equal((await row('oauth-user')).pendingPicture, null);
});

test('an account takeover keeps the review state and a restriction removes pending pictures', async () => {
  const { linkLegacyAccount } = require('../srv/legacy-account-link');
  const login = id => ({ id, attr: { providerSubject: `supabase-${id}`, email: `${id}@takeover.example`, emailVerified: true } });
  const fileFor = async owner => {
    const ID = cds.utils.uuid();
    await INSERT.into('hwb.db.Attachments_local').entries({ ID, createdBy: owner, content: await png(),
      mimeType: 'image/png', submittedAt: new Date().toISOString() });
    return ID;
  };
  // Pending picture and a rejected provider picture move to the legacy profile.
  const pending = await fileFor('new-a');
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'auth0|legacy-a', email: 'new-a@takeover.example', name: 'Alt A' },
    { ID: 'new-a', email: 'new-a@takeover.example', name: 'Neu A', pendingPicture: pictures.canonicalPath(pending),
      pendingPictureAttachment: pending, pendingPictureHash: 'h', pendingPictureSince: new Date().toISOString(),
      providerPictureSource: 'https://lh3.googleusercontent.com/a/rejected' },
  ]);
  await cds.tx(tx => linkLegacyAccount(tx, login('new-a')));
  let legacy = await row('auth0|legacy-a');
  assert.equal(legacy.pendingPictureAttachment, pending);
  assert.equal(legacy.providerPictureSource, 'https://lh3.googleusercontent.com/a/rejected');
  assert.equal((await SELECT.one.from('hwb.db.Attachments_local').where({ ID: pending })).createdBy, 'auth0|legacy-a');

  // A restriction from the new login clears approved and pending pictures of the merged profile.
  const shown = await fileFor('auth0|legacy-b');
  const waiting = await fileFor('auth0|legacy-b');
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'auth0|legacy-b', email: 'new-b@takeover.example', name: 'Alt B', picture: pictures.canonicalPath(shown),
      pictureAttachment: shown, pendingPicture: pictures.canonicalPath(waiting), pendingPictureAttachment: waiting,
      pendingPictureHash: 'h' },
    { ID: 'new-b', email: 'new-b@takeover.example', name: 'Neu B', contentRestricted: true },
  ]);
  await cds.tx(tx => linkLegacyAccount(tx, login('new-b')));
  legacy = await row('auth0|legacy-b');
  assert.deepEqual([legacy.contentRestricted, legacy.picture, legacy.pictureAttachment, legacy.pendingPicture],
    [true, null, null, null]);
  assert.equal(await mediaStatus('viewer', shown), 404);
});

test('the own data export contains the own moderation state', async () => {
  const exported = JSON.parse((await (await post('exportMyData', 'owner', {})).json()).value);
  for (const key of ['pictureOptOut', 'pendingPicture', 'pictureAttachment', 'providerPictureSource', 'contentRestricted']) {
    assert.ok(key in exported.profile, key);
  }
});

test('reporting, blocking and moderation keep working next to the review', async () => {
  const id = await upload('owner');
  await patch("Users('owner')", 'owner', { picture: pictures.canonicalPath(id) });
  const entry = await queueEntry('owner');
  let response = await post('reportUser', 'reporter', { targetUser: 'owner', reason: 'Anstößiger Name' });
  assert.equal(response.status, 200);
  response = await post('blockUser', 'reporter', { targetUser: 'owner' });
  assert.equal(response.status, 200);
  assert.equal((await profileAs('reporter')).status, 404);
  const report = await SELECT.one.from('hwb.db.ContentReports').where({ targetUser: 'owner' });
  response = await post('moderateReportedUser', 'admin', { reportId: report.ID, reason: 'Der Inhalt verstößt gegen die Nutzungshinweise.' });
  assert.equal(response.status, 200);
  const owner = await row('owner');
  assert.deepEqual([owner.pendingPicture, owner.contentRestricted], [null, true]);
  assert.equal(await fileExists(id), false);
  // A restricted profile cannot get a picture approved.
  await UPDATE('hwb.db.ExternalUsers').set({ pendingPicture: entry.pendingPicture, pendingPictureAttachment: id,
    pendingPictureHash: entry.pendingPictureHash }).where({ ID: 'owner' });
  assert.equal((await review(entry, true)).status, 409);
});

test('pictures uploaded before the review stay visible after the deployment', async () => {
  const ID = cds.utils.uuid();
  await INSERT.into('hwb.db.Attachments_local').entries({ ID, createdBy: 'other', content: await png(), mimeType: 'image/png' });
  await UPDATE('hwb.db.ExternalUsers').set({ picture: `https://old-host.example/odata/v2/api/Attachments/${ID}/content` })
    .where({ ID: 'other' });
  assert.equal(await mediaStatus('viewer', ID), 404);
  assert.ok(await pictures.backfillApprovedPictures() >= 1);
  assert.equal((await row('other')).pictureAttachment, ID);
  assert.equal(await mediaStatus('viewer', ID), 200);
  // The backfilled picture is locked like a reviewed one.
  const response = await request(`Attachments(${ID})/content`, 'other', { method: 'PUT', body: await png(),
    headers: { 'content-type': 'image/png' } });
  assert.equal(response.status, 409);
});

test('profile pictures that others cannot read are counted at the start, without naming accounts', async (t) => {
  const foreign = cds.utils.uuid();
  await INSERT.into('hwb.db.Attachments_local').entries({ ID: foreign, createdBy: 'owner', content: await png(), mimeType: 'image/png' });
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'lost-picture', name: 'Lost', picture: `/odata/v2/api/Attachments/${cds.utils.uuid()}/content` },
    { ID: 'foreign-picture', name: 'Foreign', picture: `/odata/v2/api/Attachments/${foreign}/content` },
  ]);
  const warnings = t.mock.method(console, 'warn', () => {});
  await pictures.backfillApprovedPictures();
  assert.deepEqual(warnings.mock.calls.map(call => call.arguments[0]),
    ['Profile pictures not readable for others: 1 without stored image, 1 owned by another account.']);
  assert.equal(await mediaStatus('viewer', foreign), 404);
});

const avatarFile = name => path.join(__dirname, '../catalogue/avatars', `${name}.webp`);

test('the server avatars are the images and IDs of the app', { skip: !fs.existsSync(path.join(__dirname, '../../../app/lib')) }, () => {
  const app = path.join(__dirname, '../../../app');
  const source = fs.readFileSync(path.join(app, 'lib/default-avatars.ts'), 'utf8');
  for (const [name, id] of Object.entries(AVATARS)) {
    assert.ok(source.includes(`${name.toUpperCase()} = '${id}'`), name);
    assert.ok(fs.readFileSync(avatarFile(name)).equals(fs.readFileSync(path.join(app, `assets/images/avatars/${name}.webp`))), name);
  }
});

test('a default avatar is published at once from the server original, not from client bytes', async () => {
  const users = ['avatar-a', 'avatar-b'];
  await INSERT.into('hwb.db.ExternalUsers').entries(users.map(ID => ({ ID, name: ID, onboardingCompleted: true })));
  // Somebody occupies the fixed ID with an own image before the avatar is used for the first time.
  await INSERT.into('hwb.db.Attachments_local').entries({ ID: AVATARS.fox, createdBy: 'viewer', content: await png(), mimeType: 'image/png' });
  const waiting = await upload('avatar-a');
  await patch("Users('avatar-a')", 'avatar-a', { picture: pictures.canonicalPath(waiting) });
  assert.ok(await queueEntry('avatar-a'));

  for (const user of users) {
    const response = await patch(`Users('${user}')`, user, { picture: `https://hwb.example${pictures.canonicalPath(AVATARS.fox)}` });
    assert.equal(response.status, 200, await response.clone().text());
    const seen = await profileAs('viewer', user);
    assert.deepEqual([seen.picture, seen.pictureInReview], [pictures.canonicalPath(AVATARS.fox), false]);
    assert.equal(await queueEntry(user), undefined);
  }
  assert.equal(await locked(waiting), null);
  assert.equal(await mediaStatus('viewer', waiting), 404);
  const media = await call('v2', `Attachments/${AVATARS.fox}/content`, 'viewer');
  assert.equal(media.status, 200);
  assert.ok(Buffer.from(await media.arrayBuffer()).equals(fs.readFileSync(avatarFile('fox'))));

  // The shared image cannot be changed and survives a user switching away or being moderated.
  const change = { method: 'PUT', body: await png(), headers: { 'content-type': 'image/png' } };
  for (const user of ['avatar-a', 'viewer', 'admin']) {
    assert.ok((await request(`Attachments(${AVATARS.fox})/content`, user, change)).status >= 400, user);
  }
  assert.equal((await patch("Users('avatar-a')", 'avatar-a', { picture: null })).status, 200);
  assert.ok(await locked(AVATARS.fox));
  assert.equal(await mediaStatus('viewer', AVATARS.fox), 200);
  await INSERT.into('hwb.db.ContentReports').entries({ ID: cds.utils.uuid(), targetUser: 'avatar-b', reason: 'x', status: 'open' });
  const report = await SELECT.one.from('hwb.db.ContentReports').where({ targetUser: 'avatar-b' });
  assert.equal((await post('moderateReportedUser', 'admin', { reportId: report.ID, reason: 'Der Inhalt verstößt gegen die Nutzungshinweise.' })).status, 200);
  assert.equal((await row('avatar-b')).picture, null);
  assert.equal(await fileExists(AVATARS.fox), true);
});

test('older apps upload a re-encoded avatar; look-alike names with other bytes still wait', async () => {
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: 'old-app', name: 'Old', onboardingCompleted: true });
  const submit = async file => {
    const id = await upload('old-app', file);
    const response = await patch("Users('old-app')", 'old-app', { name: 'Old', picture: `https://hwb.example/odata/v2/api/Attachments/${id}/content` });
    assert.equal(response.status, 200, await response.clone().text());
    return { id, saved: await response.json() };
  };
  const encoded = (name, format) => sharp(avatarFile(name)).toFormat(format, { quality: 68 }).toBuffer();
  for (const [name, format] of [['bear', 'webp'], ['fox', 'jpeg'], ['lynx', 'png']]) {
    const { id, saved } = await submit({ filename: `avatar-${name}.${format}`, bytes: await encoded(name, format) });
    assert.equal(saved.picture, pictures.canonicalPath(AVATARS[name]), name);
    assert.equal((await profileAs('viewer', 'old-app')).picture, saved.picture);
    assert.equal(await queueEntry('old-app'), undefined);
    assert.equal(await mediaStatus('viewer', id), 404, 'the uploaded copy itself is not published');
  }
  // Neither the file name nor the image alone is enough; the upload waits for the review.
  for (const file of [{ filename: 'avatar-fox.webp', bytes: await png() },
    { filename: 'avatar-fox.webp', bytes: await encoded('bear', 'webp') },
    { filename: 'me.webp', bytes: await encoded('fox', 'webp') }]) {
    const { id } = await submit(file);
    assert.equal((await row('old-app')).pendingPictureAttachment, id);
    assert.equal((await profileAs('viewer', 'old-app')).picture, pictures.canonicalPath(AVATARS.lynx));
    assert.equal(await mediaStatus('viewer', id), 404);
  }
  // Resending a picture that was rejected in the meantime does not block saving the name.
  const entry = await queueEntry('old-app');
  assert.equal((await review(entry, false)).status, 200);
  assert.equal((await patch("Users('old-app')", 'old-app', { name: 'Neuer Name', picture: entry.pendingPicture })).status, 200);
  const stored = await row('old-app');
  assert.deepEqual([stored.name, stored.pictureAttachment, stored.pendingPicture], ['Neuer Name', AVATARS.lynx, null]);
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
cds.env.requires.auth.users = Object.fromEntries(['anna@hwb.de', 'ben@hwb.de', 'neu@hwb.de', 'ohne']
  .map(id => [id, { password: 'pass', roles: ['authenticated-user'] }]));
const server = cds.test('serve', 'all', '--in-memory');
const api = (user, path, body) => fetch(`${server.url}/odata/v4/api/${path}`, {
  headers: { 'content-type': 'application/json',
    ...(user ? { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}` } : {}) },
  ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
});
const read = async user => (await api(user, 'getNewsletterConsent()')).json();
const grant = async (user, place = 'profile') => {
  const { textVersion, email } = await read(user);
  return api(user, 'grantNewsletterConsent', { textVersion, email, place });
};
const rows = userId => cds.ql.SELECT.from('hwb.db.NewsletterConsents').where({ userId }).orderBy('grantedAt');

test('consent is off by default and each grant and withdrawal is recorded by the server', async () => {
  const initial = await read('anna@hwb.de');
  assert.equal(initial.granted, false);
  assert.match(initial.text, /^Ja, Harzer Wanderbuddy darf.*anna@hwb\.de.*jederzeit/);
  assert.deepEqual(await rows('anna@hwb.de'), []);

  const before = new Date().toISOString();
  const granted = await grant('anna@hwb.de', 'onboarding');
  assert.equal(granted.status, 200);
  assert.equal((await granted.json()).granted, true);
  // Repeating a request after a lost response keeps the first proof.
  assert.equal((await grant('anna@hwb.de')).status, 200);
  let [row, ...others] = await rows('anna@hwb.de');
  assert.equal(others.length, 0);
  assert.equal(row.email, 'anna@hwb.de');
  assert.equal(row.textVersion, initial.textVersion);
  assert.equal(row.grantedIn, 'onboarding');
  assert.ok(row.grantedAt >= before && row.grantedAt <= new Date().toISOString());
  assert.equal(row.withdrawnAt, null);

  const withdrawn = await api('anna@hwb.de', 'withdrawNewsletterConsent', { place: 'profile' });
  assert.equal((await withdrawn.json()).granted, false);
  [row] = await rows('anna@hwb.de');
  assert.ok(row.withdrawnAt >= row.grantedAt);
  assert.equal(row.withdrawnIn, 'profile');

  assert.equal((await grant('anna@hwb.de')).status, 200);
  const history = await rows('anna@hwb.de');
  assert.equal(history.length, 2);
  assert.deepEqual(history[0], row, 'the earlier proof stays untouched');
});

test('stale wording, a different address, unknown places and accounts without address are refused', async () => {
  const { textVersion, email } = await read('ben@hwb.de');
  const refuse = async (user, body, status) =>
    assert.equal((await api(user, 'grantNewsletterConsent', body)).status, status);
  await refuse('ben@hwb.de', { textVersion: 'alt', email, place: 'profile' }, 409);
  await refuse('ben@hwb.de', { textVersion, email: 'anna@hwb.de', place: 'profile' }, 409);
  await refuse('ben@hwb.de', { textVersion, email, place: 'elsewhere' }, 400);
  await refuse('ben@hwb.de', { textVersion, email, place: 'profile', grantedAt: '2020-01-01T00:00:00Z' }, 400);
  await read('ohne');
  await cds.ql.UPDATE('hwb.db.ExternalUsers').set({ email: null }).where({ ID: 'ohne' });
  // The login sync is cached, so the address stays empty for this request.
  assert.equal((await read('ohne')).email, null);
  await refuse('ohne', { textVersion, email: 'ohne', place: 'profile' }, 400);
  assert.deepEqual(await rows('ben@hwb.de'), []);
  assert.deepEqual(await rows('ohne'), []);
});

test('guests are refused and other users never see or change the consent', async () => {
  assert.equal((await api(null, 'getNewsletterConsent()')).status, 401);
  assert.equal((await api(null, 'grantNewsletterConsent', { place: 'onboarding' })).status, 401);
  await api('ben@hwb.de', 'withdrawNewsletterConsent', { place: 'profile' });
  assert.equal((await read('anna@hwb.de')).granted, true);
  assert.equal((await read('ben@hwb.de')).granted, false);
  assert.equal((await api('ben@hwb.de', 'NewsletterConsents')).status, 404);
  for (const path of ["Users('anna@hwb.de')", 'Users', 'MyFriends', 'getCurrentUser()']) {
    assert.doesNotMatch(await (await api('ben@hwb.de', path)).text(), /newsletter|grantedAt/i, path);
  }
  const exposed = Object.values(cds.model.definitions).filter(def => def.kind === 'entity' && !def.name.startsWith('hwb.db.')
    && JSON.stringify(def.query ?? def.projection ?? '').includes('NewsletterConsents'));
  assert.deepEqual(exposed.map(def => def.name), []);
});

test('an older app updating the profile leaves the consent alone', async () => {
  const before = await rows('anna@hwb.de');
  const patched = await fetch(`${server.url}/odata/v4/api/Users('anna@hwb.de')`, { method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from('anna@hwb.de:pass').toString('base64')}` },
    body: JSON.stringify({ name: 'Anna' }) });
  assert.equal(patched.status, 200);
  assert.deepEqual(await rows('anna@hwb.de'), before);
});

test('the account takeover keeps the consent; export contains it and deletion removes it', async () => {
  const legacy = 'auth0|neu';
  await cds.ql.INSERT.into('hwb.db.ExternalUsers').entries({ ID: legacy, email: 'Neu@hwb.de', name: 'Alt' });
  assert.equal((await grant('neu@hwb.de', 'onboarding')).status, 200);
  assert.equal((await api('neu@hwb.de', 'linkLegacyAccount', {})).status, 200);
  assert.equal((await read('neu@hwb.de')).granted, true);
  assert.equal((await rows(legacy)).length, 1);

  const exported = JSON.parse((await (await api('neu@hwb.de', 'exportMyData', {})).json()).value);
  assert.deepEqual(exported.NewsletterConsents.map(row => [row.userId, row.email]), [[legacy, 'neu@hwb.de']]);
  assert.equal((await api('neu@hwb.de', 'deleteMyAccount', { confirmation: 'DELETE' })).status, 200);
  assert.deepEqual(await rows(legacy), []);
  assert.equal((await rows('anna@hwb.de')).length, 2);
});

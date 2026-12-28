const assert = require('node:assert/strict');
const { test } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
const apple = require('../srv/apple-token-revocation');

// Konten mit Supabase-Identität; Basic-Auth ersetzt hier nur die Anmeldung.
const users = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555'].map(uuid => `supabase|${uuid}`);
cds.env.requires.auth.users = Object.fromEntries(users.map(id => [id, { password: 'pass', roles: ['authenticated-user'] }]));
const server = cds.test('serve', 'all', '--in-memory');

function deleteAccount(id, body = {}) {
  return fetch(`${server.url}/odata/v4/api/deleteMyAccount`, { method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${id}:pass`).toString('base64')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ confirmation: 'DELETE', ...body }) });
}

test('account deletion with Sign in with Apple', async t => {
  // Externe Identität wie in Produktion; der Supabase-Löschauftrag läuft ins Leere.
  t.mock.property(cds.env, 'profiles', ['production']);
  for (const [key, value] of Object.entries({ SUPABASE_URL: 'https://hwb-test.invalid', SUPABASE_SECRET_KEY: 'sb_secret_test',
    SUPABASE_ACCOUNT_DELETION_MODE: 'dedicated-project' })) { process.env[key] = value; }
  t.after(() => { for (const key of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_ACCOUNT_DELETION_MODE']) delete process.env[key]; });
  t.mock.method(console, 'error', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const { SELECT } = cds.ql;
  t.mock.method(apple, 'findAppleSubject', async () => 'apple-sub');
  const config = t.mock.method(apple, 'appleRevocationConfig', () => ({ clientId: 'de.nordpfadsolutions.harzerwanderbuddy' }));
  const revoke = t.mock.method(apple, 'revokeAppleAuthorizationCode', async () => {});
  const profileExists = async id => {
    await cds.run(cds.ql.INSERT.into('hwb.db.ExternalUsers').entries({ ID: id, name: 'Test' })).catch(() => {});
    return () => SELECT.one.from('hwb.db.ExternalUsers').where({ ID: id });
  };

  await t.test('missing backend configuration blocks the deletion', async () => {
    const profile = await profileExists(users[0]);
    config.mock.mockImplementationOnce(() => null);
    const response = await deleteAccount(users[0], { appleAuthorizationCode: 'code' });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error.message, /Apple-Anmeldung/);
    assert.ok(await profile());
  });

  await t.test('an Apple error keeps the account', async () => {
    const profile = await profileExists(users[1]);
    revoke.mock.mockImplementationOnce(async () => { throw new Error('Apple down'); });
    const response = await deleteAccount(users[1], { appleAuthorizationCode: 'code' });
    assert.equal(response.status, 502);
    assert.ok(await profile());
  });

  await t.test('a different Apple ID keeps the account', async () => {
    const profile = await profileExists(users[4]);
    revoke.mock.mockImplementationOnce(async () => { throw new apple.AppleRevocationError(403, 'Andere Apple-ID'); });
    const response = await deleteAccount(users[4], { appleAuthorizationCode: 'code' });
    assert.equal(response.status, 403);
    assert.ok(await profile());
  });

  await t.test('without a code (Android/Web) the data is deleted and the user is told to revoke manually', async () => {
    const profile = await profileExists(users[2]);
    const calls = revoke.mock.callCount();
    const response = await deleteAccount(users[2]);
    assert.equal(response.status, 200);
    assert.match((await response.json()).value, /account\.apple\.com/);
    assert.equal(await profile(), undefined);
    assert.equal(revoke.mock.callCount(), calls);
    assert.ok(warn.mock.calls.some(call => /without authorization code/.test(call.arguments[0])));
  });

  await t.test('with a code the token is revoked for the server-side Apple identity before deletion', async () => {
    const profile = await profileExists(users[3]);
    const response = await deleteAccount(users[3], { appleAuthorizationCode: 'code' });
    assert.equal(response.status, 200);
    assert.equal(await profile(), undefined);
    const call = revoke.mock.calls.at(-1);
    assert.equal(call.arguments[0], 'code');
    assert.equal(call.arguments[1].expectedSubject, 'apple-sub');
  });
});

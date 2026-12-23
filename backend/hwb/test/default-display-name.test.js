const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const cds = require('@sap/cds/lib');
cds.env.requires.auth = { kind: 'mocked', users: { admin: { password: 'pass', roles: ['admin'] } } };
const server = cds.test('serve', 'all', '--in-memory');

async function stored(id) {
  return SELECT.one.from('hwb.db.ExternalUsers').where({ ID: id });
}

test('default display name is derived from the email local part without exposing the address', async () => {
  await server;
  const { upsertExternalUser, deriveDisplayNameFromEmail } = require('../srv/auth-utils');
  assert.equal(deriveDisplayNameFromEmail('anna.meyer+hwb@example.org'), 'Anna Meyer');
  assert.equal(deriveDisplayNameFromEmail('wander_fritz-1@example.org'), 'Wander Fritz 1');
  assert.equal(deriveDisplayNameFromEmail('@example.org'), null);
  assert.equal(deriveDisplayNameFromEmail(undefined), null);
  const sub = `supabase|${randomUUID()}`;
  assert.equal(await upsertExternalUser({ sub, providerSubject: randomUUID(), email: 'anna.meyer@example.org' }), true);
  const user = await stored(sub);
  assert.equal(user.name, 'Anna Meyer');
  assert.ok(!user.name.includes('@') && !user.name.includes('supabase'));
});

test('provided names win and chosen names are never overwritten', async () => {
  await server;
  const { upsertExternalUser } = require('../srv/auth-utils');
  const provided = `supabase|${randomUUID()}`;
  await upsertExternalUser({ sub: provided, name: 'Wanderalex', email: 'someone@example.org' });
  assert.equal((await stored(provided)).name, 'Wanderalex');
  const chosen = `supabase|${randomUUID()}`;
  await upsertExternalUser({ sub: chosen, email: 'chosen@example.org' });
  await UPDATE('hwb.db.ExternalUsers').set({ name: 'Mein Name' }).where({ ID: chosen });
  await upsertExternalUser({ sub: chosen, email: 'chosen@example.org' });
  assert.equal((await stored(chosen)).name, 'Mein Name');
  await upsertExternalUser({ sub: chosen, email: 'other@example.org', name: 'Anderer' });
  assert.equal((await stored(chosen)).name, 'Mein Name');
});

test('existing ID or full-address placeholders are replaced by the derived name', async () => {
  await server;
  const { upsertExternalUser } = require('../srv/auth-utils');
  const byId = `supabase|${randomUUID()}`;
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: byId, name: byId, email: 'old.id@example.org' });
  await upsertExternalUser({ sub: byId, email: 'old.id@example.org' });
  assert.equal((await stored(byId)).name, 'Old Id');
  const byMail = `supabase|${randomUUID()}`;
  await INSERT.into('hwb.db.ExternalUsers').entries({ ID: byMail, name: 'old.mail@example.org', email: 'old.mail@example.org' });
  await upsertExternalUser({ sub: byMail, email: 'old.mail@example.org' });
  assert.equal((await stored(byMail)).name, 'Old Mail');
});

test('unsafe metadata and empty local names never expose an email or internal ID', async () => {
  await server;
  const { upsertExternalUser } = require('../srv/auth-utils');
  for (const [claims, expected] of [
    [{ name: 'Anna.Meyer@example.org' }, 'Anna Meyer'],
    [{ nickname: 'old@example.org ' }, 'Anna Meyer'],
    [{ name: { givenName: 'Anna' } }, 'Anna Meyer'],
    [{ email: '+hwb@example.org' }, 'Wanderbuddy'],
  ]) {
    const sub = `supabase|${randomUUID()}`;
    await upsertExternalUser({ sub, email: 'anna.meyer@example.org', ...claims });
    assert.equal((await stored(sub)).name, expected);
  }
});

test('Apple relay addresses never become the display name; the later Apple name replaces the placeholder', async () => {
  await server;
  const { upsertExternalUser, deriveDisplayNameFromEmail } = require('../srv/auth-utils');
  assert.equal(deriveDisplayNameFromEmail('x7k2abcd9q@privaterelay.appleid.com'), null);
  const sub = `supabase|${randomUUID()}`;
  await upsertExternalUser({ sub, email: 'x7k2abcd9q@privaterelay.appleid.com' });
  assert.equal((await stored(sub)).name, 'Wanderbuddy');
  await upsertExternalUser({ sub, email: 'x7k2abcd9q@privaterelay.appleid.com', full_name: 'Erika Muster' });
  assert.equal((await stored(sub)).name, 'Erika Muster');
  await UPDATE('hwb.db.ExternalUsers').set({ name: 'Mein Name' }).where({ ID: sub });
  await upsertExternalUser({ sub, email: 'x7k2abcd9q@privaterelay.appleid.com', full_name: 'Erika Muster' });
  assert.equal((await stored(sub)).name, 'Mein Name');
});

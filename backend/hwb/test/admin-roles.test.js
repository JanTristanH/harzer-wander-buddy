const { test } = require('node:test');
const assert = require('node:assert/strict');
const cds = require('@sap/cds');
const { registerAdminRoles } = require('../srv/admin-roles');

test('only current admins can change another profile, preserving unrelated roles', async () => {
  const db = await cds.deploy('db/schema.cds').to('sqlite::memory:');
  const actor = 'b0eef491-e107-43c8-91a4-0ee12ee28ca5';
  const subject = 'b0eef491-e107-43c8-91a4-0ee12ee28ca6';
  const id = 'supabase|' + actor;
  const targetUser = 'supabase|' + subject;
  await db.run(cds.ql.INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: id, name: 'Tom' }, { ID: targetUser, name: 'Tom' }, { ID: 'legacy', name: 'Ben' },
  ]));
  const handlers = {};
  let allowed = true;
  let roles = ['moderator', 'other'];
  const admin = {
    getUserById: async key => ({ data: { user: { id: key,
      app_metadata: { roles: key === actor ? (allowed ? ['admin'] : []) : roles } } } }),
    updateUserById: async (key, update) => {
      assert.equal(key, subject);
      roles = update.app_metadata.roles;
      return {};
    },
  };
  registerAdminRoles({ on: (name, handler) => { handlers[name] = handler; } },
    () => ({ auth: { admin } }), () => db);
  const call = async (name, data, authorized = true) => handlers[name]({
    user: { id, attr: { providerSubject: actor }, is: () => authorized },
    data, reject(status) { throw new Error(String(status)); },
  });
  const input = { targetUser, subject, enabled: true };
  for (const name of Object.keys(handlers)) await assert.rejects(call(name, input, false), /403/);
  const results = await call('searchAdminProfiles', { term: 'TO' });
  assert.deepEqual(results.map(row => row.ID), [targetUser]);
  await assert.rejects(call('setAdminRole', { ...input, targetUser: id }), /400/);
  await assert.rejects(call('setAdminRole', { ...input, subject: actor }), /409/);
  assert.equal((await call('getAdminRole', input)).enabled, false);
  await call('setAdminRole', input);
  await call('setAdminRole', input);
  assert.deepEqual(roles, ['moderator', 'other', 'admin']);
  allowed = false;
  await assert.rejects(call('setAdminRole', { ...input, enabled: false }), /403/);
  allowed = true;
  await db.run(cds.ql.INSERT.into('hwb.db.AuthIdentities').entries({
    subject, internalId: 'legacy', proofReference: 'test',
  }));
  await assert.rejects(call('setAdminRole', input), /409/);
  await call('setAdminRole', { ...input, targetUser: 'legacy', enabled: false });
  assert.deepEqual(roles, ['moderator', 'other']);
});

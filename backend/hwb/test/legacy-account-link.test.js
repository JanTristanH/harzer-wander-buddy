const assert = require('node:assert/strict');
const { test } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
cds.env.requires.auth.users = {
  'new@hwb.de': { password: 'pass', roles: ['authenticated-user'] },
  'twice@hwb.de': { password: 'pass', roles: ['authenticated-user'] },
  'nobody@hwb.de': { password: 'pass', roles: ['authenticated-user'] },
};
const server = cds.test('serve', 'all', '--in-memory');
const headers = user => ({ authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`,
  'content-type': 'application/json' });
const api = (user, path, init = {}) => fetch(`${server.url}/odata/v4/api/${path}`, { headers: headers(user), ...init });
const candidate = async user => (await api(user, 'getLegacyAccountCandidate()')).json();
const link = user => api(user, 'linkLegacyAccount', { method: 'POST', body: '{}' });

test('a new login takes over the legacy profile with the same e-mail and merges its own data', async () => {
  const { INSERT, SELECT } = cds.ql;
  const legacy = 'auth0|legacy-new';
  const stampA = cds.utils.uuid(), stampB = cds.utils.uuid();
  await INSERT.into('hwb.db.Stampboxes').entries([{ ID: stampA, name: 'A', number: '1' }, { ID: stampB, name: 'B', number: '2' }]);
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: legacy, email: 'New@HWB.de', name: 'Alte Wanderin', onboardingCompleted: true },
    { ID: 'auth0|friend', email: 'friend@hwb.de', name: 'Freund' },
  ]);
  await INSERT.into('hwb.db.Stampings').entries([
    { ID: cds.utils.uuid(), stamp_ID: stampA, createdBy: legacy },
    { ID: cds.utils.uuid(), stamp_ID: stampB, createdBy: legacy },
  ]);
  await INSERT.into('hwb.db.Friendships').entries({ ID: cds.utils.uuid(), fromUser_ID: legacy,
    toUser_ID: 'auth0|friend', status: 'accepted', createdBy: legacy });

  // First request provisions the new profile; it then collects some data of its own.
  assert.equal((await (await api('new@hwb.de', 'getCurrentUser()')).json()).ID, 'new@hwb.de');
  await INSERT.into('hwb.db.Stampings').entries({ ID: cds.utils.uuid(), stamp_ID: stampA, createdBy: 'new@hwb.de' });
  await INSERT.into('hwb.db.Friendships').entries({ ID: cds.utils.uuid(), fromUser_ID: 'new@hwb.de',
    toUser_ID: 'auth0|friend', status: 'pending', createdBy: 'new@hwb.de' });
  await INSERT.into('hwb.db.UserBlocks').entries({ fromUser: 'auth0|friend', toUser: 'new@hwb.de' });

  const offer = await candidate('new@hwb.de');
  assert.equal(offer.found, true);
  assert.equal(offer.name, 'Alte Wanderin');
  assert.equal(offer.stampCount, 2);
  assert.equal(offer.friendCount, 1);
  assert.equal(offer.currentStampCount, 1);
  assert.equal(JSON.stringify(offer).includes(legacy), false, 'legacy ID stays server-side');

  assert.equal((await link('new@hwb.de')).status, 200);
  const profile = await (await api('new@hwb.de', 'getCurrentUser()')).json();
  assert.equal(profile.ID, legacy);
  assert.equal(profile.name, 'Alte Wanderin');
  assert.equal(profile.onboardingCompleted, true);
  assert.equal((await SELECT.from('hwb.db.Stampings').where({ createdBy: legacy })).length, 3);
  assert.equal((await SELECT.from('hwb.db.Stampings').where({ createdBy: 'new@hwb.de' })).length, 0);
  const friendships = await SELECT.from('hwb.db.Friendships').where({ fromUser_ID: legacy });
  assert.equal(friendships.length, 1);
  assert.equal(friendships[0].status, 'accepted');
  assert.equal((await SELECT.from('hwb.db.UserBlocks').where({ toUser: legacy })).length, 1);
  assert.equal(await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'new@hwb.de' }), undefined);
  const mapping = await SELECT.one.from('hwb.db.AuthIdentities').where({ subject: 'new@hwb.de' });
  assert.equal(mapping.internalId, legacy);

  assert.equal((await candidate('new@hwb.de')).found, false);
  assert.equal((await link('new@hwb.de')).status, 409);
});

test('no offer without a match or for ambiguous legacy profiles', async () => {
  const { INSERT } = cds.ql;
  assert.equal((await candidate('nobody@hwb.de')).found, false);
  assert.equal((await link('nobody@hwb.de')).status, 409);
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'auth0|twice-1', email: 'twice@hwb.de', name: 'Eins' },
    { ID: 'google-oauth2|twice-2', email: 'twice@hwb.de', name: 'Zwei' },
  ]);
  assert.equal((await candidate('twice@hwb.de')).found, false);
});

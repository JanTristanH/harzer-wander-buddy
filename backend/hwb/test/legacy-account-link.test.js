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
    { ID: legacy, email: 'New@HWB.de', name: 'Alte Wanderin', picture: 'https://example.com/alt.jpg', onboardingCompleted: true },
    { ID: 'auth0|friend', email: 'friend@hwb.de', name: 'Freund' },
    { ID: 'auth0|stranger', email: 'stranger@hwb.de', name: 'Fremd' },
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
  await INSERT.into('hwb.db.UserBlocks').entries({ fromUser: 'auth0|stranger', toUser: 'new@hwb.de' });
  await INSERT.into('hwb.db.TourAutomationUsage').entries([{ createdBy: legacy, month: '2027-01', used: 1 },
    { createdBy: 'new@hwb.de', month: '2027-01', used: 3 }, { createdBy: 'new@hwb.de', month: '2027-02', used: 2 }]);
  await INSERT.into('hwb.db.PremiumAccess').entries({ createdBy: 'new@hwb.de', kind: 'annual', validUntil: '2027-12-01T00:00:00Z' });

  const offer = await candidate('new@hwb.de');
  assert.equal(offer.found, true);
  assert.equal(offer.name, 'Alte Wanderin');
  assert.equal(offer.picture, 'https://example.com/alt.jpg');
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
  assert.deepEqual((await SELECT.from('hwb.db.TourAutomationUsage').orderBy('month')).map(row => [row.createdBy, row.used]),
    [[legacy, 4], [legacy, 2]]);
  assert.deepEqual((await SELECT.from('hwb.db.PremiumAccess')).map(row => row.createdBy), [legacy]);
  const mapping = await SELECT.one.from('hwb.db.AuthIdentities').where({ subject: 'new@hwb.de' });
  assert.equal(mapping.internalId, legacy);

  assert.equal((await candidate('new@hwb.de')).found, false);
  // Retrying after a lost response is idempotent and changes nothing.
  assert.equal((await link('new@hwb.de')).status, 200);
  assert.equal((await SELECT.from('hwb.db.AuthIdentities').where({ internalId: legacy })).length, 1);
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

test('takeover keeps moderation restrictions, enforces blocks and rejects stale writers', async () => {
  const { INSERT, SELECT } = cds.ql;
  const { linkLegacyAccount, isRetiredIdentity } = require('../srv/legacy-account-link');
  const { upsertExternalUser } = require('../srv/auth-utils');
  const db = await cds.connect.to('db');
  const legacy = 'auth0|restricted-legacy', current = 'supabase|11111111-1111-4111-8111-111111111111';
  const subject = current.slice(9);
  const user = { id: current, attr: { providerSubject: subject, email: 'mod@hwb.de', emailVerified: true, linked: false } };
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: legacy, email: 'mod@hwb.de', name: 'Alt', picture: null },
    { ID: current, email: 'mod@hwb.de', name: 'Neu', picture: '/img/new.png', contentRestricted: true },
    { ID: 'auth0|blocker', email: 'blocker@hwb.de', name: 'Blocker' },
  ]);
  await INSERT.into('hwb.db.Friendships').entries({ ID: cds.utils.uuid(), fromUser_ID: legacy,
    toUser_ID: 'auth0|blocker', status: 'accepted', isAllowedToStampForFriend: true, createdBy: legacy });
  await INSERT.into('hwb.db.UserBlocks').entries({ fromUser: 'auth0|blocker', toUser: current });

  assert.equal(await isRetiredIdentity(db, user), false);
  assert.deepEqual(await db.tx(tx => linkLegacyAccount(tx, user)), { from: current, to: legacy });

  const profile = await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: legacy });
  assert.equal(profile.contentRestricted, true);
  assert.equal(profile.picture, null);
  assert.equal((await SELECT.from('hwb.db.UserBlocks').where({ fromUser: 'auth0|blocker', toUser: legacy })).length, 1);
  assert.deepEqual(await SELECT.from('hwb.db.Friendships').where({ fromUser_ID: legacy }).or({ toUser_ID: legacy }), []);

  // A request authenticated before the takeover keeps the old ID: writes are rejected, sync does not resurrect it.
  assert.equal(await isRetiredIdentity(db, user), true);
  assert.equal(await upsertExternalUser({ sub: current, providerSubject: subject, email: 'mod@hwb.de' }), false);
  assert.equal(await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: current }), undefined);
});

test('the candidate response is not cacheable and hides restricted or unverified matches', async () => {
  const { INSERT } = cds.ql;
  const { getLegacyAccountCandidate } = require('../srv/legacy-account-link');
  const db = await cds.connect.to('db');
  await INSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'auth0|restricted-pic', email: 'pic@hwb.de', name: 'Gesperrt', picture: 'https://example.com/x.jpg', contentRestricted: true },
    { ID: 'supabase|22222222-2222-4222-8222-222222222222', email: 'pic@hwb.de', name: 'Neu' },
  ]);
  const login = (email, emailVerified) => ({ id: 'supabase|22222222-2222-4222-8222-222222222222',
    attr: { providerSubject: '22222222-2222-4222-8222-222222222222', email, emailVerified, linked: false } });
  const offer = await db.tx(tx => getLegacyAccountCandidate(tx, login('pic@hwb.de', true)));
  assert.equal(offer.found, true);
  assert.equal(offer.picture, null);
  assert.equal((await db.tx(tx => getLegacyAccountCandidate(tx, login('pic@hwb.de', false)))).found, false);
  const response = await api('new@hwb.de', 'getLegacyAccountCandidate()');
  assert.match(response.headers.get('cache-control') || '', /no-store/);
});

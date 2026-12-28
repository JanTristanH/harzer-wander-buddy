const assert = require('node:assert/strict');
const { test, before, beforeEach, mock } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
const server = cds.test('serve', 'all', '--in-memory');
const { INSERT, UPSERT, DELETE } = cds.ql;
const { adminRecipients, sendDigest } = require('../srv/admin-digest');

const SECRET = 'x'.repeat(32);
const config = { apiKey: 'k', from: 'f@example.org' };
const recipients = async () => [{ id: '1', email: 'a@example.org' }, { id: '2', email: 'b@example.org' }];
const post = (token, method = 'POST') => fetch(`${server.url}/internal/admin-digest`, { method,
  headers: token ? { authorization: `Bearer ${token}` } : {} });
const report = data => INSERT.into('hwb.db.ContentReports').entries({ ID: cds.utils.uuid(), targetUser: 'offender',
  createdBy: 'reporter', reason: 'Geheimer Meldungstext', status: 'open', ...data });
const notice = data => INSERT.into('hwb.db.StampNotices').entries({ ID: cds.utils.uuid(), stamp_ID: cds.utils.uuid(), kind: 'defect',
  message: 'Geheimer Hinweistext', status: 'pending', source: 'community', ...data });

before(async () => { await server; });
beforeEach(async () => {
  delete process.env.ADMIN_DIGEST_SECRET;
  for (const name of ['ContentReports', 'StampNotices', 'ExternalUsers']) await DELETE.from(`hwb.db.${name}`);
});

test('only open work counts, and without any no mail is sent', async () => {
  await report({ status: 'resolved' });
  for (const status of ['approved', 'rejected', 'resolved']) await notice({ status });
  await notice({ source: 'official' });
  await UPSERT.into('hwb.db.ExternalUsers').entries({ ID: 'offender', name: 'Erna Geheim', picture: '/approved' });
  const send = mock.fn(async () => ({ id: 'x' }));
  assert.equal(await sendDigest({ config, recipients, send }), 'nothing_open');
  assert.equal(send.mock.callCount(), 0);
});

test('the mail names counts and links, but nothing about persons or contents', async () => {
  await UPSERT.into('hwb.db.ExternalUsers').entries({ ID: 'offender', name: 'Erna Geheim', email: 'erna@example.org', pendingPicture: '/geheim.webp' });
  await report();
  await report();
  await notice();
  const send = mock.fn(async () => ({ id: 'x' }));
  assert.equal(await sendDigest({ config, recipients, send }), 'sent');
  const [, { to, mail }] = send.mock.calls[0].arguments;
  assert.equal(to, 'a@example.org');
  assert.equal(send.mock.calls[1].arguments[1].to, 'b@example.org');
  assert.equal(mail.subject, 'Harzer Wanderbuddy: 4 offene Prüfungen');
  const admin = 'https://app.harzer-wander-buddy.de/app/rnweb/admin';
  assert.ok(mail.text.includes(`- 1 Profilbild zur Freigabe\n  ${admin}/moderation\n- 2 offene Profilmeldungen\n  ${admin}/moderation\n- 1 Hinweis zu Stempelstellen\n  ${admin}\n`), mail.text);
  assert.ok(mail.html.includes(`<a href="${admin}/moderation"`));
  for (const text of [mail.text, mail.html]) assert.doesNotMatch(text, /geheim|erna|offender|reporter/i);
});

test('a day in Berlin has one key, and a second call with other counts is no failure', async () => {
  await report();
  const keys = [];
  const at = now => sendDigest({ config, recipients: async () => [{ id: '1', email: 'a@example.org' }], now: new Date(now), send: async (_config, { key }) => { keys.push(key); return { id: 'x' }; } });
  await at('2026-07-01T18:00:00Z');
  await at('2026-07-01T21:59:00Z');
  await at('2026-07-01T22:00:00Z');
  await at('2026-12-31T22:59:00Z');
  assert.deepEqual(keys, ['2026-07-01', '2026-07-01', '2026-07-02', '2026-12-31'].map(day => `admin-digest/${day}/1`));
  assert.equal(await sendDigest({ config, recipients, send: async () => ({ error: 'idempotency_conflict' }) }), 'already_sent');
  assert.equal(await sendDigest({ config, recipients, send: async () => ({ error: 'rate_limited', retry: true }) }), 'rate_limited');
});

test('one failing recipient does not stop the others, but the trigger has to call again', async () => {
  await report();
  const reached = [];
  const send = async (_config, { to }) => { reached.push(to); return to.startsWith('a') ? { error: 'provider_unavailable' } : { id: 'x' }; };
  assert.equal(await sendDigest({ config, recipients, send }), 'provider_unavailable');
  assert.deepEqual(reached, ['a@example.org', 'b@example.org']);
  assert.equal(await sendDigest({ config, recipients: async () => { throw new Error('secret'); }, send }), 'lookup_failed');
  assert.equal(await sendDigest({ config, recipients: async () => [], send }), 'no_recipient');
});

test('recipients are all admins with a confirmed address, from every page', async () => {
  const user = (id, roles, confirmed = '2026-01-01') => ({ id, email: `${id}@example.org`, email_confirmed_at: confirmed, app_metadata: { roles } });
  const pages = [[user('one', ['admin']), user('hiker'), user('moderator', ['moderator']), user('text', 'admin')],
    [user('unconfirmed', ['admin'], null), user('two', ['moderator', 'admin'])]];
  const client = listUsers => ({ auth: { admin: { listUsers } } });
  const found = await adminRecipients(client(async ({ page }) => ({ data: { users: pages[page - 1] || [] }, error: null })));
  assert.deepEqual(found, ['one', 'two'].map(id => ({ id, email: `${id}@example.org` })));
  await assert.rejects(adminRecipients(client(async () => ({ data: { users: [] }, error: new Error('x') }))), /lookup/);
});

test('the route is off without a long secret and rejects any other token', async () => {
  assert.equal((await post(SECRET)).status, 404);
  process.env.ADMIN_DIGEST_SECRET = 'short';
  assert.equal((await post('short')).status, 404);
  process.env.ADMIN_DIGEST_SECRET = SECRET;
  assert.equal((await post()).status, 401);
  assert.equal((await post(`${SECRET}x`)).status, 401);
  assert.notEqual((await post(SECRET, 'GET')).status, 200);
  // Authorized, but this server must not send: the trigger has to see a failure.
  const response = await post(SECRET);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: 'not_configured' });
});

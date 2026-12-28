const assert = require('node:assert/strict');
const { test, before, beforeEach, mock } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
const server = cds.test('serve', 'all', '--in-memory');
const { INSERT, UPSERT, DELETE } = cds.ql;
const { digestConfig, sendDigest } = require('../srv/admin-digest');
const { sendWithResend } = require('../srv/moderation-decisions');

const SECRET = 'x'.repeat(32);
const config = { apiKey: 'k', from: 'f@example.org', to: ['a@example.org', 'b@example.org'] };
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
  assert.equal(await sendDigest({ config, send }), 'nothing_open');
  assert.equal(send.mock.callCount(), 0);
});

test('the mail names counts and links, but nothing about persons or contents', async () => {
  await UPSERT.into('hwb.db.ExternalUsers').entries({ ID: 'offender', name: 'Erna Geheim', email: 'erna@example.org', pendingPicture: '/geheim.webp' });
  await report();
  await report();
  await notice();
  const send = mock.fn(async () => ({ id: 'x' }));
  assert.equal(await sendDigest({ config, send }), 'sent');
  const [, { to, mail }] = send.mock.calls[0].arguments;
  assert.deepEqual(to, config.to);
  assert.equal(mail.subject, 'Harzer Wanderbuddy: 4 offene Prüfungen');
  const admin = 'https://app.harzer-wander-buddy.de/app/rnweb/admin';
  assert.ok(mail.text.includes(`- 1 Profilbild zur Freigabe\n  ${admin}/moderation\n- 2 offene Profilmeldungen\n  ${admin}/moderation\n- 1 Hinweis zu Stempelstellen\n  ${admin}\n`), mail.text);
  assert.ok(mail.html.includes(`<a href="${admin}/moderation"`));
  for (const text of [mail.text, mail.html]) assert.doesNotMatch(text, /geheim|erna|offender|reporter/i);
});

test('a day in Berlin has one key, and a second call with other counts is no failure', async () => {
  await report();
  const keys = [];
  const at = now => sendDigest({ config, now: new Date(now), send: async (_config, { key }) => { keys.push(key); return { id: 'x' }; } });
  await at('2026-07-01T18:00:00Z');
  await at('2026-07-01T21:59:00Z');
  await at('2026-07-01T22:00:00Z');
  await at('2026-12-31T22:59:00Z');
  assert.deepEqual(keys, ['2026-07-01', '2026-07-01', '2026-07-02', '2026-12-31'].map(day => `admin-digest/${day}`));
  assert.equal(await sendDigest({ config, send: async () => ({ error: 'idempotency_conflict' }) }), 'already_sent');
  assert.equal(await sendDigest({ config, send: async () => ({ error: 'rate_limited', retry: true }) }), 'rate_limited');
});

test('all recipients reach Resend as separate addresses', async () => {
  const request = mock.method(globalThis, 'fetch', async () => Response.json({ id: 'x' }));
  try {
    await sendWithResend(config, { to: config.to, key: 'k', mail: {} });
    assert.deepEqual(JSON.parse(request.mock.calls[0].arguments[1].body).to, config.to);
  } finally { request.mock.restore(); }
});

test('sending needs a production mail configuration and a recipient', () => {
  const mail = { apiKey: 'k', from: 'f' };
  assert.deepEqual(digestConfig({ ADMIN_DIGEST_TO: ' a@example.org, b@example.org,' }, mail), { ...mail, to: ['a@example.org', 'b@example.org'] });
  assert.equal(digestConfig({ ADMIN_DIGEST_TO: ' , ' }, mail), null);
  assert.equal(digestConfig({ ADMIN_DIGEST_TO: 'a@example.org', RESEND_API_KEY: 'k', MODERATION_MAIL_FROM: 'f' }), null);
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

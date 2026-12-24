const assert = require('node:assert/strict');
const { test, before, beforeEach, mock } = require('node:test');
process.env.CDS_ENV = 'dev-basic';
const cds = require('@sap/cds');
for (const id of ['reporter', 'offender', 'admin']) {
  cds.env.requires.auth.users[id] = { password: 'pass', roles: ['authenticated-user', ...(id === 'admin' ? ['admin'] : [])] };
}
const server = cds.test('serve', 'all', '--in-memory');
const { SELECT, INSERT, UPSERT, UPDATE, DELETE } = cds.ql;
const decisions = require('../srv/moderation-decisions');
const { renderDecisionMail } = require('../srv/moderation-mail');
const { collectMyData, deleteExpiredReports, eraseMyData } = require('../srv/account-privacy');
const { mergeAccountData } = require('../srv/legacy-account-link');
const supabase = require('../srv/supabase-auth');

const DECISIONS = 'hwb.db.ModerationDecisions';
const REASON = 'Der Profilname enthält eine <b>Beleidigung</b> & verstößt gegen die Hinweise.';
const REPORT = 'Diese Person hat mich gestern am Brocken in ihrem Profilnamen beleidigt.';
const config = { apiKey: 'test-key', from: 'Test <test@example.org>' };
const call = (path, user, body, method = body ? 'POST' : 'GET') => fetch(`${server.url}/odata/v4/api/${path}`, { method,
  body: body && JSON.stringify(body),
  headers: { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`, 'content-type': 'application/json' } });
const only = async () => {
  const rows = await SELECT.from(DECISIONS);
  assert.equal(rows.length, 1);
  return rows[0];
};
async function report() {
  const ID = cds.utils.uuid();
  await INSERT.into('hwb.db.ContentReports').entries({ ID, targetUser: 'offender', createdBy: 'reporter', reason: REPORT, status: 'open' });
  return ID;
}
async function pending(data = {}) {
  const ID = cds.utils.uuid();
  await INSERT.into(DECISIONS).entries({ ID, targetUser: 'offender', measure: 'account_moderated', affected: 'Profilname', reason: REASON,
    decidedAt: '2026-12-22T10:00:00.000Z', nextAttemptAt: '2026-12-22T10:00:00.000Z', deliveryStatus: 'pending', attempts: 0, ...data });
  return ID;
}
const START = Date.parse('2026-12-22T10:00:00.000Z');
const deliver = (minutes, send, lookup = async () => 'person@example.org') => decisions.processDeliveries({ config, lookup, send,
  now: new Date(START + minutes * 60000) });

before(async () => { await server; });
beforeEach(async () => {
  for (const name of [DECISIONS, 'hwb.db.ContentReports', 'hwb.db.Tours', 'hwb.db.StampBooklets']) await DELETE.from(name);
  await UPSERT.into('hwb.db.ExternalUsers').entries([
    { ID: 'offender', name: 'Anstößiger Name', email: 'offender@example.org', contentRestricted: false },
    { ID: 'reporter', name: 'Rita Melder', email: 'rita@example.org' }, { ID: 'admin', name: 'Admin' }]);
});

test('moderation needs a reason, stores one decision and works without mail configuration', async () => {
  const reportId = await report();
  await INSERT.into('hwb.db.Tours').entries(['A', 'B'].map(name => ({ ID: cds.utils.uuid(), name, createdBy: 'offender' })));
  assert.equal((await call('moderateReportedUser', 'admin', { reportId })).status, 400);
  assert.equal((await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'offender' })).contentRestricted, false);

  const preview = await (await call('previewModerationDecision', 'admin', { reportId, reason: REASON })).json();
  assert.equal(preview.deliveryConfigured, false);
  assert.match(preview.text, /- Profilname\n- Namen von 2 Touren\n/);
  assert.ok(preview.text.includes(REASON));
  assert.deepEqual(await SELECT.from(DECISIONS), []);

  const results = await Promise.all([1, 2].map(() => call('moderateReportedUser', 'admin', { reportId, reason: REASON })));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const decision = await only();
  assert.deepEqual([decision.reportId, decision.measure, decision.reason, decision.affected, decision.deliveryStatus],
    [reportId, 'account_moderated', REASON, 'Profilname\nNamen von 2 Touren', 'not_configured']);
  assert.equal((await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'offender' })).contentRestricted, true);
  assert.equal((await call('retryModerationDecision', 'admin', { decisionId: decision.ID })).status, 409);
});

test('a repeated moderation claims only what it did', async () => {
  const moderate = async () => {
    const reportId = await report();
    const preview = await (await call('previewModerationDecision', 'admin', { reportId, reason: REASON })).json();
    const response = await call('moderateReportedUser', 'admin', { reportId, reason: REASON });
    assert.equal(response.status, 200);
    const decision = await SELECT.one.from(DECISIONS).where({ reportId });
    return { preview: preview.text, message: (await response.json()).value, affected: decision.affected, existed: decision.restrictionExisted,
      mail: renderDecisionMail({ ...decision, appealEmail: 'info@example.org' }) };
  };
  const removed = /entfernt oder durch neutrale Bezeichnungen ersetzt/;
  const nothing = /Dabei wurden keine Inhalte entfernt oder ersetzt\./;
  const kept = /war bereits für weitere Veröffentlichungen gesperrt\. Diese Sperre bleibt bestehen/;

  const first = await moderate();
  assert.deepEqual([first.affected, first.existed], ['Profilname', false]);
  for (const text of [first.preview, first.mail.text, first.mail.html]) {
    assert.match(text, removed);
    assert.doesNotMatch(text, nothing);
    assert.doesNotMatch(text, kept);
  }
  const again = await moderate();
  assert.deepEqual([again.affected, again.existed], ['', true]);
  assert.match(again.message, /keine Inhalte mehr zu entfernen; die Sperre dieses Kontos bestand bereits/);
  for (const text of [again.preview, again.mail.text, again.mail.html]) {
    assert.match(text, nothing);
    assert.match(text, kept);
    assert.doesNotMatch(text, removed);
    assert.doesNotMatch(text, /Betroffene Inhalte/);
  }
  // Content from before an account takeover, on an account that is already restricted.
  await INSERT.into('hwb.db.Tours').entries({ ID: cds.utils.uuid(), name: 'A', createdBy: 'offender' });
  await INSERT.into('hwb.db.StampBooklets').entries(['B', 'C'].map(name => ({ ID: cds.utils.uuid(), name, createdBy: 'offender' })));
  const leftover = await moderate();
  assert.deepEqual([leftover.affected, leftover.existed], ['Name von 1 Tour\nNamen von 2 Stempelheften', true]);
  assert.match(leftover.mail.text, removed);
  assert.match(leftover.mail.text, kept);
  // Nothing to remove, but newly restricted.
  await UPDATE('hwb.db.ExternalUsers').set({ contentRestricted: false }).where({ ID: 'offender' });
  const lockOnly = await moderate();
  assert.deepEqual([lockOnly.affected, lockOnly.existed], ['', false]);
  assert.match(lockOnly.mail.text, nothing);
  assert.doesNotMatch(lockOnly.mail.text, kept);
});

test('an admin lifts a restriction once, on record and without restoring content', async () => {
  const reason = 'Die Beschwerde war berechtigt.';
  const lift = (user = 'admin', body = {}) => call('liftContentRestriction', user, { targetUser: 'offender', reason, ...body });
  const reportId = await report();
  assert.equal((await lift()).status, 409);
  assert.equal((await call('moderateReportedUser', 'admin', { reportId, reason: REASON })).status, 200);
  const listed = async () => (await (await call('RestrictedProfiles', 'admin')).json()).value.filter(row => row.ID === 'offender');
  assert.deepEqual(await listed(), [{ ID: 'offender', name: 'Profil moderiert', email: 'offender@example.org' }]);
  assert.equal((await call('RestrictedProfiles', 'offender')).status, 403);

  assert.equal((await lift('offender')).status, 403);
  assert.equal((await lift('admin', { reason: 'zu kurz' })).status, 400);
  assert.equal((await lift('admin', { reason: 'Rita Melder hat sich bei der Meldung geirrt.' })).status, 400);
  assert.equal((await lift('admin', { targetUser: 'unknown' })).status, 404);
  assert.equal((await listed()).length, 1);

  assert.deepEqual((await Promise.all([lift(), lift()])).map(response => response.status).sort(), [200, 409]);
  assert.deepEqual(await listed(), []);
  const user = await SELECT.one.from('hwb.db.ExternalUsers').where({ ID: 'offender' });
  assert.deepEqual([user.contentRestricted, user.name], [false, 'Profil moderiert']);
  const lifted = await SELECT.from(DECISIONS).where({ measure: 'restriction_lifted' });
  assert.equal(lifted.length, 1);
  assert.deepEqual([lifted[0].targetUser, lifted[0].reason, lifted[0].decidedBy, lifted[0].deliveryStatus],
    ['offender', reason, 'admin', 'not_required']);
  // The undelivered mail would still announce the restriction.
  assert.equal((await SELECT.one.from(DECISIONS).where({ reportId })).deliveryStatus, 'superseded');
  assert.equal((await call("Users('offender')", 'offender', { name: 'Neuer Name' }, 'PATCH')).status, 200);
  // A new report can restrict the account again.
  assert.equal((await call('moderateReportedUser', 'admin', { reportId: await report(), reason: REASON })).status, 200);
  assert.equal((await listed()).length, 1);
});

test('lifting keeps delivered mails and those of other measures', async () => {
  await UPDATE('hwb.db.ExternalUsers').set({ contentRestricted: true }).where({ ID: 'offender' });
  const sent = await pending({ deliveryStatus: 'sent' });
  const picture = await pending({ measure: 'picture_rejected' });
  const open = await pending();
  assert.equal((await call('liftContentRestriction', 'admin', { targetUser: 'offender', reason: 'Die Beschwerde war berechtigt.' })).status, 200);
  const status = async ID => (await SELECT.one.from(DECISIONS).where({ ID })).deliveryStatus;
  assert.deepEqual([await status(sent), await status(picture), await status(open)], ['sent', 'pending', 'superseded']);
  let calls = 0;
  await deliver(0, async () => { calls += 1; return { id: 'x' }; });
  assert.equal(calls, 1);
});

test('a lift during the delivery keeps the true outcome', async () => {
  for (const [outcome, status] of [[{ id: 'x' }, 'sent'], [{ error: 'provider_rejected' }, 'superseded']]) {
    await UPDATE('hwb.db.ExternalUsers').set({ contentRestricted: true }).where({ ID: 'offender' });
    const ID = await pending();
    await deliver(0, async () => {
      assert.equal((await call('liftContentRestriction', 'admin', { targetUser: 'offender', reason: 'Die Beschwerde war berechtigt.' })).status, 200);
      return outcome;
    });
    const row = await SELECT.one.from(DECISIONS).where({ ID });
    assert.deepEqual([row.deliveryStatus, !!row.sentAt], [status, status === 'sent']);
  }
});

test('the mail names what the restriction blocks, its duration and the legal remedy', async () => {
  await UPSERT.into('hwb.db.ExternalUsers').entries({ ID: 'offender', name: 'Profil moderiert', contentRestricted: true });
  const tourId = cds.utils.uuid();
  await INSERT.into('hwb.db.Tours').entries({ ID: tourId, name: 'Tour moderiert', createdBy: 'offender' });
  const bookletId = cds.utils.uuid();
  await INSERT.into('hwb.db.StampBooklets').entries({ ID: bookletId, name: 'Heft moderiert', createdBy: 'offender' });
  for (const [method, path, body] of [['PATCH', "Users('offender')", { name: 'Neu' }], ['PATCH', "Users('offender')", { picture: null }],
    ['POST', 'Tours', { ID: cds.utils.uuid(), name: 'Neu' }], ['PATCH', `Tours(${tourId})`, { name: 'Neu' }],
    ['POST', 'updateTourByPOIList', { TourID: tourId, POIList: 'a;b' }],
    ['POST', 'createStampBooklet', { name: 'Neu' }], ['POST', 'renameStampBooklet', { ID: bookletId, name: 'Neu' }],
    ['POST', 'Attachments', { ID: cds.utils.uuid(), filename: 'a.png', mimeType: 'image/png' }]]) {
    assert.equal((await call(path, 'offender', body, method)).status, 403, `${method} ${path}`);
  }
  // The mail promises that private notes keep working.
  const stampId = cds.utils.uuid();
  await INSERT.into('hwb.db.Stampboxes').entries({ ID: stampId, number: '9001', name: 'Test', latitude: 51.8, longitude: 10.6 });
  assert.equal((await call('StampNotes', 'offender', { ID: cds.utils.uuid(), stamp_ID: stampId, note: 'privat' })).status, 201);

  const mail = measure => renderDecisionMail({ measure, affected: 'Profilname', reason: REASON, decidedAt: START, appealEmail: 'info@example.org' });
  for (const measure of ['account_moderated', 'picture_rejected']) {
    for (const part of [mail(measure).text, mail(measure).html]) {
      assert.ok(part.includes('Unabhängig von einer Beschwerde bei uns kannst du die Entscheidung gerichtlich überprüfen lassen.'));
      const restricted = measure === 'account_moderated';
      assert.equal(part.includes('kein Enddatum und gilt, bis ein Administrator sie aufhebt'), restricted);
      assert.equal(part.includes('kann ein Administrator die Sperre aufheben'), restricted);
    }
  }
});

test('decisions, previews and retries are admin only', async () => {
  const decisionId = await pending();
  assert.equal((await call('ModerationDecisions', 'offender')).status, 403);
  assert.equal((await call('previewModerationDecision', 'offender', { reason: REASON })).status, 403);
  assert.equal((await call('retryModerationDecision', 'offender', { decisionId })).status, 403);
  assert.equal((await call('ModerationDecisions', 'admin', { reason: REASON })).status, 405);
});

test('a reason cannot name the reporter or repeat the report', async () => {
  const reportId = await report();
  for (const reason of ['Rita Melder hat deinen Profilnamen gemeldet.', 'Eine Meldung von RITA@example.org liegt uns vor.',
    `Uns wurde mitgeteilt: ${REPORT.slice(12).toUpperCase()}`]) {
    assert.equal((await call('previewModerationDecision', 'admin', { reportId, reason })).status, 400, reason);
    assert.equal((await call('moderateReportedUser', 'admin', { reportId, reason })).status, 400, reason);
  }
  assert.deepEqual(await SELECT.from(DECISIONS), []);
});

test('Resend gets an escaped mail with a stable key and never the report or reporter', async () => {
  const ID = await pending({ reportId: await report() });
  const requests = [];
  const fetchMock = mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, ...options, body: JSON.parse(options.body) });
    return Response.json({ id: 'resend-1' });
  });
  try {
    assert.deepEqual(await deliver(0, undefined), { sent: 1, failed: 0 });
    assert.deepEqual(await deliver(600, undefined), { sent: 0, failed: 0 });
  } finally { fetchMock.mock.restore(); }
  assert.equal(requests.length, 1);
  const [{ url, headers, body }] = requests;
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(headers['Idempotency-Key'], `moderation-decision/${ID}`);
  assert.deepEqual([body.from, body.to, body.reply_to], [config.from, ['person@example.org'], 'info@harzer-wander-buddy.de']);
  assert.ok(body.html.includes('&lt;b&gt;Beleidigung&lt;/b&gt; &amp; verstößt'));
  assert.ok(!body.html.includes('<b>'));
  for (const part of [body.text, body.html]) {
    assert.match(part, /22\. Dezember 2026/);
    assert.match(part, /info@harzer-wander-buddy\.de/);
    assert.doesNotMatch(part, /Rita|Brocken|gestern/);
  }
  const sent = await only();
  assert.deepEqual([sent.deliveryStatus, sent.providerMessageId, sent.attempts], ['sent', 'resend-1', 1]);
  assert.ok(!JSON.stringify(sent).includes('person@example.org'));
});

test('temporary failures are retried a limited number of times, permanent ones are not', async () => {
  await pending();
  let calls = 0;
  const unavailable = async () => { calls += 1; return { error: 'provider_unavailable', retry: true }; };
  await deliver(0, unavailable);
  await deliver(0.5, unavailable);
  assert.equal(calls, 1);
  assert.deepEqual([(await only()).deliveryStatus, (await only()).deliveryError], ['pending', 'provider_unavailable']);
  for (const minutes of [1, 6, 36, 156, 600, 1200]) await deliver(minutes, unavailable);
  assert.equal(calls, 5);
  assert.deepEqual([(await only()).deliveryStatus, (await only()).attempts], ['failed', 5]);

  await DELETE.from(DECISIONS);
  await pending();
  await deliver(0, async () => assert.fail('must not send'), async () => null);
  assert.deepEqual([(await only()).deliveryStatus, (await only()).deliveryError], ['failed', 'no_verified_address']);
});

test('no automatic attempt runs after the idempotency window, e.g. when the server was paused', async () => {
  await pending({ attempts: 1, firstAttemptAt: '2026-12-22T10:00:00.000Z' });
  await deliver(24 * 60, async () => assert.fail('must not send'));
  assert.deepEqual([(await only()).deliveryStatus, (await only()).deliveryError], ['failed', 'retry_window_expired']);
});

test('parallel workers send a decision once', async () => {
  await pending();
  let calls = 0;
  const send = async () => { calls += 1; return { id: 'x' }; };
  await Promise.all([deliver(0, send), deliver(0, send)]);
  assert.equal(calls, 1);
});

test('mails need a production server and complete configuration', () => {
  const env = { RESEND_API_KEY: 'k', MODERATION_MAIL_FROM: 'f' };
  assert.deepEqual(decisions.mailConfig(env, ['production']), { apiKey: 'k', from: 'f' });
  assert.equal(decisions.mailConfig(env, ['development']), null);
  assert.equal(decisions.mailConfig(env, ['production', 'dev-basic']), null);
  assert.equal(decisions.mailConfig({ RESEND_API_KEY: 'k' }, ['production']), null);
});

test('only the confirmed address of the linked login is used', async () => {
  const subject = '11111111-1111-4111-8111-111111111111';
  let user = { email: 'a@example.org', email_confirmed_at: '2026-01-01' };
  const requested = [];
  const client = mock.method(supabase, 'adminClient', () => ({ auth: { admin: { getUserById: async id => {
    requested.push(id);
    return { data: { user }, error: null };
  } } } }));
  try {
    assert.equal(await decisions.verifiedAddress(cds.db, 'offender'), null);
    assert.equal(await decisions.verifiedAddress(cds.db, `supabase|${subject}`), 'a@example.org');
    await INSERT.into('hwb.db.AuthIdentities').entries({ subject, internalId: 'offender', proofReference: 'test' });
    assert.equal(await decisions.verifiedAddress(cds.db, 'offender'), 'a@example.org');
    user = { email: 'a@example.org', email_confirmed_at: null };
    assert.equal(await decisions.verifiedAddress(cds.db, 'offender'), null);
    assert.deepEqual(requested, [subject, subject, subject]);
  } finally {
    client.mock.restore();
    await DELETE.from('hwb.db.AuthIdentities').where({ subject });
  }
});

test('decisions follow export, account takeover, account deletion and the 12-month retention', async () => {
  await pending({ reportId: cds.utils.uuid(), decidedBy: 'admin' });
  const [exported] = (await collectMyData(cds.db, 'offender')).ModerationDecisions;
  assert.equal(exported.reason, REASON);
  assert.ok(!('reportId' in exported) && !('decidedBy' in exported));
  assert.deepEqual((await collectMyData(cds.db, 'reporter')).ModerationDecisions, []);

  await cds.db.tx(tx => mergeAccountData(tx, 'offender', 'auth0|old'));
  assert.equal((await only()).targetUser, 'auth0|old');
  await cds.db.tx(tx => mergeAccountData(tx, 'admin', 'auth0|admin'));
  assert.equal((await only()).decidedBy, 'auth0|admin');
  await cds.db.tx(tx => eraseMyData(tx, 'auth0|admin', false));
  assert.equal((await only()).decidedBy, null);
  await cds.db.tx(tx => eraseMyData(tx, 'auth0|old', false));
  assert.deepEqual(await SELECT.from(DECISIONS), []);

  await pending({ decidedAt: '2027-03-01T00:00:00.000Z' });
  assert.equal(await deleteExpiredReports(cds.db, new Date('2028-02-29T23:00:00.000Z')), 0);
  assert.equal(await deleteExpiredReports(cds.db, new Date('2028-03-01T00:00:00.001Z')), 1);
});

test('a retry by an admin starts a new series only for undelivered mails', async () => {
  const decisionId = await pending({ targetUser: 'supabase|22222222-2222-4222-8222-222222222222', deliveryStatus: 'failed', attempts: 5, deliveryError: 'rate_limited', firstAttemptAt: '2026-12-01T00:00:00.000Z' });
  const saved = [...cds.env.profiles];
  // Make the lookup fail so nothing is sent.
  const client = mock.method(supabase, 'adminClient', () => { throw new Error('offline'); });
  Object.assign(process.env, { RESEND_API_KEY: 'k', MODERATION_MAIL_FROM: 'f' });
  cds.env.profiles.splice(0, saved.length, 'production');
  try {
    assert.equal((await call('retryModerationDecision', 'admin', { decisionId })).status, 200);
    // The request already waited for the first attempt.
    assert.deepEqual([(await only()).deliveryStatus, (await only()).deliveryError, (await only()).attempts], ['pending', 'lookup_failed', 1]);
    assert.equal((await call('retryModerationDecision', 'admin', { decisionId })).status, 409);
  } finally {
    cds.env.profiles.splice(0, cds.env.profiles.length, ...saved);
    delete process.env.RESEND_API_KEY;
    delete process.env.MODERATION_MAIL_FROM;
    client.mock.restore();
  }
});

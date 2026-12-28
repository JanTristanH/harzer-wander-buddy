// Daily mail to all admins about content that waits for a review (docs/content-moderation.md).
//
// - A time trigger outside of the app calls the route once a day; without open work no mail is sent.
// - The mail contains counts and links only: no names, pictures, texts or IDs.
// - Resend's idempotency key is the day in Berlin and the admin, so repeated calls never send a second mail.
const crypto = require('node:crypto');
const cds = require('@sap/cds');
const { failureKind, withRetry } = require('./background-tasks');
const { mailConfig, sendWithResend } = require('./moderation-decisions');
const { renderMail } = require('./moderation-mail');

const ADMIN_URL = 'https://app.harzer-wander-buddy.de/app/rnweb/admin';
const SECRET_MIN = 32;

const QUEUES = [
  { entity: 'hwb.db.ExternalUsers', where: { pendingPicture: { '!=': null } },
    one: 'Profilbild zur Freigabe', many: 'Profilbilder zur Freigabe', url: `${ADMIN_URL}/moderation` },
  { entity: 'hwb.db.ContentReports', where: { status: 'open' },
    one: 'offene Profilmeldung', many: 'offene Profilmeldungen', url: `${ADMIN_URL}/moderation` },
  { entity: 'hwb.db.StampNotices', where: { source: 'community', status: 'pending' },
    one: 'Hinweis zu Stempelstellen', many: 'Hinweise zu Stempelstellen', url: ADMIN_URL },
];

/** All accounts with the admin role and a confirmed address. The role lives in Supabase Auth only. */
async function adminRecipients(client = require('./supabase-auth').adminClient()) {
  const admins = [];
  // Until a page is empty: the library reads only the first digit of `nextPage`.
  for (let page = 1; ; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error('lookup');
    if (!data.users.length) break;
    admins.push(...data.users.filter(user => user.email && user.email_confirmed_at
      && Array.isArray(user.app_metadata?.roles) && user.app_metadata.roles.includes('admin')));
  }
  return admins.map(({ id, email }) => ({ id, email }));
}

async function openWork(db) {
  const work = [];
  for (const { entity, where, one, many, url } of QUEUES) {
    const row = await db.run(cds.ql.SELECT.one.from(entity).columns('count(1) as total').where(where));
    const count = Number(row?.total || 0);
    if (count) work.push({ count, label: `${count} ${count === 1 ? one : many}`, url });
  }
  return work;
}

function renderDigest(work) {
  const total = work.reduce((sum, { count }) => sum + count, 0);
  return renderMail({
    subject: `Harzer Wanderbuddy: ${total} ${total === 1 ? 'offene Prüfung' : 'offene Prüfungen'}`,
    title: 'Offene Prüfungen',
    sections: [
      { paragraphs: ['Diese Inhalte warten auf deine Entscheidung:'] },
      { links: work },
      { paragraphs: ['Diese E-Mail kommt höchstens einmal am Tag und nur, wenn etwas offen ist.'] },
    ],
  });
}

/** Resolves to `nothing_open`, `sent`, `already_sent`, `not_configured` or a fixed error. */
async function sendDigest({ config = mailConfig(), recipients = adminRecipients, send = sendWithResend, now = new Date() } = {}) {
  if (!config) return 'not_configured';
  const db = await cds.connect.to('db');
  const work = await withRetry(() => openWork(db));
  if (!work.length) return 'nothing_open';
  let admins;
  try { admins = await recipients(); } catch { return 'lookup_failed'; }
  if (!admins.length) return 'no_recipient';
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now);
  const mail = renderDigest(work);
  let sent = 0, failure;
  // One mail each, so that admins do not see each other's address. After a failure the trigger calls
  // again; whoever got today's mail already keeps the same key and gets no second one.
  for (const { id, email } of admins) {
    const { error } = await send(config, { to: email, key: `admin-digest/${day}/${id}`, mail });
    if (!error) sent += 1;
    // Same day, but other counts: this mail went out already.
    else if (error !== 'idempotency_conflict') failure = error;
  }
  return failure || (sent ? 'sent' : 'already_sent');
}

const digest = value => crypto.createHash('sha256').update(value).digest();

function authorized(header, secret) {
  return crypto.timingSafeEqual(digest(header || ''), digest(`Bearer ${secret}`));
}

function registerAdminDigestRoute(app, { run = sendDigest, secret = () => process.env.ADMIN_DIGEST_SECRET?.trim() } = {}) {
  app.post('/internal/admin-digest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = secret();
    if (!expected || expected.length < SECRET_MIN) return res.sendStatus(404);
    if (!authorized(req.headers.authorization, expected)) return res.sendStatus(401);
    let status;
    try {
      status = await run();
    } catch (error) {
      status = `failed_${failureKind(error)}`;
    }
    const ok = ['nothing_open', 'sent', 'already_sent'].includes(status);
    // No counts: the caller may keep the response in its log.
    console[ok ? 'info' : 'error']('[admin-digest]', status);
    // Any other status than 2xx makes the trigger try again.
    res.status(ok ? 200 : 503).json({ status });
  });
}

module.exports = { adminRecipients, sendDigest, registerAdminDigestRoute };

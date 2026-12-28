// Daily mail to the admin about content that waits for a review (docs/content-moderation.md).
//
// - A time trigger outside of the app calls the route once a day; without open work no mail is sent.
// - The mail contains counts and links only: no names, pictures, texts or IDs.
// - Resend's idempotency key is the day in Berlin, so repeated calls never send a second mail.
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

function digestConfig(env = process.env, mail = mailConfig(env)) {
  const to = (env.ADMIN_DIGEST_TO || '').split(',').map(address => address.trim()).filter(Boolean);
  return mail && to.length ? { ...mail, to } : null;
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

/** Resolves to `nothing_open`, `sent`, `already_sent`, `not_configured` or the error of the provider. */
async function sendDigest({ config = digestConfig(), send = sendWithResend, now = new Date() } = {}) {
  if (!config) return 'not_configured';
  const db = await cds.connect.to('db');
  const work = await withRetry(() => openWork(db));
  if (!work.length) return 'nothing_open';
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now);
  const { error } = await send(config, { to: config.to, key: `admin-digest/${day}`, mail: renderDigest(work) });
  // Same day, but other counts: today's mail went out already.
  if (error === 'idempotency_conflict') return 'already_sent';
  return error || 'sent';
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

module.exports = { digestConfig, sendDigest, registerAdminDigestRoute };

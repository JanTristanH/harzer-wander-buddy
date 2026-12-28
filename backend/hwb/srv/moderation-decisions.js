// Moderation decisions and their delivery by e-mail (docs/content-moderation.md).
//
// - The decision is stored in the transaction of the measure. Delivery runs after the commit,
//   so a failing mail never undoes a measure.
// - The recipient is resolved at sending time from Supabase Auth and is never stored.
// - Logs contain counts only: no addresses, reasons, IDs or provider responses.
const cds = require('@sap/cds');
const { operator } = require('./legal-content');
const { renderDecisionMail } = require('./moderation-mail');
const { isTransient, withRetry, startWorker, runAfterCommit } = require('./background-tasks');

const DECISIONS = 'hwb.db.ModerationDecisions';
const REASON_MIN = 20;
const REASON_MAX = 2000;
const MODERATED_PROFILE_NAME = 'Profil moderiert';
const MODERATED_TOUR_NAME = 'Tour moderiert';
const MODERATED_BOOKLET_NAME = 'Heft moderiert';

// Waiting time after the 1st, 2nd, ... attempt; the last failed attempt ends the delivery.
const RETRY_MINUTES = [1, 5, 30, 120, 360];
// Resend remembers an idempotency key for 24 hours. A later automatic attempt could duplicate a
// mail whose confirmation was lost, so it is left to an admin.
const RETRY_WINDOW_MS = 23 * 3600000;

/** Sending needs explicit configuration and a production server; previews, tests and local servers never send. */
function mailConfig(env = process.env, profiles = cds.env.profiles) {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.MODERATION_MAIL_FROM?.trim();
  if (!apiKey || !from || !profiles.includes('production') || profiles.includes('dev-basic')) return null;
  return { apiKey, from };
}

const words = value => (String(value ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
const containsPhrase = (haystack, needle) => needle.length > 0 && ` ${haystack.join(' ')} `.includes(` ${needle.join(' ')} `);

function validReason(req, value) {
  const reason = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    return req.reject(400, `Bitte begründe die Entscheidung konkret (${REASON_MIN} bis ${REASON_MAX} Zeichen). Fehlt das Eingabefeld, aktualisiere die App.`);
  }
  return reason;
}

// The affected person reads the reason. Catch the obvious ways to reveal the reporter; the
// admin remains responsible for paraphrases.
async function rejectReporterDetails(req, tx, report, reason) {
  const text = words(reason);
  const reported = words(report.reason);
  const size = Math.min(8, reported.length);
  if (size >= 5) for (let i = 0; i + size <= reported.length; i++) {
    if (containsPhrase(text, reported.slice(i, i + size))) {
      return req.reject(400, 'Die Begründung übernimmt Text aus der Meldung. Bitte formuliere sie neu, damit die meldende Person geschützt bleibt.');
    }
  }
  if (!report.createdBy) return;
  const people = await tx.run(cds.ql.SELECT.from('hwb.db.ExternalUsers').columns('ID', 'name', 'email')
    .where({ ID: { in: [report.createdBy, report.targetUser] } }));
  const reporter = people.find(row => row.ID === report.createdBy);
  const target = people.find(row => row.ID === report.targetUser);
  const name = words(reporter?.name);
  const lower = reason.toLowerCase();
  const revealed = [report.createdBy, reporter?.email].some(value => value && lower.includes(value.toLowerCase()))
    || (name.join('').length >= 3 && name.join(' ') !== 'wanderbuddy' && name.join(' ') !== words(target?.name).join(' ')
      && containsPhrase(text, name));
  if (revealed) return req.reject(400, 'Die Begründung nennt die meldende Person. Bitte formuliere sie ohne diese Angabe.');
}

/** What the measure removes and whether the account is restricted already. Must run before the measure. */
async function moderationEffect(tx, userId) {
  const { SELECT } = cds.ql;
  const count = async (entity, where) => Number((await tx.run(SELECT.one.from(entity)
    .columns('count(1) as total').where(where)))?.total || 0);
  const user = await tx.run(SELECT.one.from('hwb.db.ExternalUsers').columns('name', 'picture', 'pendingPicture', 'contentRestricted')
    .where({ ID: userId }));
  const tours = await count('hwb.db.Tours', { createdBy: userId, name: { '!=': MODERATED_TOUR_NAME } });
  const booklets = await count('hwb.db.StampBooklets', { createdBy: userId, name: { '!=': MODERATED_BOOKLET_NAME } });
  const images = await count('hwb.db.Attachments_local', { createdBy: userId });
  const affected = [
    user?.name && user.name !== MODERATED_PROFILE_NAME && 'Profilname',
    (user?.picture || user?.pendingPicture) && 'Profilbild',
    tours && (tours === 1 ? 'Name von 1 Tour' : `Namen von ${tours} Touren`),
    booklets && (booklets === 1 ? 'Name von 1 Stempelheft' : `Namen von ${booklets} Stempelheften`),
    images && (images === 1 ? '1 hochgeladenes Bild' : `${images} hochgeladene Bilder`),
  ].filter(Boolean);
  return { affected, restrictionExisted: !!user?.contentRestricted };
}

const render = decision => renderDecisionMail({ ...decision, appealEmail: operator.email });

/** Stores the decision with the measure and triggers the delivery after the commit. */
async function recordDecision(req, { targetUser, reportId = null, measure, reason = null, affected = [], restrictionExisted = false }) {
  const ID = cds.utils.uuid();
  const now = new Date().toISOString();
  const deliveryStatus = ['no_action', 'restriction_lifted'].includes(measure) ? 'not_required' : mailConfig() ? 'pending' : 'not_configured';
  await cds.tx(req).run(cds.ql.INSERT.into(DECISIONS).entries({ ID, targetUser, reportId, measure, reason,
    affected: affected.join('\n'), restrictionExisted, decidedAt: now, decidedBy: req.user.id, deliveryStatus, attempts: 0, nextAttemptAt: now }));
  if (deliveryStatus === 'pending') deliverAfterCommit(req, ID);
  return deliveryStatus === 'pending' ? 'Die Begründung wird per E-Mail zugestellt.'
    : 'Der E-Mail-Versand ist nicht konfiguriert; die Person wurde nicht benachrichtigt.';
}

/** Records who lifted a restriction, when and why. Mails that would still announce it are stopped. */
async function recordLift(req, { targetUser, reason }) {
  await cds.tx(req).run(cds.ql.UPDATE(DECISIONS).set({ deliveryStatus: 'superseded' }).where({ targetUser,
    measure: 'account_moderated', deliveryStatus: { in: ['pending', 'failed', 'not_configured'] } }));
  await recordDecision(req, { targetUser, measure: 'restriction_lifted', reason });
}

const deliverAfterCommit = (req, id) => runAfterCommit(req, 'moderation-mail', () => processDeliveries({ id }));

/** The verified address of the login behind a profile, or null. */
async function verifiedAddress(db, userId) {
  const auth = require('./supabase-auth');
  const link = await db.run(cds.ql.SELECT.one.from('hwb.db.AuthIdentities').where({ internalId: userId, revokedAt: null }));
  const subject = link?.subject || (userId.startsWith('supabase|') ? userId.slice('supabase|'.length) : null);
  if (!subject || !auth.UUID.test(subject)) return null;
  const { data, error } = await auth.adminClient().auth.admin.getUserById(subject);
  if (error?.status === 404) return null;
  if (error || !data?.user) throw new Error('lookup');
  return data.user.email_confirmed_at && data.user.email ? data.user.email : null;
}

/** Returns { id } on success or { error, retry }. Never exposes the provider's response text. */
async function sendWithResend({ apiKey, from }, { to, key, mail }) {
  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
        'User-Agent': 'hwb-backend', 'Idempotency-Key': key },
      body: JSON.stringify({ from, to: [to].flat(), reply_to: operator.email, ...mail }),
    });
  } catch { return { error: 'no_response', retry: true }; }
  const body = await response.json().catch(() => ({}));
  if (response.ok) return { id: typeof body?.id === 'string' ? body.id.slice(0, 100) : null };
  const { status } = response;
  if (status === 409 && body?.name === 'invalid_idempotent_request') return { error: 'idempotency_conflict' };
  if (status === 409 || status === 408 || status >= 500) return { error: 'provider_unavailable', retry: true };
  if (status === 429) return { error: 'rate_limited', retry: true };
  if (status === 401 || status === 403) return { error: 'provider_configuration' };
  return { error: 'provider_rejected' };
}

/** Sends due mails. Several instances may run this at the same time: every attempt is claimed atomically. */
async function processDeliveries({ id, config = mailConfig(), lookup = verifiedAddress, send = sendWithResend, now = new Date() } = {}) {
  const { SELECT, UPDATE } = cds.ql;
  // Leave pending rows alone: another revision with configuration may own them.
  if (!config) return { sent: 0, failed: 0 };
  // Goes on while the CPU is paused: a run may wake up hours after it started.
  const started = Date.now();
  const clock = () => now.getTime() + Date.now() - started;
  const db = await cds.connect.to('db');
  const due = await db.run(SELECT.from(DECISIONS)
    .where({ deliveryStatus: 'pending', nextAttemptAt: { '<=': now.toISOString() }, ...(id && { ID: id }) })
    .orderBy('nextAttemptAt', 'ID').limit(20));
  const result = { sent: 0, failed: 0 };
  for (const decision of due) {
    const attempts = decision.attempts + 1;
    const time = clock(), lastAttemptAt = new Date(time).toISOString();
    const own = { ID: decision.ID, deliveryStatus: 'pending', attempts, lastAttemptAt };
    const firstAttemptAt = decision.firstAttemptAt || lastAttemptAt;
    const last = attempts >= RETRY_MINUTES.length;
    const expired = () => clock() - Date.parse(firstAttemptAt) > RETRY_WINDOW_MS;
    // A crash after this claim leaves the row pending; it is retried with the same key.
    const claimed = await db.run(UPDATE(DECISIONS).set({ attempts, firstAttemptAt, lastAttemptAt,
      nextAttemptAt: new Date(time + RETRY_MINUTES[Math.min(attempts, RETRY_MINUTES.length) - 1] * 60000).toISOString() })
      .where({ ID: decision.ID, deliveryStatus: 'pending', attempts: decision.attempts }));
    if (!claimed) continue;
    let to, outcome;
    try {
      if (!expired()) to = await withRetry(() => lookup(db, decision.targetUser));
    } catch (error) {
      // Without a database the claim stays open, so that not even the last attempt counts as failed.
      if (isTransient(error)) throw error;
      outcome = { error: 'lookup_failed', retry: true };
    }
    // Another instance took over, or the restriction was lifted meanwhile.
    if (!await withRetry(() => db.run(SELECT.one.from(DECISIONS).columns('ID').where(own)))) continue;
    // More attempts than planned are fine: the last one was interrupted. Same key, same window.
    if (expired()) outcome = { error: 'retry_window_expired' };
    else if (!outcome && !to) outcome = { error: 'no_verified_address' };
    else if (!outcome) {
      try {
        outcome = await send(config, { to, key: `moderation-decision/${decision.ID}`, mail: render(decision) });
      } catch { outcome = { error: 'lookup_failed', retry: true }; }
    }
    if (!outcome.error) {
      result.sent += 1;
      await withRetry(() => db.run(UPDATE(DECISIONS).set({ deliveryStatus: 'sent', deliveryError: null, sentAt: new Date().toISOString(),
        providerMessageId: outcome.id })
        // Also when the restriction was lifted meanwhile: the mail is out.
        .where({ ...own, deliveryStatus: { in: ['pending', 'superseded'] } })));
    } else {
      result.failed += 1;
      await withRetry(() => db.run(UPDATE(DECISIONS).set({ deliveryError: outcome.error,
        ...(outcome.retry && !last ? {} : { deliveryStatus: 'failed' }) }).where(own)));
    }
  }
  if (result.sent || result.failed) console.info('[moderation-mail]', JSON.stringify(result));
  return result;
}

function registerModerationDecisions(service) {
  const { SELECT, UPDATE } = cds.ql;
  service.on('previewModerationDecision', async req => {
    if (!req.user.is('admin')) return req.reject(403, 'Administrator access required');
    const tx = cds.tx(req);
    const reason = validReason(req, req.data.reason);
    const decision = { measure: 'picture_rejected', affected: 'Eingereichtes Profilbild' };
    if (req.data.reportId) {
      const report = await tx.run(SELECT.one.from('hwb.db.ContentReports').where({ ID: req.data.reportId }));
      if (!report) return req.reject(404, 'Meldung nicht gefunden.');
      await rejectReporterDetails(req, tx, report, reason);
      decision.measure = 'account_moderated';
      const effect = await moderationEffect(tx, report.targetUser);
      Object.assign(decision, effect, { affected: effect.affected.join('\n') });
    }
    const { subject, text } = render({ ...decision, reason, decidedAt: new Date().toISOString() });
    return { subject, text, deliveryConfigured: !!mailConfig() };
  });
  service.on('retryModerationDecision', async req => {
    if (!req.user.is('admin')) return req.reject(403, 'Administrator access required');
    if (!mailConfig()) return req.reject(409, 'Der E-Mail-Versand ist nicht konfiguriert.');
    const updated = await cds.tx(req).run(UPDATE(DECISIONS).set({ deliveryStatus: 'pending', deliveryError: null, attempts: 0,
      firstAttemptAt: null, nextAttemptAt: new Date().toISOString() })
      .where({ ID: req.data.decisionId, deliveryStatus: { in: ['failed', 'not_configured'] } }));
    if (!updated) return req.reject(409, 'Diese E-Mail wurde bereits gesendet oder wird gerade zugestellt. Bitte aktualisieren.');
    deliverAfterCommit(req, req.data.decisionId);
    return 'Die E-Mail wird erneut versendet.';
  });
}

function startModerationMailWorker() {
  if (!mailConfig()) return;
  startWorker('moderation-mail', () => processDeliveries(), 60000);
}

module.exports = { mailConfig, validReason, rejectReporterDetails, moderationEffect, recordDecision, recordLift, verifiedAddress, sendWithResend,
  processDeliveries, registerModerationDecisions, startModerationMailWorker,
  MODERATED_PROFILE_NAME, MODERATED_TOUR_NAME, MODERATED_BOOKLET_NAME };

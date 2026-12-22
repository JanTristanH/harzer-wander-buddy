const cds = require('@sap/cds');
const { operator } = require('./legal-content');

// Every wording people may have agreed to. Never edit or remove a published version, it is part
// of the proof: add a new one and point CURRENT_VERSION to it.
const TEXTS = {
  '2026-12-22': email => `Ja, ${operator.name} darf mir den Newsletter mit Informationen und Werbung zu Harzer Wanderbuddy per E-Mail an ${email} schicken. Meine Einwilligung ist freiwillig und keine Voraussetzung für die Nutzung der App. Ich kann sie jederzeit in meinem Profil unter „Einstellungen“ oder per E-Mail an ${operator.email} widerrufen.`,
};
const CURRENT_VERSION = '2026-12-22';
const PLACES = ['onboarding', 'profile'];

async function readConsent(tx, userId) {
  const { SELECT } = cds.ql;
  const consent = await tx.run(SELECT.one.from('hwb.db.NewsletterConsents')
    .where({ userId, withdrawnAt: null }).orderBy('grantedAt desc'));
  const email = consent?.email
    ?? (await tx.run(SELECT.one.from('hwb.db.ExternalUsers').columns('email').where({ ID: userId })))?.email ?? null;
  const textVersion = consent?.textVersion ?? CURRENT_VERSION;
  return { granted: !!consent, grantedAt: consent?.grantedAt ?? null, email, textVersion,
    text: email ? TEXTS[textVersion](email) : null };
}

function registerNewsletterConsent(service) {
  // Writes of one account are serialized by the row lock in account-privacy.js.
  service.on('getNewsletterConsent', req => {
    req.http?.res?.setHeader('Cache-Control', 'no-store');
    return readConsent(cds.tx(req), req.user.id);
  });
  service.on('grantNewsletterConsent', async req => {
    const { textVersion, email, place } = req.data;
    if (!PLACES.includes(place)) return req.reject(400, 'Ungültiger Ort der Einwilligung.');
    const tx = cds.tx(req);
    const current = await readConsent(tx, req.user.id);
    if (current.granted) return current;
    if (!current.email) return req.reject(400, 'Für dein Konto ist keine E-Mail-Adresse hinterlegt.');
    if (textVersion !== current.textVersion || email !== current.email) {
      return req.reject(409, 'Der Einwilligungstext hat sich geändert. Bitte lies ihn noch einmal.');
    }
    await tx.run(cds.ql.INSERT.into('hwb.db.NewsletterConsents').entries({
      ID: cds.utils.uuid(), userId: req.user.id, email, textVersion,
      grantedAt: new Date().toISOString(), grantedIn: place,
    }));
    return readConsent(tx, req.user.id);
  });
  service.on('withdrawNewsletterConsent', async req => {
    const { place } = req.data;
    if (!PLACES.includes(place)) return req.reject(400, 'Ungültiger Ort des Widerrufs.');
    const tx = cds.tx(req);
    await tx.run(cds.ql.UPDATE('hwb.db.NewsletterConsents')
      .set({ withdrawnAt: new Date().toISOString(), withdrawnIn: place })
      .where({ userId: req.user.id, withdrawnAt: null }));
    return readConsent(tx, req.user.id);
  });
}

module.exports = { TEXTS, CURRENT_VERSION, registerNewsletterConsent };

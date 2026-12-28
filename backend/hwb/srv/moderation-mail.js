// Mail about a moderation decision. Text and HTML come from the same sections, so the admin
// preview (text) shows everything the affected person reads.
// Wording is approved by the operator; see docs/content-moderation.md before changing it.
const { operator } = require('./legal-content');

const RULES = 'Grundlage sind die Nutzungs- und Sicherheitshinweise des Harzer Wanderbuddy. Danach dürfen in Profilen, Bildern, Touren- und Heftnamen keine rechtswidrigen, beleidigenden, diskriminierenden oder gefährdenden Inhalte und keine personenbezogenen Daten Dritter ohne Erlaubnis veröffentlicht werden. Außerdem dürfen nur Bilder verwendet werden, an denen die erforderlichen Rechte bestehen.';

const MAILS = {
  account_moderated: {
    subject: 'Hinweis zu deinem Konto beim Harzer Wanderbuddy',
    title: 'Moderationsentscheidung zu deinem Konto',
    // Names only what this decision did: after an earlier one there may be nothing left to remove or restrict.
    intro: (date, { affected, restrictionExisted }) => {
      const kept = 'Dein Konto war bereits für weitere Veröffentlichungen gesperrt. Diese Sperre bleibt bestehen.';
      if (affected) return `Am ${date} hat ein Administrator nach einer Meldung Inhalte deines Kontos entfernt oder durch neutrale Bezeichnungen ersetzt. ${
        restrictionExisted ? kept : 'Außerdem wurde dein Konto für weitere Veröffentlichungen gesperrt.'}`;
      return restrictionExisted
        ? `Am ${date} hat ein Administrator eine Meldung zu deinem Konto geprüft. Dabei wurden keine Inhalte entfernt oder ersetzt. ${kept}`
        : `Am ${date} hat ein Administrator dein Konto nach einer Meldung für weitere Veröffentlichungen gesperrt. Dabei wurden keine Inhalte entfernt oder ersetzt.`;
    },
    consequences: [
      'Du kannst deinen Profilnamen nicht mehr ändern und dein Profilbild weder ändern noch neu einreichen. Außerdem kannst du keine neuen Touren oder Stempelhefte anlegen, eigene Touren nicht mehr ändern, eigene Stempelhefte nicht mehr umbenennen und keine Bilder hochladen.',
      'Die Sperre gilt nur für dieses Konto und in der ganzen App. Sie hat kein Enddatum und gilt, bis ein Administrator sie aufhebt.',
      'Ist deine Beschwerde berechtigt, kann ein Administrator die Sperre aufheben. Entfernte Bilder und ersetzte Namen werden dadurch nicht wiederhergestellt.',
      'Du kannst dich weiterhin anmelden. Deine Stempelbesuche und privaten Notizen bleiben erhalten.',
    ],
  },
  picture_rejected: {
    subject: 'Hinweis zu deinem Profilbild beim Harzer Wanderbuddy',
    title: 'Dein Profilbild wurde nicht freigegeben',
    intro: date => `Am ${date} hat ein Administrator dein eingereichtes Profilbild bei der Prüfung vor der Veröffentlichung abgelehnt und gelöscht.`,
    consequences: [
      'Das Bild wurde nicht veröffentlicht. Dein Konto wird durch diese Entscheidung nicht gesperrt.',
      'Ein bereits freigegebenes Profilbild bleibt erhalten. Du kannst in der App ein neues Profilbild einreichen.',
    ],
  },
};

const escapeHtml = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function renderDecisionMail({ measure, affected, restrictionExisted, reason, decidedAt, appealEmail }) {
  const mail = MAILS[measure];
  if (!mail) throw new Error('No mail for this measure');
  const date = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeZone: 'Europe/Berlin' }).format(new Date(decidedAt));
  const sections = [
    { paragraphs: [mail.intro(date, { affected, restrictionExisted })] },
    ...(affected ? [{ heading: 'Betroffene Inhalte', items: affected.split('\n') }] : []),
    { heading: 'Folgen für dein Konto', paragraphs: mail.consequences },
    { heading: 'Begründung', quote: reason },
    { heading: 'Grundlage und Prüfung', paragraphs: ['Diese Entscheidung hat ein Administrator getroffen, kein automatisches System.', RULES] },
    { heading: 'Wenn du die Entscheidung für falsch hältst', paragraphs: [
      `Du kannst direkt auf diese E-Mail antworten oder an ${appealEmail} schreiben. Schildere bitte kurz, warum du die Entscheidung für falsch hältst.`,
      'Unabhängig von einer Beschwerde bei uns kannst du die Entscheidung gerichtlich überprüfen lassen.',
    ] },
  ];
  return renderMail({ subject: mail.subject, title: mail.title, sections });
}

/** Text and HTML of a mail in the common layout. A section has `paragraphs`, `items`, `links` or a `quote`. */
function renderMail({ subject, title, sections }) {
  const sender = ['Harzer Wanderbuddy', operator.name, operator.address, `E-Mail: ${operator.email}`];

  const text = ['Harzer Wanderbuddy', title, ...sections.map(({ heading, items: list, links, quote, paragraphs }) =>
    (heading ? `${heading}\n` : '') + (list ? list.map(item => `- ${item}`).join('\n')
      : links ? links.map(({ label, url }) => `- ${label}\n  ${url}`).join('\n') : quote ?? paragraphs.join('\n\n'))),
  `--\n${sender.join('\n')}`].join('\n\n');

  const paragraph = value => `<p style="margin:0 0 16px;">${escapeHtml(value)}</p>`;
  const body = sections.map(({ heading, items: list, links, quote, paragraphs }) => [
    heading && `<h2 style="margin:20px 0 8px;font-size:16px;line-height:1.4;color:#263127;">${escapeHtml(heading)}</h2>`,
    list && `<ul style="margin:0 0 16px;padding-left:20px;">${list.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`,
    links && `<ul style="margin:0 0 16px;padding-left:20px;">${links.map(({ label, url }) =>
      `<li style="margin:0 0 8px;"><a href="${escapeHtml(url)}" style="color:#25643c;">${escapeHtml(label)}</a></li>`).join('')}</ul>`,
    quote && `<p style="margin:0 0 16px;padding:12px 16px;background:#f6f1e7;border-radius:8px;overflow-wrap:anywhere;">${escapeHtml(quote).replace(/\n/g, '<br>')}</p>`,
    ...(paragraphs || []).map(paragraph),
  ].filter(Boolean).join('\n')).join('\n');
  const html = `<!doctype html>
<html lang="de">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f6f1e7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1e7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:#263127;font-size:16px;line-height:1.5;"><tr><td style="padding:28px 28px 24px;">
<p style="margin:0 0 16px;font-size:14px;color:#25643c;font-weight:bold;">Harzer Wanderbuddy</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#263127;">${title}</h1>
${body}
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e7dfd0;font-size:13px;line-height:1.5;color:#5b655c;">${sender.map(escapeHtml).join('<br>')}</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
  return { subject, text, html };
}

module.exports = { renderDecisionMail, renderMail };

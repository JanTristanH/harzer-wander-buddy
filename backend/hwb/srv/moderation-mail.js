// Mail about a moderation decision. Text and HTML come from the same sections, so the admin
// preview (text) shows everything the affected person reads.
// Wording is approved by the operator; see docs/content-moderation.md before changing it.
const { operator } = require('./legal-content');

const RULES = 'Grundlage sind die Nutzungs- und Sicherheitshinweise des Harzer Wanderbuddy. Danach dürfen in Profilen, Bildern und Tourennamen keine rechtswidrigen, beleidigenden, diskriminierenden oder gefährdenden Inhalte und keine personenbezogenen Daten Dritter ohne Erlaubnis veröffentlicht werden. Außerdem dürfen nur Bilder verwendet werden, an denen die erforderlichen Rechte bestehen.';

const MAILS = {
  account_moderated: {
    subject: 'Hinweis zu deinem Konto beim Harzer Wanderbuddy',
    title: 'Moderationsentscheidung zu deinem Konto',
    intro: date => `Am ${date} hat ein Administrator nach einer Meldung Inhalte deines Kontos entfernt oder durch neutrale Bezeichnungen ersetzt. Außerdem wurde dein Konto für weitere Veröffentlichungen gesperrt.`,
    // Nothing left to remove, e.g. after an earlier decision.
    nothingLeft: 'Weitere Veröffentlichungen deines Kontos',
    consequences: [
      // Says "umbenennen", not "ändern": updateTourByPOIList still changes the route of existing tours.
      'Du kannst deinen Profilnamen nicht mehr ändern und dein Profilbild weder ändern noch neu einreichen. Außerdem kannst du keine neuen Touren anlegen, eigene Touren nicht mehr umbenennen und keine Bilder hochladen.',
      'Die Sperre gilt nur für dieses Konto und in der ganzen App. Sie hat kein Enddatum und ist damit derzeit unbefristet.',
      'In der App gibt es derzeit keine Funktion, mit der Administratoren diese Sperre aufheben können.',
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

function renderDecisionMail({ measure, affected, reason, decidedAt, appealEmail }) {
  const mail = MAILS[measure];
  if (!mail) throw new Error('No mail for this measure');
  const date = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeZone: 'Europe/Berlin' }).format(new Date(decidedAt));
  const items = affected ? affected.split('\n') : [mail.nothingLeft];
  const sections = [
    { paragraphs: [mail.intro(date)] },
    { heading: 'Betroffene Inhalte', items },
    { heading: 'Folgen für dein Konto', paragraphs: mail.consequences },
    { heading: 'Begründung', quote: reason },
    { heading: 'Grundlage und Prüfung', paragraphs: ['Diese Entscheidung hat ein Administrator getroffen, kein automatisches System.', RULES] },
    { heading: 'Wenn du die Entscheidung für falsch hältst', paragraphs: [
      `Du kannst direkt auf diese E-Mail antworten oder an ${appealEmail} schreiben. Schildere bitte kurz, warum du die Entscheidung für falsch hältst.`,
      'Unabhängig von einer Beschwerde bei uns kannst du die Entscheidung gerichtlich überprüfen lassen.',
    ] },
  ];
  const sender = ['Harzer Wanderbuddy', operator.name, operator.address, `E-Mail: ${operator.email}`];

  const text = ['Harzer Wanderbuddy', mail.title, ...sections.map(({ heading, items: list, quote, paragraphs }) =>
    (heading ? `${heading}\n` : '') + (list ? list.map(item => `- ${item}`).join('\n') : quote ?? paragraphs.join('\n\n'))),
  `--\n${sender.join('\n')}`].join('\n\n');

  const paragraph = value => `<p style="margin:0 0 16px;">${escapeHtml(value)}</p>`;
  const body = sections.map(({ heading, items: list, quote, paragraphs }) => [
    heading && `<h2 style="margin:20px 0 8px;font-size:16px;line-height:1.4;color:#263127;">${escapeHtml(heading)}</h2>`,
    list && `<ul style="margin:0 0 16px;padding-left:20px;">${list.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`,
    quote && `<p style="margin:0 0 16px;padding:12px 16px;background:#f6f1e7;border-radius:8px;overflow-wrap:anywhere;">${escapeHtml(quote).replace(/\n/g, '<br>')}</p>`,
    ...(paragraphs || []).map(paragraph),
  ].filter(Boolean).join('\n')).join('\n');
  const html = `<!doctype html>
<html lang="de">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${mail.title}</title></head>
<body style="margin:0;padding:0;background:#f6f1e7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1e7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:#263127;font-size:16px;line-height:1.5;"><tr><td style="padding:28px 28px 24px;">
<p style="margin:0 0 16px;font-size:14px;color:#25643c;font-weight:bold;">Harzer Wanderbuddy</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#263127;">${mail.title}</h1>
${body}
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e7dfd0;font-size:13px;line-height:1.5;color:#5b655c;">${sender.map(escapeHtml).join('<br>')}</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
  return { subject: mail.subject, text, html };
}

module.exports = { renderDecisionMail };

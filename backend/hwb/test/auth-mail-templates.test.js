const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { buildAuthMailConfig, readTemplates, TEMPLATES } = require('../util/buildAuthMailConfig');

const templates = readTemplates();
const placeholders = text => [...text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map(match => match[1]);
// Typical English words of the Supabase default templates must not survive.
const ENGLISH = /\b(confirm|your|the|reset|password|sign up|signup|click|follow|email address|you|please|invite|account)\b/i;

test('every Supabase Auth mail has a German subject and a German HTML body', () => {
  assert.equal(templates.length, Object.keys(TEMPLATES).length);
  for (const { name, subject, html } of templates) {
    assert.ok(subject && subject.trim(), `${name}: subject missing`);
    assert.match(html, /<html lang="de">/, name);
    const visibleText = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\{\{[^}]*\}\}/g, ' ');
    assert.doesNotMatch(`${subject} ${visibleText}`, ENGLISH, `${name}: contains English text`);
    assert.match(visibleText, /[äöüß]|\b(dein|deine|deinem|du)\b/i, `${name}: no German content`);
  }
});

test('templates use only documented placeholders', () => {
  for (const { name, subject, html, allowed } of templates) {
    for (const placeholder of placeholders(`${subject}\n${html}`)) {
      assert.ok(allowed.includes(placeholder), `${name}: unexpected placeholder {{ ${placeholder} }}`);
    }
  }
});

test('link mails contain the confirmation link and no other link', () => {
  const linkMails = ['confirmation', 'recovery', 'email_change', 'invite', 'magic_link'];
  for (const { name, html } of templates) {
    const hrefs = [...html.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map(match => match[1] ?? match[2] ?? match[3]);
    if (linkMails.includes(name)) {
      assert.deepEqual(hrefs, ['{{ .ConfirmationURL }}'], `${name}: link must be the Supabase confirmation URL`);
      assert.ok((html.match(/\{\{ \.ConfirmationURL \}\}/g) || []).length >= 2, `${name}: plain-text fallback link missing`);
    } else {
      assert.deepEqual(hrefs, [], `${name}: no links expected`);
    }
    assert.doesNotMatch(html, /http:\/\/|src\s*=|<script|<img|<form|<iframe|\{\{\s*\.(SiteURL|RedirectTo|TokenHash|Data)/i, `${name}: unsafe or external content`);
  }
  assert.match(templates.find(t => t.name === 'reauthentication').html, /\{\{ \.Token \}\}/);
  assert.match(templates.find(t => t.name === 'email_change').html, /\{\{ \.NewEmail \}\}/);
});

test('builder emits Management API keys for all templates without side effects', () => {
  const config = buildAuthMailConfig();
  for (const key of ['confirmation', 'recovery', 'email_change', 'invite', 'magic_link', 'reauthentication',
    'password_changed_notification', 'email_changed_notification',
    'identity_linked_notification', 'identity_unlinked_notification']) {
    assert.equal(typeof config[`mailer_subjects_${key}`], 'string', key);
    assert.equal(typeof config[`mailer_templates_${key}_content`], 'string', key);
  }
  assert.ok(Object.keys(config).every(key => /^mailer_(subjects|templates)_/.test(key)),
    'notifications must not be enabled implicitly');
  const cli = JSON.parse(execFileSync(process.execPath, [require.resolve('../util/buildAuthMailConfig')], { encoding: 'utf8' }));
  assert.deepEqual(cli, config);
});

test('rendering with sample values leaves no unresolved placeholder', () => {
  const sample = {
    '.ConfirmationURL': 'https://example.supabase.co/auth/v1/verify?token=abc&type=signup&redirect_to=https://app.example.org/cb',
    '.Token': '123456', '.Email': 'wanderer@example.org', '.NewEmail': 'neu@example.org',
    '.OldEmail': 'alt@example.org', '.Provider': 'google',
  };
  for (const { name, subject, html } of templates) {
    const render = text => text.replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, key) => sample[key]);
    assert.doesNotMatch(render(`${subject}${html}`), /\{\{|undefined/, name);
  }
});

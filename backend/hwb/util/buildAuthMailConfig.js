#!/usr/bin/env node
// Builds the German Supabase Auth mail configuration from auth-mail/*.html and
// auth-mail/subjects.json. Prints the JSON body for the Management API
// (PATCH /v1/projects/{ref}/config/auth). It only reads local files: no network
// access, no Supabase call and no mail is sent. Applying it is an operator step,
// see docs/supabase-auth-mails.md.
const fs = require('node:fs');
const path = require('node:path');

const MAIL_DIR = path.join(__dirname, '..', 'auth-mail');
// template file -> Management API key suffix
const TEMPLATES = {
  confirmation: 'confirmation',
  recovery: 'recovery',
  email_change: 'email_change',
  invite: 'invite',
  magic_link: 'magic_link',
  reauthentication: 'reauthentication',
  password_changed_notification: 'password_changed_notification',
  email_changed_notification: 'email_changed_notification',
  identity_linked_notification: 'identity_linked_notification',
  identity_unlinked_notification: 'identity_unlinked_notification',
};
// Placeholders per template that Supabase documents for it.
const COMMON = ['.ConfirmationURL', '.Token', '.Email'];
const ALLOWED = {
  email_change: [...COMMON, '.NewEmail'],
  email_changed_notification: ['.Email', '.OldEmail'],
  identity_linked_notification: ['.Email', '.Provider'],
  identity_unlinked_notification: ['.Email', '.Provider'],
  password_changed_notification: ['.Email'],
};

function readTemplates(dir = MAIL_DIR) {
  const subjects = JSON.parse(fs.readFileSync(path.join(dir, 'subjects.json'), 'utf8'));
  return Object.keys(TEMPLATES).map(name => ({
    name,
    subject: subjects[name],
    html: fs.readFileSync(path.join(dir, `${name}.html`), 'utf8'),
    allowed: ALLOWED[name] || COMMON,
  }));
}

function buildAuthMailConfig(dir = MAIL_DIR) {
  const config = {};
  for (const { name, subject, html } of readTemplates(dir)) {
    const key = TEMPLATES[name];
    config[`mailer_subjects_${key}`] = subject;
    config[`mailer_templates_${key}_content`] = html;
  }
  return config;
}

if (require.main === module) process.stdout.write(`${JSON.stringify(buildAuthMailConfig(), null, 2)}\n`);
module.exports = { buildAuthMailConfig, readTemplates, TEMPLATES };

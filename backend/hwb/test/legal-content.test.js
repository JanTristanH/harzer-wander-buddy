const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { legalDocuments } = require('../srv/legal-content');

const transfer = { LEGAL_TRANSFER_DETAILS: 'Testangaben zu Garantien' };

test('privacy and deletion drafts depend on nonblank transfer details', () => {
  for (const env of [{}, { LEGAL_TRANSFER_DETAILS: '  ' }, transfer]) {
    const { ready, missing, documents } = legalDocuments(env);
    assert.equal(ready, env === transfer);
    assert.deepEqual(missing, ready ? [] : ['LEGAL_TRANSFER_DETAILS']);
    for (const key of ['privacy', 'deletion']) {
      assert.equal(documents[key].text.includes('Entwurf'), !ready);
    }
  }
});

test('the phone number appears next to the email in the imprint only', () => {
  const { imprint, ...others } = legalDocuments(transfer).documents;
  assert.ok(imprint.text.includes('\nE-Mail: info@harzer-wander-buddy.de\nTelefon: +49 1520 4342675\n'));
  for (const [key, { text }] of Object.entries(others)) assert.doesNotMatch(text, /Telefon:|4342675/, key);
});

test('the privacy policy names Frankfurt as the database region', () => {
  const { text } = legalDocuments({}).documents.privacy;
  assert.ok(text.includes('Supabase in eu-central-1 (Frankfurt am Main, Deutschland)'));
  assert.ok(text.includes('verwenden Frankfurt am Main (Deutschland) als Primärregion'));
  assert.doesNotMatch(text, /London|eu-west-2/);
});

test('release check requires operational configuration even with complete legal text', () => {
  const check = env => spawnSync(process.execPath, [require.resolve('../util/checkLegalRelease')], {
    cwd: __dirname,
    env: { DOTENV_CONFIG_PATH: 'nonexistent.env', ...env },
    encoding: 'utf8',
  });
  const blocked = check(transfer);
  assert.equal(blocked.status, 1);
  for (const reason of ['scheduler verification', 'Supabase Admin deletion credentials',
    'MOBILE_CORS_ORIGINS', 'SUPABASE_PUBLISHABLE_KEY']) {
    assert.ok(blocked.stderr.includes(reason), blocked.stderr);
  }
  const configured = check({
    ...transfer,
    ACCOUNT_DELETION_SCHEDULER_CONFIRMED: 'true',
    SUPABASE_ACCOUNT_DELETION_MODE: 'dedicated-project',
    SUPABASE_URL: 'https://project.example.org',
    SUPABASE_SECRET_KEY: 'test-only',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    MOBILE_CORS_ORIGINS: 'https://app.example.org',
  });
  assert.equal(configured.status, 0, configured.stderr);
});

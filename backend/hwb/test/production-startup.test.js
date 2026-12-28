const assert = require('node:assert/strict');
const { test } = require('node:test');
const startProduction = require('../util/startProduction');

// SQLite needs no Data API protection; deploy-database.test.js covers PostgreSQL.
const sqlite = { plugins: Promise.resolve(), requires: { db: { kind: 'sqlite' } } };

test('does not listen before schema deployment finishes, and reuses the runtime', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const events = [];
  const runtime = { ...sqlite, deploy: model => {
    assert.equal(model, '*');
    return { to: async database => {
      assert.equal(database, 'db');
      events.push('deploy');
      await gate;
      events.push('deployed');
    } };
  } };
  const starting = startProduction({ runtime, serve: () => events.push('listen'), deployOnStart: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['deploy']);
  release();
  await starting;
  assert.deepEqual(events, ['deploy', 'deployed', 'listen']);
});

test('a deployment failure rejects startup without listening', async () => {
  let listened = false;
  await assert.rejects(startProduction({
    runtime: { ...sqlite, deploy: () => ({ to: async () => { throw new Error('database unavailable'); } }) },
    serve: () => { listened = true; }, deployOnStart: true,
  }), /database unavailable/);
  assert.equal(listened, false);
});

test('a pre-migrated startup does not deploy the schema', async () => {
  const result = await startProduction({
    runtime: { ...sqlite, deploy: () => { throw new Error('unexpected deployment'); } },
    serve: () => 'listening', deployOnStart: false,
  });
  assert.equal(result, 'listening');
});

test('the production start names wrong settings and stops only without a usable login', async t => {
  const names = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'MAX_REQUESTS_PER_CALL', 'RESEND_API_KEY', 'MODERATION_MAIL_FROM'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => { for (const name of names) {
    if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name];
  } });
  const log = t.mock.method(console, 'error', () => {});
  const start = () => startProduction({ runtime: { ...sqlite, requires: { ...sqlite.requires, auth: { impl: 'srv/auth.js' } } },
    serve: () => 'listening', deployOnStart: false });
  Object.assign(process.env, { SUPABASE_URL: 'http://secret.example', SUPABASE_SECRET_KEY: '', MODERATION_MAIL_FROM: '',
    MAX_REQUESTS_PER_CALL: '1.000 Stück', RESEND_API_KEY: 'secret-value' });
  await assert.rejects(start(), /SUPABASE_URL.*SUPABASE_SECRET_KEY/);
  Object.assign(process.env, { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SECRET_KEY: 'secret-value' });
  assert.equal(await start(), 'listening');
  const output = log.mock.calls.map(call => call.arguments.join(' ')).join('\n');
  assert.match(output, /MAX_REQUESTS_PER_CALL/);
  assert.match(output, /MODERATION_MAIL_FROM/);
  assert.doesNotMatch(output, /secret|Stück/);
});

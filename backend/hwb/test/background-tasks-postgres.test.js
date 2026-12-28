const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { after, before, beforeEach, mock, test } = require('node:test');
const { Client } = require('pg');

// Row locks, lost connections and killed processes need PostgreSQL. Needs a disposable local superuser.
const adminUrl = process.env.HWB_TEST_POSTGRES_URL && new URL(process.env.HWB_TEST_POSTGRES_URL);
if (adminUrl && !['127.0.0.1', 'localhost'].includes(adminUrl.hostname)) {
  throw new Error('HWB_TEST_POSTGRES_URL must point to a local disposable database');
}
const options = { skip: !adminUrl && 'HWB_TEST_POSTGRES_URL is not set', timeout: 60_000 };
const worker = process.env.HWB_TEST_WORKER; // set in the second instance started below
const database = worker || `hwb_tasks_${randomUUID().slice(0, 8)}`;
const connection = adminUrl && { host: adminUrl.hostname, port: Number(adminUrl.port || 5432),
  user: decodeURIComponent(adminUrl.username), password: decodeURIComponent(adminUrl.password) };
const { pool } = require('../package.json').cds.requires.db['[production]'];
let cds, admin, db, privacy, decisions;

async function connect() {
  process.env.CDS_CONFIG = JSON.stringify({ requires: { db: { kind: 'postgres', impl: '@cap-js/postgres',
    pool, credentials: { ...connection, database, ssl: false } } } });
  cds = require('@sap/cds');
  assert.equal(cds.env.requires.db.credentials.host, adminUrl.hostname);
  assert.equal(cds.env.requires.db.credentials.database, database);
  privacy = require('../srv/account-privacy');
  decisions = require('../srv/moderation-decisions');
}
const DECISIONS = 'hwb.db.ModerationDecisions';
const config = { apiKey: 'test-key', from: 'Test <test@example.org>' };
const deliver = (send, now) => decisions.processDeliveries({ config, lookup: async () => 'person@example.org', send, now });
const subject = () => `supabase|${randomUUID()}`;
const enqueue = ids => cds.db.run(cds.ql.INSERT.into('hwb.db.AccountDeletions').entries(ids.map(id => ({
  subjectHash: privacy.subjectHash(id), pendingSubject: id, provider: 'supabase', requestedAt: new Date().toISOString() }))));
const queue = async () => (await db.query('SELECT pendingsubject, completedat FROM hwb_db_accountdeletions')).rows;
const decide = async count => cds.db.run(cds.ql.INSERT.into(DECISIONS).entries(Array.from({ length: count }, () => ({
  ID: randomUUID(), targetUser: 'offender', measure: 'account_moderated', affected: 'Profilname', reason: 'Testbegründung',
  decidedAt: new Date().toISOString(), nextAttemptAt: new Date(0).toISOString(), deliveryStatus: 'pending', attempts: 0 }))));
const mails = async () => (await db.query('SELECT deliverystatus, attempts FROM hwb_db_moderationdecisions')).rows;
const closeConnections = async () => {
  await db.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
    WHERE datname = current_database() AND pid <> pg_backend_pid()`);
  await new Promise(resolve => setTimeout(resolve, 100));
};

if (worker && adminUrl) void (async () => {
  // Second instance: reports every provider call and never gets an answer.
  await connect();
  cds.model = cds.linked(await cds.load('*'));
  await cds.connect.to('db');
  const hang = value => { process.stdout.write(`CALL ${value}\n`); return new Promise(() => setInterval(() => {}, 1000)); };
  if (process.env.HWB_TEST_QUEUE === 'mail') await deliver((_config, { key }) => hang(key));
  else await privacy.processAccountDeletions(hang);
})();
else if (adminUrl) {
  before(async () => {
    admin = new Client({ ...connection, database: adminUrl.pathname.slice(1) || 'postgres' });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${database}`);
    db = new Client({ ...connection, database });
    await db.connect();
    await connect();
    await require('../util/deployDatabase').deployDatabase({ runtime: cds, guard: 'off' });
    // As in production, connections exist already at this point.
    require('../srv/db-round-trips').surviveLostConnections(cds.db);
  });
  beforeEach(() => db.query('DELETE FROM hwb_db_accountdeletions; DELETE FROM hwb_db_moderationdecisions'));
  after(async () => {
    await cds.db?.disconnect();
    await db?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin?.end();
  });
}

/** Starts a second instance and kills it during its first provider call. */
async function killedInstance(kind) {
  const child = spawn(process.execPath, [__filename], { cwd: path.resolve(__dirname, '..'), stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, NODE_TEST_CONTEXT: '', HWB_TEST_WORKER: database, HWB_TEST_QUEUE: kind } });
  let output = '';
  for await (const chunk of child.stdout) {
    output += chunk;
    const call = /CALL (.*)\n/.exec(output);
    if (!call) continue;
    const exit = once(child, 'exit');
    child.kill('SIGKILL');
    await exit;
    return call[1];
  }
  assert.fail(`the second instance made no call: ${output}`);
}

if (!worker) {
  test('connections closed while idle neither end the process nor fail the next run', options, async () => {
    const warn = mock.method(console, 'warn', () => {});
    try {
      await enqueue([subject()]);
      await closeConnections();
      const result = await privacy.processAccountDeletions(async () => {});
      assert.deepEqual(result, { processed: 1, failed: 0, remaining: 0 });
      assert.ok(warn.mock.calls.length > 0);
      for (const { arguments: [text] } of warn.mock.calls) assert.match(text, /^\[db\] Connection lost \((57P01|CONNECTION_LOST)\)\.$/);
      // Not handed out again, even before its socket has closed.
      const [{ obj }] = Object.values(cds.db.pools).flatMap(pool => [...pool._all]);
      obj.emit('error', new Error('Connection terminated unexpectedly'));
      assert.equal(obj.open, false);
    } finally { warn.mock.restore(); }
  });

  test('a connection lost right after the provider call loses and repeats nothing', options, async () => {
    const warn = mock.method(console, 'warn', () => {});
    try {
      await enqueue([subject(), subject()]);
      let calls = 0;
      const result = await privacy.processAccountDeletions(async () => { calls += 1; await closeConnections(); });
      assert.deepEqual([calls, result], [2, { processed: 2, failed: 0, remaining: 0 }]);
      await decide(2);
      calls = 0;
      assert.deepEqual(await deliver(async () => { calls += 1; await closeConnections(); return { id: 'x' }; }), { sent: 2, failed: 0 });
      assert.equal(calls, 2);
      assert.deepEqual(await mails(), Array(2).fill({ deliverystatus: 'sent', attempts: 1 }));
    } finally { warn.mock.restore(); }
  });

  test('parallel runs process every entry exactly once', options, async () => {
    const ids = Array.from({ length: 15 }, subject), called = [], sent = [];
    const slow = () => new Promise(resolve => setTimeout(resolve, 5));
    await enqueue(ids);
    await decide(15);
    const deletion = () => privacy.processAccountDeletions(async id => { called.push(id); await slow(); });
    const mail = () => deliver(async (_config, { key }) => { sent.push(key); await slow(); return { id: 'x' }; });
    // The late ones start while the others are waiting for the provider.
    await Promise.all([deletion(), deletion(), mail(), mail(), slow().then(deletion), slow().then(mail)]);
    assert.deepEqual(called.sort(), ids.sort());
    assert.deepEqual([sent.length, new Set(sent).size], [15, 15]);
    assert.ok((await queue()).every(row => row.pendingsubject === null && row.completedat));
    assert.ok((await mails()).every(row => row.deliverystatus === 'sent' && row.attempts === 1));
  });

  test('a deletion interrupted by the end of its instance is repeated after the claim expired', options, async () => {
    const id = subject();
    await enqueue([id]);
    assert.equal(await killedInstance('deletion'), id);
    const called = [];
    const run = clock => privacy.processAccountDeletions(async value => { called.push(value); }, clock);
    assert.deepEqual(await run(), { processed: 0, failed: 0, remaining: 1 });
    assert.deepEqual(await run(() => Date.now() + 121000), { processed: 1, failed: 0, remaining: 0 });
    assert.deepEqual(called, [id]);
  });

  test('a mail interrupted by the end of its instance is repeated with the same idempotency key', options, async () => {
    await decide(1);
    const first = await killedInstance('mail');
    const keys = [];
    const run = now => deliver(async (_config, { key }) => { keys.push(key); return { id: 'x' }; }, now);
    assert.deepEqual(await run(new Date()), { sent: 0, failed: 0 });
    assert.deepEqual(await run(new Date(Date.now() + 61000)), { sent: 1, failed: 0 });
    assert.deepEqual(keys, [first]);
  });

  test('an interrupted last attempt is repeated instead of given up', options, async () => {
    await decide(1);
    await db.query("UPDATE hwb_db_moderationdecisions SET attempts = 4, firstattemptat = now() AT TIME ZONE 'UTC'");
    const first = await killedInstance('mail');
    const keys = [];
    const later = new Date(Date.now() + 361 * 60000);
    assert.deepEqual(await deliver(async (_config, { key }) => { keys.push(key); return { id: 'x' }; }, later), { sent: 1, failed: 0 });
    assert.deepEqual(keys, [first]);
  });

  test('a run paused before sending does not repeat a mail another instance has sent', options, async () => {
    await decide(1);
    const sent = [];
    const send = name => async () => { sent.push(name); return { id: 'x' }; };
    const paused = decisions.processDeliveries({ config, send: send('paused'), lookup: async () => {
      await deliver(send('other'), new Date(Date.now() + 61000));
      return 'person@example.org';
    } });
    assert.deepEqual(await paused, { sent: 0, failed: 0 });
    assert.deepEqual(sent, ['other']);
  });

  test('a lost connection during the last attempt does not give up the mail', options, async () => {
    await decide(1);
    await db.query("UPDATE hwb_db_moderationdecisions SET attempts = 4, firstattemptat = now() AT TIME ZONE 'UTC'");
    const lost = Object.assign(new Error('Connection terminated unexpectedly'), { code: '57P01' });
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const run = assert.rejects(decisions.processDeliveries({ config, lookup: async () => { throw lost; }, send: async () => assert.fail() }), lost);
      const tick = setInterval(() => mock.timers.tick(5000), 10);
      await run.finally(() => clearInterval(tick));
    } finally { mock.timers.reset(); }
    assert.deepEqual(await mails(), [{ deliverystatus: 'pending', attempts: 5 }]);
  });

  test('a long pause before the claim neither gives up a new mail nor repeats an old one', options, async () => {
    await decide(1);
    const realNow = Date.now;
    let sent = 0;
    const pausedAt = async (object, method) => {
      const original = object[method];
      const paused = mock.method(object, method, function (...args) {
        Date.now = () => realNow() + 24 * 3600000;
        return original.apply(this, args);
      });
      try { return await deliver(async () => { sent += 1; return { id: 'x' }; }); }
      finally { paused.mock.restore(); Date.now = realNow; }
    };
    assert.deepEqual([await pausedAt(cds.db, 'run'), sent], [{ sent: 1, failed: 0 }, 1]);
    // An earlier attempt with an unknown outcome: the provider no longer knows its key after the pause.
    await db.query("UPDATE hwb_db_moderationdecisions SET deliverystatus = 'pending', attempts = 1, firstattemptat = now() AT TIME ZONE 'UTC', nextattemptat = 'epoch'");
    assert.deepEqual([await pausedAt(cds.connect, 'to'), sent], [{ sent: 0, failed: 1 }, 1]);
  });

  test('a run paused beyond the idempotency window does not send', options, async () => {
    await decide(1);
    const realNow = Date.now;
    const sent = [];
    try {
      const result = await decisions.processDeliveries({ config, send: async () => { sent.push(1); return { id: 'x' }; },
        lookup: async () => { Date.now = () => realNow() + 24 * 3600000; return 'person@example.org'; } });
      assert.deepEqual([result, sent], [{ sent: 0, failed: 1 }, []]);
    } finally { Date.now = realNow; }
  });
}

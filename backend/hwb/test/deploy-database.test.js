const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { Client } = require('pg');
const { describeError } = require('../util/deployDatabase');

// Needs a disposable PostgreSQL superuser, e.g. postgres://postgres@127.0.0.1:5432/postgres.
const adminUrl = process.env.HWB_TEST_POSTGRES_URL && new URL(process.env.HWB_TEST_POSTGRES_URL);
if (adminUrl && !['127.0.0.1', 'localhost'].includes(adminUrl.hostname)) {
  throw new Error('HWB_TEST_POSTGRES_URL must point to a local disposable database');
}
const options = { skip: !adminUrl && 'HWB_TEST_POSTGRES_URL is not set', timeout: 120_000 };
const sql = fs.readFileSync(path.join(__dirname, '../util/secureCapDataApi.sql'), 'utf8');
const suffix = randomUUID().slice(0, 8);
const runtime = `cap_runtime_${suffix}`;
const databases = [];
const clients = [];
const children = [];
let admin;

const connect = async (database, user = decodeURIComponent(adminUrl.username)) => {
  const client = new Client({
    host: adminUrl.hostname, port: adminUrl.port || 5432, database, user,
    password: user === runtime ? 'local-test' : decodeURIComponent(adminUrl.password),
  });
  client.on('error', () => {}); // after() drops the databases of a failed test
  await client.connect();
  clients.push(client);
  return client;
};

/** Fresh database with Supabase-like roles: the runtime owns public, new tables are open. */
async function createDatabase({ openDefaults = true } = {}) {
  const name = `hwb_guard_${suffix}_${databases.length}`;
  await admin.query(`CREATE DATABASE ${name}`);
  databases.push(name);
  const db = await connect(name);
  await db.query(`GRANT ALL ON SCHEMA public TO ${runtime}; GRANT USAGE ON SCHEMA public TO anon, authenticated;`);
  if (openDefaults) await db.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${runtime} IN SCHEMA public
    GRANT ALL ON TABLES TO anon, authenticated, service_role`);
  return { name, db };
}

async function secure(client) {
  const results = await client.query(sql);
  return JSON.parse(results.at(-1).rows[0].report);
}
const issuesOf = (report, object) => report.issues.filter(i => i.object === object).map(i => i.issue);

/** CAP objects a Data API role has any right on, including PUBLIC, inheritance and columns. */
const openObjects = async db => (await db.query(`SELECT DISTINCT c.relname FROM pg_class c, pg_roles r
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm') AND r.rolname IN ('anon', 'authenticated')
    AND (has_table_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
      OR has_any_column_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE'))`)).rows.map(row => row.relname);

/** Runs a production script against the local database only; never uses .cdsrc.json hosts. */
function run(script, database, env = {}) {
  // Local stand-in for the bearer login, which needs Supabase.
  const auth = { kind: 'basic', impl: require.resolve('@sap/cds/lib/srv/middlewares/auth/basic-auth'),
    users: { alice: { password: 'alice', roles: ['authenticated-user'] } } };
  const config = { requires: { auth, db: { kind: 'postgres', credentials: {
    host: adminUrl.hostname, port: Number(adminUrl.port || 5432), user: runtime, password: 'local-test', database, ssl: false,
  } } } };
  const child = spawn(process.execPath, ['-e', `
    const { host } = require('@sap/cds').env.requires.db.credentials;
    if (host !== ${JSON.stringify(adminUrl.hostname)}) throw new Error('refusing non-local database');
    process.argv[1] = require.resolve('./util/${script}');
    require('node:module').runMain(process.argv[1]);`], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'production', CDS_ENV: 'production', PORT: '0', TOUR_PREVIEW_TILEJSON_URL: 'off',
      CDS_CONFIG: JSON.stringify(config), ...env },
  });
  children.push(child);
  child.output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { child.output += data; });
  child.done = new Promise(resolve => child.on('close', resolve));
  return child;
}
async function finish(script, database, env) {
  const child = run(script, database, env);
  const code = await child.done;
  assert.doesNotMatch(child.output, /local-test/);
  return { code, output: child.output };
}
async function serve(database, env) {
  const child = run('startProduction.js', database, env);
  const port = await new Promise((resolve, reject) => {
    child.stdout.on('data', () => {
      const match = /server listening on[^\n]*?:(\d+)/.exec(child.output);
      if (match) resolve(match[1]);
    });
    child.done.then(() => reject(new Error(child.output)));
  });
  return { child, url: `http://localhost:${port}`, stop: () => { child.kill(); return child.done; } };
}

before(async () => {
  if (!adminUrl) return;
  admin = await connect(adminUrl.pathname.slice(1) || 'postgres');
  for (const role of ['anon', 'authenticated', 'service_role BYPASSRLS']) {
    await admin.query(`CREATE ROLE ${role}`).catch(error => { if (error.code !== '42710') throw error; });
  }
  await admin.query(`CREATE ROLE ${runtime} LOGIN PASSWORD 'local-test'`);
});
after(async () => {
  if (!admin) return;
  for (const child of children) child.kill();
  for (const client of clients) if (client !== admin) await client.end();
  for (const name of databases) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`DROP ROLE IF EXISTS leaky_${suffix}, other_${suffix}, ${runtime}`);
  await admin.end();
});

test('errors are logged without values, users or hosts', () => {
  assert.equal(describeError(Object.assign(new Error('in cds.deploy(): secret row'), { code: '23505', table: 't' })),
    'PostgreSQL error 23505 (t)');
  assert.equal(describeError(Object.assign(new Error('getaddrinfo ENOTFOUND db.internal'), { code: 'ENOTFOUND', syscall: 'getaddrinfo' })),
    'Database or network connection failed (ENOTFOUND)');
  assert.equal(describeError(new Error('Dropping elements is not supported\nmore')), 'Dropping elements is not supported');
});

test('parallel first starts secure the whole schema before it is visible, and the server works', options, async () => {
  const { name, db } = await createDatabase();
  // Any committed state is observable from here: nothing may ever be open.
  let watching = true;
  const seen = new Set();
  const watcher = await connect(name);
  const watch = (async () => { while (watching) for (const object of await openObjects(watcher)) seen.add(object); })();
  const servers = await Promise.all([serve(name), serve(name)]);
  watching = false;
  await watch;
  assert.deepEqual([...seen], []);

  const { rows: [counts] } = await db.query(`SELECT count(*) FILTER (WHERE relkind = 'v')::int AS views,
    count(*) FILTER (WHERE relkind = 'r')::int AS tables, count(*) FILTER (WHERE relkind = 'r' AND relrowsecurity)::int AS rls
    FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v')`);
  assert.ok(counts.views > 20 && counts.tables > 20);
  assert.equal(counts.rls, counts.tables);
  for (const { child } of servers) assert.match(child.output, / 0 publicly accessible/);

  // Table and view access of the runtime role keep working with RLS (no BYPASSRLS here).
  const headers = { authorization: `Basic ${btoa('alice:alice')}`, 'content-type': 'application/json' };
  await db.query(`INSERT INTO hwb_db_externalusers (id, name) VALUES ('alice', 'Alice')`);
  await db.query(`INSERT INTO hwb_db_stampboxes (id, number, name) VALUES ('10000000-0000-4000-8000-000000000001', '1', 'Test')`);
  const created = await fetch(`${servers[0].url}/odata/v4/api/Stampings`, { method: 'POST', headers,
    body: JSON.stringify({ stamp: { ID: '10000000-0000-4000-8000-000000000001' } }) });
  assert.equal(created.status, 201, await created.text());
  const read = await fetch(`${servers[1].url}/odata/v4/api/Stampings`, { headers });
  assert.equal((await read.json()).value.length, 1);
  await Promise.all(servers.map(server => server.stop()));

  // Repeated starts leave the tables alone. CAP recreates a few views each time, which are closed again.
  const tables = `SELECT md5(string_agg(oid || ':' || xmin, ',' ORDER BY oid)) FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`;
  const { rows: [first] } = await db.query(tables);
  const redeployed = await finish('deployProduction.js', name);
  assert.equal(redeployed.code, 0, redeployed.output);
  assert.deepEqual(await openObjects(db), []);
  const again = await serve(name, { DEPLOY_ON_START: 'false' });
  await again.stop();
  assert.match(again.child.output, / 0 changes, 0 publicly accessible/);
  assert.deepEqual((await db.query(tables)).rows[0], first);

  // A schema deployed by other means is secured even without a deployment on start.
  await db.query('GRANT SELECT ON api_users TO anon');
  await (await serve(name, { DEPLOY_ON_START: 'false' })).stop();
  assert.deepEqual(await openObjects(db), []);
});

test('a deployment with the guard off normalizes existing times only once', options, async () => {
  const { name, db } = await createDatabase({ openDefaults: false });
  const deploy = async () => {
    const result = await finish('deployProduction.js', name, { CAP_DATA_API_GUARD: 'off' });
    assert.equal(result.code, 0, result.output);
  };
  await deploy();

  const ids = Array.from({ length: 5 }, () => randomUUID());
  const meters = [5, 75, 163845, 2147483645, 0];
  const tour = randomUUID();
  await db.query(`INSERT INTO hwb_db_traveltimes (id, travelmode, distancemeters, durationseconds)
    SELECT id, 'walk', distance, 10 FROM unnest($1::uuid[], $2::bigint[]) AS input(id, distance)`, [ids, meters]);
  await db.query(`INSERT INTO hwb_db_tours (id, idlisttraveltimes, duration, modifiedat)
    VALUES ($1, $2, 1, '2026-01-01T00:00:00Z')`, [tour, ids.join(';')]);
  await db.query(`INSERT INTO hwb_db_tour2traveltime (tour_id, traveltime_id)
    SELECT $1, id FROM unnest($2::uuid[]) AS id`, [tour, ids]);

  const { rows: [{ modifiedat }] } = await db.query('SELECT modifiedat FROM hwb_db_tours WHERE id = $1', [tour]);
  await deploy();
  const state = async () => ({
    walks: (await db.query('SELECT id, durationseconds, xmin FROM hwb_db_traveltimes WHERE id = ANY($1)', [ids])).rows,
    tour: (await db.query('SELECT duration, modifiedat, xmin FROM hwb_db_tours WHERE id = $1', [tour])).rows[0],
  });
  const first = await state();
  const durations = meters.map(distance => distance > 0 ? Math.max(60, Math.round(distance * 0.9)) : 10);
  assert.deepEqual(ids.map(id => Number(first.walks.find(row => row.id === id).durationseconds)), durations);
  assert.equal(Number(first.tour.duration), durations.reduce((sum, duration) => sum + duration, 0));
  assert.deepEqual(first.tour.modifiedat, modifiedat);

  await deploy();
  assert.deepEqual(await state(), first);
});

test('an open new schema is rolled back; warn starts, and a restart is never blocked', options, async () => {
  const { name, db } = await createDatabase({ openDefaults: false });
  // Inherited rights survive REVOKE ... FROM anon.
  await db.query(`CREATE ROLE leaky_${suffix}; GRANT leaky_${suffix} TO anon;
    ALTER DEFAULT PRIVILEGES FOR ROLE ${runtime} IN SCHEMA public GRANT SELECT ON TABLES TO leaky_${suffix}`);
  try {
    const blocked = await finish('startProduction.js', name);
    assert.equal(blocked.code, 1);
    assert.match(blocked.output, /public_access: .*hwb_db_stampings/);
    assert.match(blocked.output, /Schema deployment rolled back.*hwb_db_stampings/);
    assert.doesNotMatch(blocked.output, /listening/);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace`)).rows[0].n, 0);

    await (await serve(name, { CAP_DATA_API_GUARD: 'warn' })).stop();
    // Twice, because CAP alternately drops and recreates some views.
    for (let i = 0; i < 2; i++) {
      const restart = await serve(name);
      assert.match(restart.child.output, /Continuing although/);
      await restart.stop();
    }
  } finally {
    await db.query(`REVOKE leaky_${suffix} FROM anon`);
  }
});

test('changes only what the connection may change and reports the rest', options, async () => {
  const { name, db } = await createDatabase({ openDefaults: false });
  const cap = await connect(name, runtime);
  await db.query(`CREATE ROLE other_${suffix}`);
  await cap.query(`
    CREATE TABLE hwb_db_plain (id int, note text);
    CREATE TABLE hwb_db_forced (id int); ALTER TABLE hwb_db_forced FORCE ROW LEVEL SECURITY;
    CREATE TABLE hwb_db_policy (id int); ALTER TABLE hwb_db_policy FORCE ROW LEVEL SECURITY;
    CREATE POLICY server ON hwb_db_policy TO ${runtime} USING (true);
    CREATE TABLE hwb_db_shared (id int); GRANT SELECT ON hwb_db_shared TO other_${suffix}, anon;
    CREATE TABLE hwb_db_parted (id int) PARTITION BY LIST (id);
    CREATE TABLE odd_partition PARTITION OF hwb_db_parted DEFAULT;
    CREATE TABLE unrelated (id int); GRANT ALL ON unrelated TO anon;
    CREATE VIEW outside AS SELECT * FROM hwb_db_plain; GRANT SELECT ON outside TO anon;
    GRANT SELECT (note) ON hwb_db_plain TO authenticated;
    GRANT SELECT ON odd_partition TO PUBLIC;
    GRANT SELECT ON hwb_db_policy TO other_${suffix} WITH GRANT OPTION;`);
  await db.query(`
    CREATE TABLE hwb_db_foreign (id int); GRANT ALL ON hwb_db_foreign TO anon, ${runtime};
    INSERT INTO hwb_db_foreign VALUES (1);
    SET ROLE other_${suffix}; GRANT SELECT ON hwb_db_policy TO anon; RESET ROLE;`);

  const report = await secure(cap);
  assert.deepEqual(issuesOf(report, 'hwb_db_plain'), []);
  assert.deepEqual(issuesOf(report, 'odd_partition'), []);
  assert.deepEqual(issuesOf(report, 'hwb_db_forced'), ['rls_would_block_role']);
  assert.deepEqual(issuesOf(report, 'hwb_db_shared'), ['rls_would_block_role']);
  // Granted by another role: REVOKE succeeds without effect.
  assert.deepEqual(issuesOf(report, 'hwb_db_policy'), ['rls_would_block_role', 'public_access']);
  assert.deepEqual(issuesOf(report, 'hwb_db_foreign'), ['not_owner', 'public_access']);
  assert.deepEqual(issuesOf(report, 'outside'), ['other_view_access']);
  assert.deepEqual((await openObjects(db)).sort(), ['hwb_db_foreign', 'hwb_db_policy', 'outside', 'unrelated']);
  assert.equal((await cap.query('SELECT * FROM hwb_db_foreign')).rowCount, 1);

  // With the other role gone, the policy keeps the runtime working and RLS can be enabled.
  await cap.query(`REVOKE ALL ON hwb_db_policy, hwb_db_shared FROM other_${suffix} CASCADE`);
  const second = await secure(cap);
  assert.deepEqual(issuesOf(second, 'hwb_db_policy'), []);
  await cap.query('INSERT INTO hwb_db_policy VALUES (1)');
  assert.equal((await cap.query('SELECT * FROM hwb_db_policy')).rowCount, 1);

  // RLS without a policy for the Data API roles leaves a grant without effect.
  await db.query('ALTER TABLE hwb_db_foreign ENABLE ROW LEVEL SECURITY; REVOKE TRUNCATE ON hwb_db_foreign FROM anon');
  assert.deepEqual(issuesOf(await secure(cap), 'hwb_db_foreign'), ['not_owner', 'grant_without_rows']);

  // A bypassing deployer must not lock out the owner either.
  assert.deepEqual(issuesOf(await secure(db), 'hwb_db_forced'), ['rls_would_block_role']);
  await db.query(`DROP OWNED BY other_${suffix}`);
});

test('a busy table is closed without waiting for its lock', options, async () => {
  const { name, db } = await createDatabase();
  const [cap, reader] = await Promise.all([connect(name, runtime), connect(name)]);
  await cap.query('CREATE TABLE hwb_db_a (id int); CREATE TABLE hwb_db_b (id int)');
  await reader.query('BEGIN; SELECT * FROM hwb_db_a');
  const started = performance.now();
  const report = await secure(cap);
  assert.ok(performance.now() - started < 3000);
  assert.deepEqual(issuesOf(report, 'hwb_db_a'), ['rls_failed']);
  assert.deepEqual(issuesOf(report, 'hwb_db_b'), ['rls_time_limit']);
  assert.deepEqual(await openObjects(db), []);
  await reader.query('COMMIT');
  assert.deepEqual((await secure(cap)).issues, []);
});

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { Client } = require('pg');

// Real server, JWT check and PostgreSQL; only Supabase itself is replaced. Needs a disposable local superuser.
const adminUrl = process.env.HWB_TEST_POSTGRES_URL && new URL(process.env.HWB_TEST_POSTGRES_URL);
if (adminUrl && !['127.0.0.1', 'localhost'].includes(adminUrl.hostname)) {
  throw new Error('HWB_TEST_POSTGRES_URL must point to a local disposable database');
}
const options = { skip: !adminUrl && 'HWB_TEST_POSTGRES_URL is not set', timeout: 120_000 };
const database = `hwb_auth_${randomUUID().slice(0, 8)}`;
const connection = adminUrl && { host: adminUrl.hostname, port: Number(adminUrl.port || 5432),
  user: decodeURIComponent(adminUrl.username), password: decodeURIComponent(adminUrl.password) };
const issuer = 'https://project.supabase.co/auth/v1';
let cds, server, admin, db, sign, statements = [];

// supabase-js and jose use the global fetch.
const realFetch = globalThis.fetch;
let jwks;
globalThis.fetch = async (input, init) => {
  const url = String(input.url || input);
  if (!url.startsWith(issuer)) return realFetch(input, init);
  if (url.endsWith('jwks.json')) return Response.json(jwks);
  const token = new Headers(init.headers).get('authorization').split('.')[1];
  const { sub } = JSON.parse(Buffer.from(token, 'base64url'));
  return Response.json({ id: sub, email: `${sub}@example.test`, app_metadata: {}, user_metadata: {} });
};

if (adminUrl) {
  process.env.SUPABASE_URL = new URL(issuer).origin;
  process.env.SUPABASE_SECRET_KEY = 'test-only-not-a-real-key';
  process.env.CDS_CONFIG = JSON.stringify({ requires: { db: { kind: 'postgres', impl: '@cap-js/postgres',
    pool: { acquireTimeoutMillis: 5000, max: 10 }, credentials: { ...connection, database, ssl: false } } } });
  cds = require('@sap/cds');
  assert.equal(cds.env.requires.db.credentials.host, adminUrl.hostname);
  assert.equal(cds.env.requires.db.credentials.database, database);

  before(async () => {
    admin = new Client({ ...connection, database: adminUrl.pathname.slice(1) || 'postgres' });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${database}`);
    db = new Client({ ...connection, database });
    await db.connect();
    for (const role of ['anon', 'authenticated']) {
      await db.query(`CREATE ROLE ${role}`).catch(error => { if (error.code !== '42710') throw error; });
    }
    await db.query('CREATE SCHEMA auth; CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid, not_after timestamptz)');
    const install = fs.readFileSync(path.join(__dirname, '../util/installSupabaseSessionCheck.sql'), 'utf8');
    await db.query(install.replace(/^\\.*$/gm, '').replaceAll(':"cap_role"', `"${connection.user}"`));

    const { generateKeyPair, SignJWT, exportJWK } = await import('jose');
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    jwks = { keys: [{ ...await exportJWK(publicKey), kid: 'test', alg: 'ES256' }] };
    sign = (sub, session_id) => new SignJWT({ sub, session_id, role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test' }).setIssuer(issuer).setAudience('authenticated')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);

    // As in production, the database is connected before the server files are loaded.
    await require('../util/deployDatabase').deployDatabase({ runtime: cds, guard: 'off' });
    const query = Client.prototype.query;
    Client.prototype.query = function (config, ...rest) {
      if (this !== db && this !== admin) statements.push(config.text || config);
      return query.call(this, config, ...rest);
    };
  });
  server = cds.test('serve', 'all').in(path.resolve(__dirname, '..'));
  after(async () => {
    await cds.db?.disconnect();
    await db?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin?.end();
  });
}

async function login({ notAfter = null } = {}) {
  const sub = randomUUID(), session = randomUUID();
  await db.query('INSERT INTO auth.sessions VALUES ($1, $2, $3)', [session, sub, notAfter]);
  return { sub, session, token: await sign(sub, session) };
}
const get = (token, resource = 'api/getCurrentUser()') => realFetch(`${server.url}/odata/v4/${resource}`,
  { headers: token ? { authorization: `Bearer ${token}` } : {} });
const status = async token => { const response = await get(token); await response.text(); return response.status; };
async function userId(token) {
  const response = await get(token);
  assert.equal(response.status, 200);
  return (await response.json()).ID;
}
const reason = token => require('../srv/supabase-auth').authenticate(token).then(claims => claims.sub, error => error.message);
const link = (sub, internalId, revokedAt = null) => db.query(`INSERT INTO hwb_db_authidentities
  (subject, internalid, proofreference, revokedat) VALUES ($1, $2, 'test', $3)`, [sub, internalId, revokedAt]);
const markDeleted = id => db.query('INSERT INTO hwb_db_accountdeletions (subjecthash) VALUES ($1)',
  [require('../srv/account-privacy').subjectHash(id)]);

test('one statement checks every request, and the collation lookup does not come back', options, async () => {
  const { sub, token } = await login();
  assert.equal(await userId(token), `supabase|${sub}`); // also creates the profile
  for (let i = 0; i < 2; i++) {
    statements = [];
    const response = await get(token, 'api/Stampboxes?$select=ID,name&$orderby=name');
    assert.equal(response.status, 200, await response.text());
    // No session variables, BEGIN or COMMIT around the check. If this fails after an update of
    // @cap-js/postgres or @cap-js/db-service, review srv/db-round-trips.js.
    assert.match(statements[0], /has_supabase_session.*AuthIdentities/s);
    assert.match(statements[1], /set_config/);
    assert.equal(statements[2], 'BEGIN');
    assert.equal(statements.at(-1), 'COMMIT');
    assert.deepEqual(statements.filter(sql => /pg_collation/.test(sql)), []);
    assert.equal(statements.length, 6, statements.join('\n---\n'));
    const { prototype } = cds.db.class.CQN2SQL;
    assert.equal(prototype.orderBy, prototype.orderByICU, 'the result of the lookup stays in use');
  }
});

test('revoked, expired, unknown and foreign sessions are rejected from the next request on', options, async () => {
  const user = await login();
  const other = await login();
  assert.equal(await status(user.token), 200);
  assert.equal(await status(await sign(user.sub, other.session)), 401);
  assert.equal(await status(await sign(user.sub, randomUUID())), 401);
  await db.query(`UPDATE auth.sessions SET not_after = now() - interval '1 second' WHERE id = $1`, [user.session]);
  assert.equal(await status(user.token), 401);
  await db.query(`UPDATE auth.sessions SET not_after = now() + interval '1 hour' WHERE id = $1`, [user.session]);
  assert.equal(await status(user.token), 200);
  await db.query('DELETE FROM auth.sessions WHERE id = $1', [user.session]);
  assert.equal(await status(user.token), 401);
  assert.equal(await reason(user.token), 'Revoked session');
  assert.equal(await status(other.token), 200);
});

test('account mapping and deletion marker apply immediately and in the established order', options, async () => {
  const user = await login();
  assert.equal(await reason(user.token), `supabase|${user.sub}`); // no mapping
  // The hash in SQL must match the one in JavaScript, also beyond ASCII.
  const legacy = `auth0|Jörg-${user.sub}-🥾`;
  await link(user.sub, legacy);
  assert.equal(await reason(user.token), legacy);
  // Only the mapped account counts.
  await markDeleted(`supabase|${user.sub}`);
  assert.equal(await reason(user.token), legacy);
  await markDeleted(legacy);
  assert.equal(await reason(user.token), 'Deleted account');
  assert.equal(await status(user.token), 401);
  await db.query('UPDATE hwb_db_authidentities SET revokedat = now() WHERE subject = $1', [user.sub]);
  assert.equal(await reason(user.token), 'Revoked account');
  await db.query('DELETE FROM auth.sessions WHERE id = $1', [user.session]);
  assert.equal(await reason(user.token), 'Revoked session');

  const unmapped = await login();
  assert.equal(await status(unmapped.token), 200);
  await markDeleted(`supabase|${unmapped.sub}`);
  assert.equal(await status(unmapped.token), 401);
  assert.equal(await reason(unmapped.token), 'Deleted account');
});

test('database errors answer 503, not 401, and leave the connection pool usable', options, async () => {
  const { sub, token } = await login();
  assert.equal(await status(token), 200);
  for (const [break_, repair] of [
    ['ALTER FUNCTION hwb_private.has_supabase_session RENAME TO gone', 'ALTER FUNCTION hwb_private.gone RENAME TO has_supabase_session'],
    ['ALTER TABLE hwb_db_accountdeletions RENAME TO gone', 'ALTER TABLE gone RENAME TO hwb_db_accountdeletions'],
  ]) {
    await db.query(break_);
    try {
      assert.deepEqual([...new Set(await Promise.all(Array.from({ length: 30 }, () => status(token))))], [503]);
    } finally { await db.query(repair); }
    assert.deepEqual(new Set(await Promise.all(Array.from({ length: 30 }, () => userId(token)))), new Set([`supabase|${sub}`]));
  }
  const { rows } = await db.query(`SELECT count(*)::int AS open FROM pg_stat_activity
    WHERE datname = current_database() AND state LIKE 'idle in transaction%'`);
  assert.equal(rows[0].open, 0);
});

test('parallel requests of different users never mix, and guests stay guests', options, async () => {
  const users = await Promise.all(Array.from({ length: 20 }, () => login()));
  await Promise.all(users.slice(0, 5).map(user => link(user.sub, `auth0|${user.sub}`)));
  for (const user of users.slice(15)) await db.query('DELETE FROM auth.sessions WHERE id = $1', [user.session]);
  const requests = Array.from({ length: 10 }, () => users).flat().map(async (user, i) => {
    if (i % 4 === 0) assert.equal(await status(), 401);
    if (i % 20 >= 15) return assert.equal(await status(user.token), 401);
    assert.equal(await userId(user.token), `${i % 20 < 5 ? 'auth0' : 'supabase'}|${user.sub}`);
  });
  await Promise.all(requests);

  statements = [];
  const guest = await get(null, 'public/Stampboxes?$top=1');
  assert.equal(guest.status, 200, await guest.text());
  assert.ok(!statements.some(sql => /has_supabase_session/.test(sql)));
});

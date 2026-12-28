const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verifyAccessToken, authenticate } = require('../srv/supabase-auth');
const { getRolesFromClaims } = require('../srv/auth-utils');
process.env.SUPABASE_URL = 'https://project.supabase.co';
const sub = 'b0eef491-e107-43c8-91a4-0ee12ee28ca5';
const session_id = 'daf20f93-d8e2-47a8-b548-9d22241a2c61';
test('JWT verifier rejects expiration, foreign issuer/audience, invalid signature, algorithm and anonymous identities', async () => {
  const { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } = await import('jose');
  const pair = await generateKeyPair('ES256');
  const other = await generateKeyPair('ES256');
  const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'test', alg: 'ES256' }] });
  const claims = { sub, session_id, role: 'authenticated', iss: 'https://project.supabase.co/auth/v1', aud: 'authenticated' };
  const sign = (overrides = {}, privateKey = pair.privateKey) => new SignJWT({ ...claims, ...overrides })
    .setProtectedHeader({ alg: 'ES256', kid: 'test' }).setIssuedAt().setExpirationTime('5m').sign(privateKey);
  assert.equal((await verifyAccessToken(await sign(), keys)).sub, sub);
  for (const override of [{ iss: 'https://foreign.supabase.co/auth/v1' }, { aud: 'auth0-audience' }, { sub: 'auth0|x' },
    { session_id: undefined }, { role: 'service_role' }, { is_anonymous: true }]) {
    await assert.rejects(verifyAccessToken(await sign(override), keys));
  }
  await assert.rejects(verifyAccessToken(await sign({}, other.privateKey), keys));
  const expired = await new SignJWT(claims).setProtectedHeader({ alg: 'ES256', kid: 'test' }).setIssuedAt(1).setExpirationTime(2).sign(pair.privateKey);
  await assert.rejects(verifyAccessToken(expired, keys));
  const hs = await new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('5m').sign(new Uint8Array(32));
  await assert.rejects(verifyAccessToken(hs, keys));
});
test('roles only use current server-owned app metadata', () => {
  assert.deepEqual(getRolesFromClaims({ roles: ['admin'], user_metadata: { roles: ['admin'] } }), []);
  assert.deepEqual(getRolesFromClaims({ app_metadata: { roles: ['admin', 'service_role', 'moderator'] } }), ['admin', 'moderator']);
});
test('session revocation, deletion and role removal take effect even with a valid old JWT', async () => {
  const valid = { active: true, revoked: false, id: 'auth0|legacy', deleted: false };
  let result = () => [valid], released = 0;
  const deps = { verify: async () => ({ sub, session_id, app_metadata: { roles: ['admin'] } }),
    client: { auth: { getUser: async () => ({ data: { user: { id: sub, user_metadata: { roles: ['admin'] }, app_metadata: { roles: [] } } } }) } },
    db: { tx: () => ({ begin: async () => {}, release: async () => { released++; }, prepare: query => ({ all: async values => {
      assert.match(query, /hwb_private\.has_supabase_session/);
      assert.deepEqual(values, [session_id, sub, sub, `supabase|${sub}`]);
      return result();
    } }) }) } };
  const principal = await authenticate('opaque', deps);
  assert.equal(principal.sub, 'auth0|legacy');
  assert.deepEqual(getRolesFromClaims(principal), []);
  // Only the expected values pass, in the established order.
  for (const [rows, reason] of [
    [[{ ...valid, active: false, revoked: true, deleted: true }], /Revoked session/],
    [[{ ...valid, active: null }], /Revoked session/],
    [[], /Revoked session/],
    [[{ ...valid, revoked: true, deleted: true }], /Revoked account/],
    [[{ ...valid, deleted: true }], /Deleted account/],
    [[{ ...valid, deleted: null }], /Deleted account/],
    [[{ ...valid, id: null }], /Unknown account/],
  ]) {
    result = () => rows;
    await assert.rejects(authenticate('opaque', deps), reason);
  }
  result = () => { throw new Error('Database down'); };
  await assert.rejects(authenticate('opaque', deps), /Database down/);
  assert.equal(released, 9);
});
test('only an invalid login answers 401; outages and wrong configuration answer 503', async t => {
  const supabase = require('../srv/supabase-auth');
  const cds = require('@sap/cds');
  const log = t.mock.method(console, 'error', () => {});
  const { generateKeyPair, SignJWT, exportJWK } = await import('jose');
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwks = { keys: [{ ...await exportJWK(publicKey), kid: 'test', alg: 'ES256' }] };
  const sign = kid => new SignJWT({ sub, session_id, role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid })
    .setIssuer('https://project.supabase.co/auth/v1').setAudience('authenticated').setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const token = await sign('test');
  process.env.SUPABASE_SECRET_KEY = 'test-only-not-a-real-key';
  t.after(() => { delete process.env.SUPABASE_SECRET_KEY; });
  let keyServer = () => new Response('down', { status: 500 }), authServer;
  t.mock.method(globalThis, 'fetch', async input => String(input.url || input).endsWith('jwks.json') ? keyServer() : authServer());
  let row = { active: true, revoked: false, id: 'x', deleted: false };
  t.mock.method(cds.connect, 'to', async () => ({ tx: () => ({ begin: async () => {}, release: async () => {},
    prepare: () => ({ all: async () => { if (!row) throw new TypeError('https://user:secret@db/?q=1'); return [row]; } }) }) }));
  const status = async bearer => {
    let code;
    await supabase.bearerAuth({ headers: { authorization: `Bearer ${bearer}` } },
      { status: value => { code = value; return { json: () => {} }; } }, () => { code = 200; });
    return code;
  };
  assert.equal(await status(token), 503, 'key server down');
  assert.equal(await status('garbage'), 401);
  keyServer = () => Response.json(jwks);
  const answer = (code, body) => () => Response.json(body, { status: code });
  for (const [name, respond, expected] of [
    ['session gone', answer(403, { error_code: 'session_not_found' }), 401],
    ['user gone', answer(403, { error_code: 'user_not_found' }), 401],
    ['unknown reason', answer(403, { error_code: 'unexpected_failure' }), 503],
    ['unusable answer', answer(200, {}), 503],
    ['wrong API key', answer(401, { message: 'Invalid API key' }), 503],
    ['rate limit', answer(429, { error_code: 'over_request_rate_limit' }), 503],
    ['outage', answer(500, {}), 503],
    ['network', () => { throw new TypeError('fetch failed'); }, 503],
  ]) {
    authServer = respond;
    assert.equal(await status(token), expected, name);
  }
  authServer = answer(200, { id: sub });
  assert.equal(await status(await sign('not-published')), 503, 'key missing');
  row = { ...row, active: false };
  assert.equal(await status(token), 401);
  row = null;
  const before = log.mock.callCount();
  assert.equal(await status(token), 503);
  const line = log.mock.calls[before].arguments.join(' ');
  assert.match(line, /TypeError at supabase-auth\.test\.js:\d+/);
  assert.doesNotMatch(line, /secret/);
});
test('Supabase Admin deletion preserves provider errors and never routes a legacy job to Supabase', async () => {
  const supabase = require('../srv/supabase-auth');
  const privacy = require('../srv/account-privacy');
  const previous = supabase.adminClient;
  process.env.SUPABASE_ACCOUNT_DELETION_MODE = 'dedicated-project';
  process.env.SUPABASE_SECRET_KEY = 'test-only-not-a-real-key';
  let calls = 0;
  let error = { status: 503 };
  supabase.adminClient = () => ({ auth: { admin: { deleteUser: async (id, soft) => {
    calls++; assert.equal(id, sub); assert.equal(soft, false); return { error };
  } } } });
  try {
    await assert.rejects(privacy.deleteSupabaseIdentity(sub), /pending/);
    error = { status: 404 }; await privacy.deleteSupabaseIdentity(sub);
    error = null; await privacy.deleteSupabaseIdentity(sub);
    assert.equal(calls, 3);
    await assert.rejects(privacy.deleteProviderIdentity('auth0|old', null), /Auth0/);
    await assert.rejects(privacy.deleteProviderIdentity(sub, 'unknown'), /Unknown/);
    assert.equal(calls, 3);
  } finally { supabase.adminClient = previous; delete process.env.SUPABASE_SECRET_KEY; delete process.env.SUPABASE_ACCOUNT_DELETION_MODE; }
});

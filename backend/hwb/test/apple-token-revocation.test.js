const assert = require('node:assert/strict');
const { test } = require('node:test');
const { generateKeyPairSync } = require('node:crypto');
const { appleRevocationConfig, findAppleSubject, revokeAppleAuthorizationCode, revokeAppleBeforeDeletion,
  MANUAL_REVOCATION_HINT } = require('../srv/apple-token-revocation');

const privateKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
  .export({ type: 'pkcs8', format: 'pem' });
const config = { teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey, clientId: 'de.nordpfadsolutions.harzerwanderbuddy' };
// Simuliert Apples Signaturschlüssel für das ID-Token aus dem Code-Austausch.
const appleSigning = generateKeyPairSync('rsa', { modulusLength: 2048 });

async function appleIdToken(sub, { audience = config.clientId, issuer = 'https://appleid.apple.com' } = {}) {
  const { SignJWT } = await import('jose');
  return new SignJWT({}).setProtectedHeader({ alg: 'RS256' }).setIssuer(issuer).setAudience(audience)
    .setSubject(sub).setIssuedAt().setExpirationTime('5m').sign(appleSigning.privateKey);
}

function fakeFetch(responses) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, params: Object.fromEntries(new URLSearchParams(options.body)) });
    const { status = 200, body = {} } = responses.shift();
    return { ok: status < 400, status, json: async () => body };
  };
  return { calls, impl };
}

const keySet = appleSigning.publicKey;

test('reads the Apple revocation config only when team, key and private key are set', () => {
  assert.equal(appleRevocationConfig({}), null);
  const parsed = appleRevocationConfig({ APPLE_SIGN_IN_TEAM_ID: 'T', APPLE_SIGN_IN_KEY_ID: 'K', APPLE_SIGN_IN_PRIVATE_KEY: 'a\\nb' });
  assert.deepEqual(parsed, { teamId: 'T', keyId: 'K', privateKey: 'a\nb', clientId: 'de.nordpfadsolutions.harzerwanderbuddy' });
});

test('verifies the Apple ID token of the code and revokes the refresh token with a signed client secret', async () => {
  const { calls, impl } = fakeFetch([{ body: { refresh_token: 'refresh', id_token: await appleIdToken('apple-sub') } }, { body: {} }]);
  await revokeAppleAuthorizationCode('code', { expectedSubject: 'apple-sub', config, fetchImpl: impl, keySet });
  assert.equal(calls[0].url, 'https://appleid.apple.com/auth/token');
  assert.deepEqual([calls[0].params.code, calls[0].params.grant_type], ['code', 'authorization_code']);
  assert.equal(calls[1].url, 'https://appleid.apple.com/auth/revoke');
  assert.deepEqual([calls[1].params.token, calls[1].params.token_type_hint], ['refresh', 'refresh_token']);
  const { decodeJwt, decodeProtectedHeader } = await import('jose');
  const secret = calls[1].params.client_secret;
  assert.deepEqual(decodeProtectedHeader(secret), { alg: 'ES256', kid: 'KEY1234567' });
  const claims = decodeJwt(secret);
  assert.deepEqual([claims.iss, claims.sub, claims.aud], ['TEAM123456', 'de.nordpfadsolutions.harzerwanderbuddy', 'https://appleid.apple.com']);
  assert.ok(claims.exp - claims.iat <= 300);
});

test('a code of a different Apple ID is rejected before any revocation', async () => {
  const { calls, impl } = fakeFetch([{ body: { refresh_token: 'refresh', id_token: await appleIdToken('other-apple-sub') } }]);
  await assert.rejects(revokeAppleAuthorizationCode('code', { expectedSubject: 'apple-sub', config, fetchImpl: impl, keySet }),
    error => error.status === 403);
  assert.equal(calls.length, 1);
});

test('ID tokens with a wrong audience, issuer or signature are rejected before any revocation', async () => {
  for (const idToken of [await appleIdToken('apple-sub', { audience: 'other.app' }),
    await appleIdToken('apple-sub', { issuer: 'https://evil.example' })]) {
    const { calls, impl } = fakeFetch([{ body: { refresh_token: 'r', id_token: idToken } }]);
    await assert.rejects(revokeAppleAuthorizationCode('code', { expectedSubject: 'apple-sub', config, fetchImpl: impl, keySet }));
    assert.equal(calls.length, 1);
  }
  const foreign = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey;
  const { calls, impl } = fakeFetch([{ body: { refresh_token: 'r', id_token: await appleIdToken('apple-sub') } }]);
  await assert.rejects(revokeAppleAuthorizationCode('code', { expectedSubject: 'apple-sub', config, fetchImpl: impl, keySet: foreign }));
  assert.equal(calls.length, 1);
});

test('determines the Apple identity from the current Supabase identities', async () => {
  const client = identities => ({ auth: { admin: { getUserById: async () => ({ data: { user: { identities } }, error: null }) } } });
  assert.equal(await findAppleSubject('u', client([{ provider: 'google', id: 'g' }])), null);
  assert.equal(await findAppleSubject('u', client([{ provider: 'apple', id: 'x', identity_data: { sub: 'apple-sub' } }])), 'apple-sub');
  await assert.rejects(findAppleSubject('u', { auth: { admin: { getUserById: async () => ({ data: null, error: new Error('x') }) } } }));
});

test('deletion decision: no Apple account, missing code, missing config and Apple errors', async () => {
  const apple = { findAppleSubject: async () => 'apple-sub', config };
  assert.deepEqual(await revokeAppleBeforeDeletion({ supabaseUserId: null, code: 'c' }), { status: 'none' });
  assert.deepEqual(await revokeAppleBeforeDeletion({ supabaseUserId: 'u', code: 'c' },
    { findAppleSubject: async () => null, revoke: () => assert.fail('no revocation') }), { status: 'none' });
  // Android/Web: Löschung erlaubt, Nutzer muss manuell widerrufen.
  assert.deepEqual(await revokeAppleBeforeDeletion({ supabaseUserId: 'u' }, { ...apple, revoke: () => assert.fail('no code') }),
    { status: 'manual' });
  assert.match(MANUAL_REVOCATION_HINT, /account\.apple\.com/);
  // Fehlende Backend-Konfiguration ist ein Betreiberfehler und blockiert.
  await assert.rejects(revokeAppleBeforeDeletion({ supabaseUserId: 'u', code: 'c' }, { ...apple, config: null }),
    error => error.status === 503);
  await assert.rejects(revokeAppleBeforeDeletion({ supabaseUserId: 'u' }, { ...apple, config: null }),
    error => error.status === 503);
  // Supabase nicht erreichbar.
  await assert.rejects(revokeAppleBeforeDeletion({ supabaseUserId: 'u', code: 'c' },
    { findAppleSubject: async () => { throw new Error('down'); } }), error => error.status === 503);
  // Apple lehnt ab.
  await assert.rejects(revokeAppleBeforeDeletion({ supabaseUserId: 'u', code: 'c' },
    { ...apple, fetchImpl: fakeFetch([{ status: 400 }]).impl, keySet }), error => error.status === 502);
  // Abweichende Identität.
  await assert.rejects(revokeAppleBeforeDeletion({ supabaseUserId: 'u', code: 'c' },
    { ...apple, fetchImpl: fakeFetch([{ body: { refresh_token: 'r', id_token: await appleIdToken('other') } }]).impl, keySet }),
    error => error.status === 403);
  let expected;
  assert.deepEqual(await revokeAppleBeforeDeletion({ supabaseUserId: 'u', code: 'c' },
    { ...apple, revoke: async (_code, options) => { expected = options.expectedSubject; } }), { status: 'revoked' });
  assert.equal(expected, 'apple-sub');
});

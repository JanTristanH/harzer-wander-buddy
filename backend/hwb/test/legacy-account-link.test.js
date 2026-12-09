const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { assertLoginOnly, begin, proveLegacyLogin } = require('../srv/legacy-account-link');

const settings = {
  issuer: new URL('https://legacy.example/'),
  clientId: 'legacy-migration',
  secret: 'test-secret',
  connection: 'former-hikers',
  webCallback: 'https://app.example/app/rnweb/auth/legacy-callback',
  stateKey: Buffer.alloc(32, 1),
  managementId: 'read-only',
  managementSecret: 'test-management-secret',
};
const claims = { providerSubject: 'b0eef491-e107-43c8-91a4-0ee12ee28ca5', session_id: 'test-session' };

test('requires a single standard Auth0 database connection with registrations disabled', async () => {
  const valid = { name: settings.connection, strategy: 'auth0', options: { disable_signup: true } };
  const provider = (connections, next) => async (url, options) => {
    if (url.pathname === '/oauth/token') {
      assert.equal(options.body.get('grant_type'), 'client_credentials');
      return Response.json({ access_token: 'read-only-test-token' });
    }
    assert.equal(url.pathname, '/api/v2/clients/legacy-migration/connections');
    return Response.json({ connections, next });
  };
  await assertLoginOnly(settings, provider([valid]));
  for (const [connections, next] of [
    [[valid, { strategy: 'google-oauth2' }]],
    [[valid], 'another-page'],
    [[{ ...valid, options: { disable_signup: false } }]],
    [[{ ...valid, options: { disable_signup: true, import_mode: true } }]],
    [[{ ...valid, options: undefined }]],
  ]) await assert.rejects(assertLoginOnly(settings, provider(connections, next)), /login-only/);
});

test('Auth0 verification binds the proof to the Supabase session, callback, PKCE and a fresh legacy login', async () => {
  const { generateKeyPair, SignJWT } = await import('jose');
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const attempt = await begin(settings, claims, 'native');
  const authorize = new URL(attempt.url);
  const nonce = authorize.searchParams.get('nonce');
  assert.equal(authorize.pathname, '/authorize');
  assert.equal(authorize.searchParams.get('prompt'), 'login');
  assert.equal(authorize.searchParams.get('connection'), settings.connection);
  assert.equal(authorize.searchParams.get('code_challenge'), createHash('sha256').update(attempt.verifier).digest('base64url'));
  assert.equal(authorize.searchParams.get('redirect_uri'), 'harzerwanderbuddyapp://auth/legacy-callback');
  const body = { state: attempt.state, verifier: attempt.verifier, code: 'test-code' };
  const token = (overrides = {}) => new SignJWT({
    sub: 'auth0|existing-hiker', iss: settings.issuer.href, aud: settings.clientId, nonce,
    auth_time: Math.floor(Date.now() / 1000), ...overrides,
  }).setProtectedHeader({ alg: 'RS256' }).setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const exchange = (overrides) => async (url, options) => {
    assert.equal(url.pathname, '/oauth/token');
    assert.equal(options.body.get('code_verifier'), attempt.verifier);
    assert.equal(options.body.get('redirect_uri'), attempt.redirectUri);
    return Response.json({ id_token: await token(overrides) });
  };
  const proof = await proveLegacyLogin(settings, claims, body, exchange(), publicKey);
  assert.equal(proof.internalId, 'auth0|existing-hiker');
  assert.match(proof.proofReference, /^auth0-login:[0-9a-f]{64}$/);
  for (const override of [{ nonce: 'wrong' }, { auth_time: 1 }, { aud: 'other' }, { sub: 'google-oauth2|foreign' }]) {
    await assert.rejects(proveLegacyLogin(settings, claims, body, exchange(override), publicKey));
  }
  const noExchange = () => assert.fail('A different session or verifier must not consume the code');
  await assert.rejects(proveLegacyLogin(settings, { ...claims, session_id: 'other' }, body, noExchange, publicKey), /unexpected "sub"/);
  await assert.rejects(proveLegacyLogin(settings, claims, { ...body, verifier: 'z'.repeat(43) }, noExchange, publicKey), /Invalid callback/);
});

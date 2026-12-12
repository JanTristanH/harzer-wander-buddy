const cds = require('@sap/cds');
const express = require('express');
const { createHash, createHmac, randomBytes } = require('node:crypto');
const { authenticate } = require('./supabase-auth');
const { linkIdentities } = require('../util/linkSupabaseIdentities');

const NATIVE_CALLBACK = 'harzerwanderbuddyapp://auth/legacy-callback';
const STATE_AUDIENCE = 'hwb:legacy-auth0-link';
const PKCE = /^[A-Za-z0-9._~-]{43,128}$/;
const MAX_AGE = 600;

function config() {
  const { AUTH0_MIGRATION_ISSUER: domain, AUTH0_MIGRATION_CLIENT_ID: clientId,
    AUTH0_MIGRATION_CLIENT_SECRET: secret, AUTH0_MIGRATION_CONNECTION: connection,
    AUTH0_MIGRATION_MANAGEMENT_CLIENT_ID: managementId,
    AUTH0_MIGRATION_MANAGEMENT_CLIENT_SECRET: managementSecret,
    AUTH0_MIGRATION_WEB_CALLBACK_URL: webCallback } = process.env;
  if (process.env.AUTH0_MIGRATION_SIGNUPS_DISABLED !== 'true' || !domain || !clientId || !secret ||
      !connection || !managementId || !managementSecret) return null;
  const issuer = new URL(domain);
  if (issuer.protocol !== 'https:' || issuer.href !== issuer.origin + '/') return null;
  if (webCallback) {
    const url = new URL(webCallback);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || !['https:', 'http:'].includes(url.protocol) ||
        url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/auth/legacy-callback')) return null;
  }
  const stateKey = createHash('sha256').update('HWB Auth0 migration state\0').update(secret).digest();
  return { issuer, clientId, secret, connection, managementId, managementSecret, webCallback, stateKey };
}

function callbackFor(settings, platform) {
  if (platform === 'native') return NATIVE_CALLBACK;
  if (platform === 'web' && settings.webCallback) return settings.webCallback;
  throw new Error('Unsupported callback');
}

function codeChallenge(verifier) {
  return createHash('sha256').update(verifier).digest('base64url');
}

function bindSession(settings, claims) {
  return createHmac('sha256', settings.stateKey)
    .update(claims.providerSubject).update('\0').update(claims.session_id).digest('base64url');
}

async function assertLoginOnly(settings, request = fetch) {
  const audience = new URL('/api/v2/', settings.issuer).href;
  const token = await request(new URL('/oauth/token', settings.issuer), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials', client_id: settings.managementId,
      client_secret: settings.managementSecret, audience,
      scope: 'read:connections read:connections_options read:client_summary',
    }),
  });
  if (!token.ok) throw new Error('Cannot verify Auth0 connection configuration');
  const { access_token: accessToken } = await token.json();
  if (!accessToken) throw new Error('Cannot verify Auth0 connection configuration');
  const endpoint = new URL(`clients/${encodeURIComponent(settings.clientId)}/connections`, audience);
  endpoint.search = new URLSearchParams({ take: '2', fields: 'name,strategy,options', include_fields: 'true' });
  const response = await request(endpoint, {
    redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('Cannot verify Auth0 connection configuration');
  const { connections, next } = await response.json();
  const connection = connections?.[0];
  if (next || connections?.length !== 1 || connection?.name !== settings.connection ||
      connection.strategy !== 'auth0' || connection.options?.disable_signup !== true ||
      connection.options.enabledDatabaseCustomization || connection.options.import_mode) {
    throw new Error('Auth0 migration client must use exactly one login-only database connection');
  }
}

async function begin(settings, claims, platform) {
  const { SignJWT } = await import('jose');
  const redirectUri = callbackFor(settings, platform);
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = codeChallenge(verifier);
  const state = await new SignJWT({ platform, nonce, challenge })
    .setProtectedHeader({ alg: 'HS256' }).setAudience(STATE_AUDIENCE)
    .setSubject(bindSession(settings, claims)).setIssuedAt().setExpirationTime(`${MAX_AGE}s`)
    .sign(settings.stateKey);
  const url = new URL('/authorize', settings.issuer);
  url.search = new URLSearchParams({
    client_id: settings.clientId, response_type: 'code', scope: 'openid',
    redirect_uri: redirectUri, connection: settings.connection, prompt: 'login', max_age: '0',
    nonce, state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return { url: url.href, state, verifier, redirectUri };
}

const jwksByIssuer = new Map();
async function proveLegacyLogin(settings, claims, body, request = fetch, keySet) {
  const { jwtVerify, createRemoteJWKSet } = await import('jose');
  if (typeof body.code !== 'string' || !body.code.length || body.code.length > 1024 ||
      typeof body.state !== 'string' || body.state.length > 2048 ||
      typeof body.verifier !== 'string' || !PKCE.test(body.verifier)) throw new Error('Invalid callback');
  const { payload: state } = await jwtVerify(body.state, settings.stateKey, {
    algorithms: ['HS256'], audience: STATE_AUDIENCE, subject: bindSession(settings, claims),
    maxTokenAge: MAX_AGE, requiredClaims: ['iat', 'exp'],
  });
  if (state.challenge !== codeChallenge(body.verifier)) throw new Error('Invalid callback');
  const response = await request(new URL('/oauth/token', settings.issuer), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: settings.clientId, client_secret: settings.secret,
      code: body.code, code_verifier: body.verifier, redirect_uri: callbackFor(settings, state.platform),
    }),
  });
  if (!response.ok) throw new Error('Auth0 verification failed');
  const { id_token: idToken } = await response.json();
  const issuer = settings.issuer.href;
  if (!keySet) {
    if (!jwksByIssuer.has(issuer)) {
      jwksByIssuer.set(issuer, createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer)));
    }
    keySet = jwksByIssuer.get(issuer);
  }
  const { payload: old } = await jwtVerify(idToken, keySet, {
    issuer, audience: settings.clientId, algorithms: ['RS256'], maxTokenAge: MAX_AGE,
    requiredClaims: ['sub', 'iat', 'exp', 'nonce', 'auth_time'],
  });
  if (old.nonce !== state.nonce || typeof old.auth_time !== 'number' ||
      old.auth_time < state.iat - 30 || old.auth_time > Math.floor(Date.now() / 1000) + 30 ||
      (old.azp != null && old.azp !== settings.clientId) ||
      (Array.isArray(old.aud) && old.aud.length !== 1) ||
      typeof old.sub !== 'string' || !/^auth0\|[^\s|]{1,249}$/.test(old.sub)) throw new Error('Invalid legacy login');
  return { internalId: old.sub, proofReference: `auth0-login:${createHash('sha256').update(state.nonce).digest('hex')}` };
}

function registerLegacyAccountLink(app, cors) {
  const route = '/auth/legacy-account';
  const settingsForRequest = () => {
    try { return config(); } catch { return null; }
  };
  app.use(route, cors, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get(route, (_req, res) => res.status(settingsForRequest() ? 204 : 503).end());
  for (const action of ['start', 'finish']) {
    app.post(`${route}/${action}`, express.json({ limit: '8kb' }), async (req, res) => {
      const settings = settingsForRequest();
      if (!settings) return res.sendStatus(503);
      let claims;
      try {
        const token = req.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
        if (!token) return res.sendStatus(401);
        claims = await authenticate(token);
        if (!claims.email_verified) return res.sendStatus(403);
      } catch {
        return res.sendStatus(401);
      }
      try {
        const db = await cds.connect.to('db');
        if (db.kind !== 'postgres') return res.sendStatus(503);
        if (action === 'start') {
          await assertLoginOnly(settings);
          return res.json(await begin(settings, claims, req.body?.platform));
        }
        const proof = await proveLegacyLogin(settings, claims, req.body ?? {});
        await db.tx(async tx => {
          const [session] = await tx.run('SELECT hwb_private.has_supabase_session($1, $2) AS active',
            [claims.session_id, claims.providerSubject]);
          if (session?.active !== true) throw new Error('Revoked Supabase session');
          await linkIdentities(tx, [{ subject: claims.providerSubject, ...proof }], true, { lockSupabaseProfile: true });
        });
        return res.status(204).end();
      } catch {
        // Avoid turning this endpoint into an oracle for existing or deleted accounts.
        return res.sendStatus(422);
      }
    });
  }
}

module.exports = { assertLoginOnly, begin, config, proveLegacyLogin, registerLegacyAccountLink };

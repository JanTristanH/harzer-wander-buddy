// Sign in with Apple: Apple verlangt bei der Kontolöschung den Widerruf der
// Nutzer-Tokens (App Review Guideline 5.1.1(v), TN3194). Die iOS-App liefert
// dafür einen frischen Autorisierungscode. Wir tauschen ihn gegen Tokens,
// prüfen, dass er zur Apple-Identität des angemeldeten Kontos gehört, und
// widerrufen das Token sofort. Es wird kein Apple-Token gespeichert.
const { default: fetch } = require('node-fetch');

const APPLE_ISSUER = 'https://appleid.apple.com';
const DEFAULT_CLIENT_ID = 'de.nordpfadsolutions.harzerwanderbuddy';
const MANUAL_REVOCATION_HINT = 'Entferne die Anmeldung mit Apple zusätzlich selbst: auf dem iPhone unter ' +
  'Einstellungen → Apple-ID → Anmelden mit Apple oder unter account.apple.com.';
let appleKeys;

class AppleRevocationError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function appleRevocationConfig(env = process.env) {
  const teamId = env.APPLE_SIGN_IN_TEAM_ID?.trim();
  const keyId = env.APPLE_SIGN_IN_KEY_ID?.trim();
  // Secret Manager / .env speichern Zeilenumbrüche oft als \n.
  const privateKey = env.APPLE_SIGN_IN_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  const clientId = env.APPLE_SIGN_IN_CLIENT_ID?.trim() || DEFAULT_CLIENT_ID;
  if (!teamId || !keyId || !privateKey) return null;
  return { teamId, keyId, privateKey, clientId };
}

async function createClientSecret({ teamId, keyId, privateKey, clientId }, now = Math.floor(Date.now() / 1000)) {
  const { SignJWT, importPKCS8 } = await import('jose');
  const key = await importPKCS8(privateKey, 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .setIssuer(teamId).setSubject(clientId).setAudience(APPLE_ISSUER)
    .setIssuedAt(now).setExpirationTime(now + 300)
    .sign(key);
}

/** Prüft Signatur (Apple-JWKS), Issuer und Audience und liefert den Apple-`sub`. */
async function verifyAppleIdToken(idToken, clientId, keySet) {
  const { jwtVerify, createRemoteJWKSet } = await import('jose');
  appleKeys ||= createRemoteJWKSet(new URL(`${APPLE_ISSUER}/auth/keys`));
  const { payload } = await jwtVerify(idToken, keySet || appleKeys, {
    issuer: APPLE_ISSUER, audience: clientId, algorithms: ['RS256'], requiredClaims: ['sub'],
  });
  return payload.sub;
}

async function postForm(path, params, fetchImpl) {
  return fetchImpl(`${APPLE_ISSUER}${path}`, {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
}

/**
 * Tauscht den Autorisierungscode, prüft das zurückgegebene ID-Token gegen die
 * erwartete Apple-Identität und widerruft das Token bei Apple.
 */
async function revokeAppleAuthorizationCode(code, { expectedSubject, config, fetchImpl = fetch, keySet } = {}) {
  if (typeof code !== 'string' || !code || code.length > 2048) throw new AppleRevocationError(400, 'Invalid Apple authorization code');
  if (!expectedSubject) throw new Error('Expected Apple subject missing');
  if (!config) throw new Error('Apple revocation not configured');
  const clientSecret = await createClientSecret(config);
  const base = { client_id: config.clientId, client_secret: clientSecret };
  const tokenResponse = await postForm('/auth/token', { ...base, code, grant_type: 'authorization_code' }, fetchImpl);
  if (!tokenResponse.ok) throw new Error(`Apple token exchange failed (${tokenResponse.status})`);
  const tokens = await tokenResponse.json();
  if (!tokens.id_token) throw new Error('Apple ID token missing');
  const subject = await verifyAppleIdToken(tokens.id_token, config.clientId, keySet);
  if (subject !== expectedSubject) {
    throw new AppleRevocationError(403, 'Die bestätigte Apple-ID gehört nicht zu diesem Konto.');
  }
  const token = tokens.refresh_token || tokens.access_token;
  if (!token) throw new Error('Apple token missing');
  const revokeResponse = await postForm('/auth/revoke', { ...base, token,
    token_type_hint: tokens.refresh_token ? 'refresh_token' : 'access_token' }, fetchImpl);
  if (!revokeResponse.ok) throw new Error(`Apple token revocation failed (${revokeResponse.status})`);
}

/** Apple-`sub` aus den aktuellen Supabase-Identitäten des Nutzers, sonst `null`. */
async function findAppleSubject(supabaseUserId, client = require('./supabase-auth').adminClient()) {
  const { data, error } = await client.auth.admin.getUserById(supabaseUserId);
  if (error || !data?.user) throw new Error('Supabase user lookup failed');
  const identity = data.user.identities?.find(entry => entry.provider === 'apple');
  return identity ? identity.identity_data?.sub || identity.id || null : null;
}

/**
 * Entscheidet vor der Kontolöschung über den Apple-Widerruf.
 * - Kein Apple-Konto: nichts zu tun.
 * - Apple-Konto, Backend nicht konfiguriert: Betreiberfehler, Löschung abbrechen.
 * - Apple-Konto ohne Code (Android/Web): Löschung erlaubt, manueller Widerruf nötig.
 * - Apple-Konto mit Code: Identität prüfen und widerrufen; Fehler brechen ab.
 * Wirft `AppleRevocationError` mit HTTP-Status, wenn die Löschung abbrechen muss.
 */
async function revokeAppleBeforeDeletion({ supabaseUserId, code }, dependencies = {}) {
  if (!supabaseUserId) return { status: 'none' };
  let appleSubject;
  try {
    appleSubject = await (dependencies.findAppleSubject || module.exports.findAppleSubject)(supabaseUserId);
  } catch {
    throw new AppleRevocationError(503, 'Die Kontolöschung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.');
  }
  if (!appleSubject) return { status: 'none' };
  const config = 'config' in dependencies ? dependencies.config : module.exports.appleRevocationConfig();
  if (!config) {
    console.error('[account-deletion] Apple-linked account, but Sign in with Apple revocation is not configured (APPLE_SIGN_IN_*).');
    throw new AppleRevocationError(503, 'Die Kontolöschung für Konten mit Apple-Anmeldung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.');
  }
  if (!code) {
    // TN3194: Ohne Autorisierungscode kann der Server nicht widerrufen; der Nutzer wird angeleitet.
    console.warn('[account-deletion] Apple-linked account deleted without authorization code; user instructed to revoke manually.');
    return { status: 'manual' };
  }
  try {
    await (dependencies.revoke || module.exports.revokeAppleAuthorizationCode)(code, { expectedSubject: appleSubject, config,
      fetchImpl: dependencies.fetchImpl, keySet: dependencies.keySet });
  } catch (error) {
    if (error instanceof AppleRevocationError) throw error;
    console.error('[account-deletion] Apple token revocation failed.');
    throw new AppleRevocationError(502, 'Die Anmeldung mit Apple konnte nicht widerrufen werden. Bitte versuche es erneut.');
  }
  return { status: 'revoked' };
}

module.exports = { AppleRevocationError, MANUAL_REVOCATION_HINT, appleRevocationConfig, createClientSecret,
  verifyAppleIdToken, revokeAppleAuthorizationCode, findAppleSubject, revokeAppleBeforeDeletion };

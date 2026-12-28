const cds = require('@sap/cds');
const { createClient } = require('@supabase/supabase-js');
const { runSingleStatement } = require('./db-round-trips');
const { describeFailure } = require('./background-tasks');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let client, keys;
/** The login itself is invalid. Any other error is an outage or a wrong configuration, never a 401. */
class AuthRejected extends Error {}
// Everything else from jose is an outage, also a missing or ambiguous key: the token may be valid.
const REJECTED_TOKEN = new Set(['ERR_JWT_EXPIRED', 'ERR_JWT_INVALID', 'ERR_JWT_CLAIM_VALIDATION_FAILED',
  'ERR_JWS_INVALID', 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED', 'ERR_JOSE_ALG_NOT_ALLOWED',
  'ERR_JOSE_NOT_SUPPORTED']);
// Any other answer, such as a 401 without a code for a wrong API key, says nothing about the session.
const REJECTED_SESSION = new Set(['session_not_found', 'session_expired', 'user_not_found', 'user_banned', 'bad_jwt']);
const isRejectedSession = error => error.name === 'AuthSessionMissingError' || REJECTED_SESSION.has(error.code);
function projectUrl() {
  const url = new URL(process.env.SUPABASE_URL);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SUPABASE_URL must be an HTTPS project origin');
  }
  return url.origin;
}
function adminClient() {
  return client ||= createClient(projectUrl(), process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
async function verifyAccessToken(token, keySet) {
  const { jwtVerify, createRemoteJWKSet } = await import('jose');
  const issuer = `${projectUrl()}/auth/v1`;
  keys ||= createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  const { payload } = await jwtVerify(token, keySet || keys, {
    issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256'],
    requiredClaims: ['sub', 'exp', 'iat', 'session_id'], maxTokenAge: '1h',
  }).catch(error => {
    throw REJECTED_TOKEN.has(error.code) ? new AuthRejected(error.message) : error;
  });
  if (!UUID.test(payload.sub) || !UUID.test(payload.session_id) || payload.role !== 'authenticated' || payload.is_anonymous) {
    throw new AuthRejected('Unsupported user session');
  }
  return payload;
}
async function resolveIdentity(tx, subject) {
  const link = await tx.run(cds.ql.SELECT.one.from('hwb.db.AuthIdentities').where({ subject }));
  if (link?.revokedAt) throw new AuthRejected('Revoked account');
  // New accounts have a provider-qualified stable ID; legacy IDs only enter via reviewed mapping.
  return link?.internalId || `supabase|${subject}`;
}
// Session, account mapping (as in resolveIdentity) and deletion marker (as in isAccountDeleted) in one statement.
const ACCOUNT_CHECK = `
SELECT hwb_private.has_supabase_session($1::uuid, $2::uuid) AS active,
  link.revokedAt IS NOT NULL AS revoked,
  account.id AS id,
  EXISTS (SELECT 1 FROM hwb_db_AccountDeletions AS deletion
    WHERE deletion.subjectHash = encode(sha256(convert_to(account.id, 'UTF8')), 'hex')) AS deleted
FROM (SELECT $4::text AS id) AS fallback
LEFT JOIN hwb_db_AuthIdentities AS link ON link.subject = $3::text
CROSS JOIN LATERAL (SELECT COALESCE(NULLIF(link.internalId, ''), fallback.id) AS id) AS account`;
async function checkAccount(db, { sub, session_id }) {
  const rows = await runSingleStatement(db, ACCOUNT_CHECK, [session_id, sub, sub, `supabase|${sub}`]);
  const account = rows.length === 1 ? rows[0] : {};
  // Only the expected value passes; anything else, including NULL, is rejected.
  // Revoked refresh sessions must stop existing access tokens too, across instances.
  if (account.active !== true) throw new AuthRejected('Revoked session');
  if (account.revoked !== false) throw new AuthRejected('Revoked account');
  if (account.deleted !== false) throw new AuthRejected('Deleted account');
  if (!account.id) throw new AuthRejected('Unknown account');
  return account.id;
}
async function authenticate(token, dependencies = {}) {
  const payload = await (dependencies.verify || verifyAccessToken)(token);
  const db = dependencies.db || await cds.connect.to('db');
  // Every check runs per request; nothing is cached.
  const [{ data, error }, id] = await Promise.all([
    (dependencies.client || adminClient()).auth.getUser(token),
    checkAccount(db, payload),
  ]);
  if (error ? !isRejectedSession(error) : !data.user?.id) {
    throw Object.assign(new Error('Supabase Auth gave no usable answer'), { name: 'SupabaseAuthError', status: error?.status });
  }
  if (error || data.user.id !== payload.sub) throw new AuthRejected('Invalid user');
  const user = data.user;
  return { ...user.user_metadata, sub: id, providerSubject: user.id,
    email: user.email, email_verified: !!user.email_confirmed_at,
    app_metadata: user.app_metadata, session_id: payload.session_id, identityLinked: id !== `supabase|${user.id}` };
}
async function bearerAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return next();
  try {
    const claims = await authenticate(header.slice(7));
    req.supabaseClaims = claims;
    req.user = require('./auth-utils').buildCapUserFromClaims(claims);
    // Login facts for the self-service legacy account takeover; never used for roles.
    req.user.attr = { providerSubject: claims.providerSubject, email: claims.email,
      emailVerified: claims.email_verified === true, linked: claims.identityLinked };
    await require('./auth-utils').syncExternalUserIfNeeded(claims);
    return next();
  } catch (error) {
    if (error instanceof AuthRejected) {
      return res.status(401).json({ error: { code: '401', message: 'Unauthorized' } });
    }
    // The app signs out on 401, so an outage must not look like an invalid session.
    console.error('[auth] Session could not be checked:', describeFailure(error));
    return res.status(503).json({ error: { code: '503',
      message: 'Die Anmeldung kann gerade nicht geprüft werden. Bitte versuche es später erneut.' } });
  }
}
module.exports = { AuthRejected, UUID, projectUrl, adminClient, verifyAccessToken, resolveIdentity, authenticate, bearerAuth };

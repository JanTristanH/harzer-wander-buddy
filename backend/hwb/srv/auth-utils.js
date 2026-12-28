const cds = require("@sap/cds");
const { describeFailure } = require('./background-tasks');

const DEBUG = cds.debug("cds-supabase");
const EXTERNAL_USER_CACHE_TTL_MS = Number(process.env.EXTERNAL_USER_CACHE_TTL_MS || 5 * 60 * 1000);
const EXTERNAL_USER_SYNC_TTL_MS = Number(process.env.EXTERNAL_USER_SYNC_TTL_MS || 24 * 60 * 60 * 1000);
// Bound both per-process caches even when one-off users never return after TTL.
const EXTERNAL_USER_CACHE_MAX_ENTRIES = 1000;
function setBoundedCache(cache, key, value) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > EXTERNAL_USER_CACHE_MAX_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
}
const externalUserClaimsCache = new Map();
const externalUserSyncCache = new Map();
const pendingUserSyncs = new Map();

class SupabaseUser extends cds.User {
  is(role) {
    DEBUG && DEBUG(`Requested role: ${role}`);
    return role === "any" || this._roles.includes(role);
  }
}

function getRoleClaimKey() { return 'app_metadata'; }
function getRolesFromClaims(claims = {}) {
  const roles = claims.app_metadata?.roles;
  return Array.isArray(roles) ? roles.filter(role => ['admin', 'moderator'].includes(role)) : [];
}

function buildCapUserFromClaims(claims = {}) {
  if (!claims.sub) {
    return null;
  }

  const capUser = {
    id: claims.sub,
    _roles: ["authenticated-user", ...getRolesFromClaims(claims)],
  };

  const user = new SupabaseUser(capUser);
  user.roles = capUser._roles.reduce((acc, role) => {
    acc[role] = true;
    return acc;
  }, {});

  return user;
}

const { containsBlockedTerm } = require('./content-filter');

function pickProfileClaimsFromExternalUser(externalUser = {}) {
  if (!externalUser || !externalUser.ID) {
    return {};
  }

  return {
    email: externalUser.email,
    email_verified: externalUser.email_verified,
    family_name: externalUser.family_name,
    given_name: externalUser.given_name,
    name: externalUser.name,
    nickname: externalUser.nickname,
    picture: externalUser.picture,
    sid: externalUser.sid,
    sub: externalUser.sub || externalUser.ID,
    updated_at: externalUser.updated_at_iso_string,
  };
}

// Placeholders (ID or full address) are replaced; names the user chose are kept.
const FALLBACK_DISPLAY_NAME = 'Wanderbuddy';
// Apple-Relay-Adressen sind zufällige Kennungen und taugen nicht als Anzeigename.
const isAppleRelayEmail = email => /@privaterelay\.appleid\.com$/i.test(email.trim());

function deriveDisplayNameFromEmail(email) {
  if (typeof email !== 'string' || isAppleRelayEmail(email)) return null;
  const [local] = email.trim().split('@');
  const words = local.split('+')[0].split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const name = words.map(word => word[0].toLocaleUpperCase('de-DE') + word.slice(1)).join(' ');
  return name.slice(0, 80) || null;
}

function isPlaceholderName(name, ...identifiers) {
  return typeof name !== 'string' || !name.trim() || /\S+@\S+/.test(name)
    || identifiers.includes(name.trim());
}

function setCachedExternalUserClaims(userId, claims = {}) {
  if (!userId) {
    return;
  }

  setBoundedCache(externalUserClaimsCache, userId, {
    claims,
    expiresAt: Date.now() + EXTERNAL_USER_CACHE_TTL_MS,
  });
}

async function upsertExternalUser(claims = {}) {
  if (!claims.sub) return false;
  try {
    const db = await cds.connect.to("db");
    let importPicture = false;
    const entry = await db.tx(async tx => {
      const { ExternalUsers } = db.entities;
      // Serialize profile synchronisation with deletion of an existing account.
      const existingUser = await tx.run(cds.ql.SELECT.one.from(ExternalUsers)
        .where({ ID: claims.sub }).forUpdate());
      const deleted = await tx.run(cds.ql.SELECT.one.from('hwb.db.AccountDeletions')
        .where({ subjectHash: require('./account-privacy').subjectHash(claims.sub) }));
      if (deleted) return null;
      // Do not recreate a profile that was merged into a legacy account meanwhile.
      if (!existingUser && claims.providerSubject) {
        const link = await tx.run(cds.ql.SELECT.one.from('hwb.db.AuthIdentities').where({ subject: claims.providerSubject }));
        if (link && link.internalId !== claims.sub) return null;
      }
      const email = claims.email ?? existingUser?.email ?? null;
      const providedName = [claims.name, claims.full_name, claims.nickname].find(
        name => !isPlaceholderName(name, claims.sub, claims.providerSubject) && !containsBlockedTerm(name)
      );
      const emailName = deriveDisplayNameFromEmail(email);
      // Apple liefert den Namen erst nach der ersten Synchronisation (user_metadata.full_name).
      const keepName = !isPlaceholderName(existingUser?.name, existingUser?.ID, claims.providerSubject)
        && !(existingUser.name === FALLBACK_DISPLAY_NAME && providedName && providedName === claims.full_name);
      const entry = {
        ID: claims.sub,
        email,
        email_verified: claims.email_verified ?? existingUser?.email_verified ?? null,
        family_name: claims.family_name ?? existingUser?.family_name ?? null,
        given_name: claims.given_name ?? existingUser?.given_name ?? null,
        name: keepName ? existingUser.name
          : providedName ?? (containsBlockedTerm(emailName) ? null : emailName) ?? FALLBACK_DISPLAY_NAME,
        nickname: claims.nickname ?? existingUser?.nickname ?? null,
        // A provider picture is never published directly; it is copied and queued for review.
        picture: existingUser?.contentRestricted ? null : existingUser?.picture ?? null,
        sid: claims.sid ?? existingUser?.sid ?? null,
        sub: claims.sub,
        onboardingCompleted: existingUser?.onboardingCompleted ?? false,
        updated_at_iso_string: claims.updated_at ?? existingUser?.updated_at_iso_string ?? null,
      };
      if (!existingUser) {
        await tx.create(ExternalUsers).entries(entry);
      } else if (Object.keys(entry).some(key => existingUser[key] !== entry[key])) {
        await tx.update(ExternalUsers).set(entry).where({ ID: claims.sub });
      }
      const { isEligibleForProviderPicture } = require('./profile-pictures');
      importPicture = typeof claims.picture === 'string' && claims.picture
        && isEligibleForProviderPicture({ ...existingUser, ...entry }, claims.picture);
      return entry;
    });
    if (!entry) return false;
    // Not awaited: the copy must not delay the login.
    if (importPicture) require('./profile-pictures').importProviderPicture(claims.sub, claims.picture)
      .catch(error => console.error('Provider picture import failed:', describeFailure(error)));
    setCachedExternalUserClaims(claims.sub, pickProfileClaimsFromExternalUser(entry));
    return true;
  } catch (error) {
    console.error("External user synchronisation failed:", describeFailure(error));
    return false;
  }
}

async function syncExternalUserIfNeeded(claims = {}) {
  if (!claims.sub) {
    return;
  }

  const lastSyncAt = externalUserSyncCache.get(claims.sub) || 0;
  if (Date.now() - lastSyncAt < EXTERNAL_USER_SYNC_TTL_MS) {
    return;
  }

  const id = claims.sub;
  if (pendingUserSyncs.has(id)) return pendingUserSyncs.get(id);

  const pending = upsertExternalUser(claims).then(synced => {
    if (synced && pendingUserSyncs.get(id) === pending) {
      setBoundedCache(externalUserSyncCache, id, Date.now());
    }
  }).finally(() => {
    if (pendingUserSyncs.get(id) === pending) pendingUserSyncs.delete(id);
  });
  pendingUserSyncs.set(id, pending);
  return pending;
}

function clearExternalUserCaches(id) {
  pendingUserSyncs.delete(id);
  externalUserClaimsCache.delete(id);
  externalUserSyncCache.delete(id);
}

module.exports = {
  clearExternalUserCaches,
  deriveDisplayNameFromEmail,
  SupabaseUser,
  buildCapUserFromClaims,
  getRoleClaimKey,
  getRolesFromClaims,
  syncExternalUserIfNeeded,
  upsertExternalUser,
};

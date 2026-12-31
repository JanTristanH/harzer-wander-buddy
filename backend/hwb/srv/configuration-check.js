// Names wrong or missing settings when the server starts instead of in the first failing request.
// Messages name variables only, never configured values.
require('dotenv').config({ quiet: true });
const { projectUrl } = require('./supabase-auth');
const { deletionConfigured } = require('./account-privacy');
const { brouterUrl } = require('./brouter');
const { isPremiumEnabled, revenueCat } = require('./premium');
const { checkGoogleMapsLimits, configuredApiKey, configuredLimit } = require('./google-maps-budget');

/** `fatal` settings make every signed-in request fail; without the others only a feature is missing. */
function findConfigurationProblems(env = process.env) {
  const fatal = [], degraded = [];
  const check = (list, run) => { try { run(); } catch (error) { list.push(error.message); } };
  check(fatal, () => {
    try { projectUrl(); } catch { throw new Error('SUPABASE_URL is missing or not an HTTPS project origin.'); }
  });
  if (!env.SUPABASE_SECRET_KEY) fatal.push('SUPABASE_SECRET_KEY is missing.');

  if (!configuredApiKey()) degraded.push('GOOLGE_MAPS_API_KEY is missing: Google routes, elevation and place search are unavailable.');
  check(degraded, checkGoogleMapsLimits);
  check(degraded, () => brouterUrl(env.BROUTER_URL));
  check(degraded, () => configuredLimit('MAX_REQUESTS_PER_CALL', 1000));
  if (!env.RESEND_API_KEY?.trim() !== !env.MODERATION_MAIL_FROM?.trim()) {
    degraded.push('Only one of RESEND_API_KEY and MODERATION_MAIL_FROM is set: no moderation mails.');
  }
  if (isPremiumEnabled() && !revenueCat()) {
    degraded.push('PREMIUM_ENABLED is set without REVENUECAT_API_KEY and REVENUECAT_PROJECT_ID: nobody can get Premium.');
  }
  if (!fatal.length && !deletionConfigured()) {
    degraded.push('SUPABASE_ACCOUNT_DELETION_MODE is not "dedicated-project": accounts cannot be deleted.');
  }
  return { fatal, degraded };
}

function checkConfiguration() {
  const { fatal, degraded } = findConfigurationProblems();
  for (const problem of [...fatal, ...degraded]) console.error('[configuration]', problem);
  if (fatal.length) throw new Error(`Server configuration incomplete: ${fatal.join(' ')}`);
}

module.exports = { checkConfiguration };

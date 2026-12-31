// Premium for the tour automation, see docs/revenuecat.md. One switch, PREMIUM_ENABLED, covers
// everything: without it there is no monthly limit, and every start gets the drive there and back.
const cds = require('@sap/cds');
const { createHash } = require('node:crypto');
const { runTask } = require('./background-tasks');

const FREE_SEARCHES = 5;
const PASS_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 4000;
const USAGE = 'hwb.db.TourAutomationUsage';
const ACCESS = 'hwb.db.PremiumAccess';
// `lookup_key` of the entitlements in RevenueCat. The pass has its own one: RevenueCat keeps the
// entitlement of a consumable forever, so its end is calculated here from the purchase.
const ANNUAL = 'premium';
const PASS = 'vacation_pass';

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit' });
const monthOf = date => calendar.format(date);

const isPremiumEnabled = () => process.env.PREMIUM_ENABLED === 'true';
const isProduction = () => process.env.NODE_ENV === 'production' || cds.env.profiles.includes('production');
const revenueCat = () => {
  const [key, project] = [process.env.REVENUECAT_API_KEY?.trim(), process.env.REVENUECAT_PROJECT_ID?.trim()];
  return key && project ? { key, project } : null;
};

/** The customer in RevenueCat: the verified Supabase ID, never a value of the request. */
function customerOf(user) {
  // Local accounts are named by e-mail address, which RevenueCat must not get.
  if (cds.env.profiles.includes('dev-basic') && !isProduction()) {
    return `dev-${createHash('sha256').update(user.id).digest('hex')}`;
  }
  return user.attr?.providerSubject;
}

async function fetchItems(customer, resource) {
  const { key, project } = revenueCat();
  const url = new URL(`https://api.revenuecat.com/v2/projects/${encodeURIComponent(project)}`
    + `/customers/${encodeURIComponent(customer)}/${resource}?limit=100`);
  // Sandbox purchases are free, e.g. for everyone with TestFlight. App Review needs them.
  const testers = (process.env.REVENUECAT_SANDBOX_USERS ?? '').split(',').map(id => id.trim());
  if (isProduction() && !testers.includes(customer)) url.searchParams.set('environment', 'production');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Nobody becomes a customer before opening the offers.
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { items } = await response.json();
  if (!Array.isArray(items)) throw new Error('unexpected answer');
  return items;
}

const grants = (item, lookupKey) => item.entitlements?.items?.some(({ lookup_key }) => lookup_key === lookupKey) ?? false;

/** What the subscriptions and purchases of a customer are worth now, or null. */
function findAccess(subscriptions, purchases, now = Date.now()) {
  const annual = subscriptions.filter(item => item.gives_access === true && grants(item, ANNUAL))
    // Without an end it counts now, but not while RevenueCat is down.
    .map(item => item.ends_at ?? item.current_period_ends_at ?? now);
  if (annual.length) return { kind: 'annual', validUntil: new Date(Math.max(...annual)).toISOString() };
  // Restoring or reading again never moves the purchase date.
  const ends = purchases
    .filter(item => item.status === 'owned' && item.purchased_at <= now && grants(item, PASS))
    .map(item => item.purchased_at + PASS_DURATION_MS);
  const end = Math.max(0, ...ends);
  return end > now ? { kind: 'pass', validUntil: new Date(end).toISOString() } : null;
}

/**
 * The access of the account. What RevenueCat does not answer is taken from the last confirmed
 * access, until its own end. An account without any stays free and is marked as `unconfirmed`.
 */
async function loadAccess(req) {
  const customer = customerOf(req.user);
  if (!customer || !revenueCat()) return { access: null };
  const known = await cds.ql.SELECT.one.from(ACCESS).where({ createdBy: req.user.id });
  const failed = [];
  const [subscriptions, purchases] = await Promise.all([['annual', 'subscriptions'], ['pass', 'purchases']]
    .map(async ([kind, resource]) => {
      try {
        const items = await fetchItems(customer, resource);
        // A confirmed customer does not vanish; this is more likely a wrong project ID.
        if (!items && known) throw new Error('HTTP 404');
        return items ?? [];
      } catch (error) {
        // Never log the customer.
        console.error(`[premium] No ${resource} from RevenueCat:`, error.name === 'TimeoutError' ? 'timeout' : error.message);
        failed.push(kind);
        return [];
      }
    }));
  if (failed.includes(known?.kind) && Date.parse(known.validUntil) > Date.now()) return { access: known };
  const access = findAccess(subscriptions, purchases);
  const outdated = access ? known?.kind !== access.kind || Date.parse(known.validUntil) !== Date.parse(access.validUntil)
    : known && !failed.includes(known.kind);
  // Afterwards, because a rejected search takes back everything it has written.
  if (outdated) req.on('done', () => runTask('premium-access', () => storeAccess(req.user, access)));
  return { access, unconfirmed: !access && failed.length > 0 };
}

async function storeAccess(user, access) {
  const { SELECT, UPSERT, DELETE } = cds.ql;
  await cds.tx(async tx => {
    // The account may have been deleted or taken over by now, see account-privacy.js.
    const account = await tx.run(SELECT.one.from('hwb.db.ExternalUsers').columns('ID').where({ ID: user.id }).forUpdate());
    if (!account || await require('./legacy-account-link').isRetiredIdentity(tx, user)) return;
    await tx.run(access ? UPSERT.into(ACCESS).entries({ createdBy: user.id, kind: access.kind, validUntil: access.validUntil })
      : DELETE.from(ACCESS).where({ createdBy: user.id }));
  });
}

const usageKey = req => ({ createdBy: req.user.id, month: monthOf(req.timestamp ?? new Date()) });
const countSearches = async req => (await cds.ql.SELECT.one.from(USAGE).where(usageKey(req)))?.used ?? 0;

async function getPremiumStatus(req) {
  req.http?.res?.setHeader('Cache-Control', 'private, no-store');
  if (!isPremiumEnabled()) return { enabled: false };
  const { access, unconfirmed = false } = await loadAccess(req);
  return {
    enabled: true,
    premium: !!access,
    kind: access?.kind ?? null,
    passExpiresAt: access?.kind === 'pass' ? access.validUntil : null,
    unconfirmed,
    purchasesReady: !!(customerOf(req.user) && revenueCat()),
    limit: FREE_SEARCHES,
    remaining: access ? null : Math.max(0, FREE_SEARCHES - await countSearches(req)),
  };
}

/**
 * What a search of this account may do. `withApproach` is false when the drive from the own
 * position is left out; `consume` counts a search that found something.
 */
async function getSearchRights(req) {
  const unlimited = { withApproach: true, consume: async () => {} };
  if (!isPremiumEnabled()) return unlimited;
  const { access, unconfirmed } = await loadAccess(req);
  if (access) return unlimited;
  const reject = () => req.reject(429, `Du hast deine ${FREE_SEARCHES} kostenlosen Berechnungen für diesen Monat genutzt. Ab dem 1. des nächsten Monats sind es wieder ${FREE_SEARCHES}.`);
  if (await countSearches(req) >= FREE_SEARCHES) {
    // Maybe a paid account: "used up" would be wrong.
    return unconfirmed ? req.reject(503, 'Premium kann gerade nicht geprüft werden.') : reject();
  }
  return {
    withApproach: false,
    // The condition of the update decides between searches that run at the same time.
    consume: async () => {
      const { UPSERT, UPDATE } = cds.ql;
      const key = usageKey(req);
      await UPSERT.into(USAGE).entries(key);
      const changed = await UPDATE(USAGE).set({ used: { '+=': 1 } }).where({ ...key, used: { '<': FREE_SEARCHES } });
      if (!changed) reject();
    },
  };
}

module.exports = { FREE_SEARCHES, findAccess, getPremiumStatus, getSearchRights, isPremiumEnabled, monthOf, revenueCat };

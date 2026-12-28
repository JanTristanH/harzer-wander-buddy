const cds = require('@sap/cds');

const budgets = {
  computeRoutesEssentials: ['GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT', 9000],
  elevation: ['GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT', 4500],
  placesTextSearchPro: ['GOOGLE_MAPS_MONTHLY_PLACES_LIMIT', 4500]
};

// All accounts share the monthly budgets, so one account may only use a part of them per day.
const USER_LIMIT_VARIABLE = 'GOOGLE_MAPS_DAILY_LIMIT_PER_USER';
const DEFAULT_USER_LIMIT = 100;
let userUsage = { day: '', requests: new Map() };

const billingMonthFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit'
});

const reserveSql = `
  INSERT INTO hwb_db_GoogleMapsUsage (billingMonth, sku, requests)
  VALUES ($1, $2, 1)
  ON CONFLICT (billingMonth, sku) DO UPDATE
    SET requests = hwb_db_GoogleMapsUsage.requests + 1
    WHERE hwb_db_GoogleMapsUsage.requests < $3
`;

let budgetDatabase;

class GoogleMapsBudgetExceeded extends Error {
  constructor(sku, message = 'Das monatliche Google-Maps-Budget ist ausgeschöpft.') {
    super(message);
    this.sku = sku;
    this.status = 429;
  }
}

/** Google cannot be used right now. `misconfigured` means that waiting does not help. */
class GoogleMapsUnavailable extends Error {
  constructor(api, reason, misconfigured = false, invalidRequest = false) {
    super(misconfigured
      ? 'Der Kartendienst ist auf dem Server nicht richtig eingerichtet.'
      : 'Der Kartendienst ist gerade nicht erreichbar. Bitte versuche es später erneut.');
    this.status = misconfigured ? 503 : 502;
    // CAP replaces 5xx texts in production, but this one is meant for users.
    this.$sanitize = false;
    this.misconfigured = misconfigured;
    this.invalidRequest = invalidRequest;
    // The only place that logs the cause. Never log the request: it contains the key or a position.
    console.error(`[google-maps] ${api} failed: ${reason}.${misconfigured ? ' Check GOOLGE_MAPS_API_KEY and its API restrictions.' : ''}`);
  }
}

// The misspelled name is the documented one (sample.env) and stays in use.
const configuredApiKey = (env = process.env) => env.GOOLGE_MAPS_API_KEY || env.GOOGLE_MAPS_API_KEY;

function googleMapsApiKey(api) {
  const key = configuredApiKey();
  if (!key) throw new GoogleMapsUnavailable(api, 'no API key configured', true);
  return key;
}

/** Sends the request and returns the JSON body; every failure is a GoogleMapsUnavailable. */
async function readGoogleMapsJson(api, send) {
  let response, body;
  try {
    response = await send();
    body = await response.json();
  } catch (error) {
    // An error page without JSON is judged by its status below.
    if (!response || response.ok) throw new GoogleMapsUnavailable(api, error.code || error.name);
  }
  if (response.ok) return body;
  const reason = body?.error?.details?.find(detail => detail?.reason)?.reason;
  // Google answers 400 instead of 401 for an invalid key.
  const misconfigured = [401, 403].includes(response.status) || /^API_KEY_/.test(reason);
  throw new GoogleMapsUnavailable(api,
    ['HTTP', response.status, body?.error?.status, reason].filter(Boolean).join(' '), misconfigured,
    !misconfigured && response.status === 400);
}

function googleMapsBillingMonth(date) {
  const parts = billingMonthFormatter.formatToParts(date);
  const year = parts.find(part => part.type === 'year').value;
  const month = parts.find(part => part.type === 'month').value;
  return `${year}-${month}`;
}

function configuredLimit(variable, defaultLimit) {
  // An empty value counts as not set, never as 0.
  const configured = process.env[variable]?.trim() || undefined;
  const limit = configured === undefined ? defaultLimit : Number(configured);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 2147483647) {
    throw new Error(`Invalid ${variable}. Expected a non-negative integer.`);
  }
  return limit;
}

// Counted per server process: enough to stop one account from using up a whole month.
function reserveForUser(sku) {
  const user = cds.context?.user;
  if (!user?.id || user.is('admin') || user.is('internal-user')) return;
  const day = new Date().toISOString().slice(0, 10);
  if (userUsage.day !== day) userUsage = { day, requests: new Map() };
  const key = `${sku}|${user.id}`;
  const used = userUsage.requests.get(key) ?? 0;
  if (used >= configuredLimit(USER_LIMIT_VARIABLE, DEFAULT_USER_LIMIT)) {
    throw new GoogleMapsBudgetExceeded(sku, 'Du hast heute schon sehr viele Routen und Orte abgefragt. Bitte versuche es morgen wieder.');
  }
  userUsage.requests.set(key, used + 1);
}

async function reserveGoogleMapsRequest(sku) {
  const limit = configuredLimit(...budgets[sku]);
  if (limit === 0) throw new GoogleMapsBudgetExceeded(sku);
  reserveForUser(sku);

  const values = [googleMapsBillingMonth(new Date()), sku, limit];
  if (cds.db.kind === 'postgres') {
    // Commit outside the request transaction. Google can bill even if the request later rolls back.
    // A separate pool keeps reservations available when requests occupy the primary pool.
    budgetDatabase ??= cds.connect.to('googleMapsBudget', {
      ...cds.db.options,
      independentDeploy: true,
      pool: { ...cds.db.options.pool, min: 0, max: 2 }
    }).catch(error => {
      budgetDatabase = undefined;
      throw error;
    });
    const database = await budgetDatabase;
    const result = await database.tx({ tenant: cds.context?.tenant }, tx => tx.run(reserveSql, values));
    if (result.changes === 1) return;
  } else {
    // Local SQLite shares a single connection per database with the CAP request.
    const result = await cds.db.run(reserveSql.replace(/\$\d/g, '?'), values);
    if (result.changes === 1) return;
  }
  throw new GoogleMapsBudgetExceeded(sku);
}

/** Throws for an invalid limit; called at startup so that it does not only show up in a request. */
const checkGoogleMapsLimits = () => [...Object.values(budgets), [USER_LIMIT_VARIABLE, DEFAULT_USER_LIMIT]]
  .forEach(limit => configuredLimit(...limit));

module.exports = { GoogleMapsBudgetExceeded, GoogleMapsUnavailable, checkGoogleMapsLimits, configuredApiKey,
  configuredLimit, googleMapsApiKey, readGoogleMapsJson, googleMapsBillingMonth, reserveGoogleMapsRequest };

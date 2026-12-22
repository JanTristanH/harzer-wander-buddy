const cds = require('@sap/cds');

const budgets = {
  computeRoutesEssentials: ['GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT', 9000],
  elevation: ['GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT', 4500],
  placesTextSearchPro: ['GOOGLE_MAPS_MONTHLY_PLACES_LIMIT', 4500]
};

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
  constructor(sku) {
    super('Das monatliche Google-Maps-Budget ist ausgeschöpft.');
    this.sku = sku;
  }
}

function googleMapsBillingMonth(date) {
  const parts = billingMonthFormatter.formatToParts(date);
  const year = parts.find(part => part.type === 'year').value;
  const month = parts.find(part => part.type === 'month').value;
  return `${year}-${month}`;
}

async function reserveGoogleMapsRequest(sku) {
  const [variable, defaultLimit] = budgets[sku];
  const configured = process.env[variable];
  const limit = configured === undefined ? defaultLimit : Number(configured);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 2147483647) {
    throw new Error(`Invalid ${variable}. Expected a non-negative integer.`);
  }
  if (limit === 0) throw new GoogleMapsBudgetExceeded(sku);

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

module.exports = { GoogleMapsBudgetExceeded, googleMapsBillingMonth, reserveGoogleMapsRequest };

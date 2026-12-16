const assert = require('node:assert/strict');
const { test } = require('node:test');
const cds = require('@sap/cds');
const {
  GoogleMapsBudgetExceeded,
  googleMapsBillingMonth,
  reserveGoogleMapsRequest
} = require('../srv/google-maps-budget');

test('Google Maps uses the Pacific month boundary in summer and winter', () => {
  assert.equal(googleMapsBillingMonth(new Date('2026-07-01T06:59:59Z')), '2026-06');
  assert.equal(googleMapsBillingMonth(new Date('2026-07-01T07:00:00Z')), '2026-07');
  assert.equal(googleMapsBillingMonth(new Date('2027-01-01T07:59:59Z')), '2026-12');
  assert.equal(googleMapsBillingMonth(new Date('2027-01-01T08:00:00Z')), '2027-01');
});

test('reservations cap each SKU independently and leave a new month available', async t => {
  const variables = {
    GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT: '2',
    GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT: '1',
    GOOGLE_MAPS_MONTHLY_PLACES_LIMIT: '0'
  };
  for (const [key, value] of Object.entries(variables)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }
  const db = await cds.deploy('db/schema.cds').to('sqlite::memory:');
  cds.db = db;
  t.after(() => db.disconnect());
  await db.run(cds.ql.INSERT.into('hwb.db.GoogleMapsUsage').entries({
    billingMonth: '2000-01', sku: 'computeRoutesEssentials', requests: 2
  }));

  await db.tx(async () => {
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () =>
      reserveGoogleMapsRequest('computeRoutesEssentials')
    ));
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 2);
    for (const result of attempts.filter(result => result.status === 'rejected')) {
      assert.ok(result.reason instanceof GoogleMapsBudgetExceeded);
    }
    await reserveGoogleMapsRequest('elevation');
    await assert.rejects(() => reserveGoogleMapsRequest('elevation'), GoogleMapsBudgetExceeded);
    await assert.rejects(() => reserveGoogleMapsRequest('placesTextSearchPro'), GoogleMapsBudgetExceeded);
  });
  const billingMonth = googleMapsBillingMonth(new Date());
  const usage = await db.run(cds.ql.SELECT.from('hwb.db.GoogleMapsUsage').where({ billingMonth }));
  assert.deepEqual(Object.fromEntries(usage.map(row => [row.sku, row.requests])), {
    computeRoutesEssentials: 2,
    elevation: 1
  });
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { monthOf, fetchAccess, premiumAccess, prepareQuota } = require('../srv/tour-quota');

test('Berlin month boundary follows daylight saving time', () => {
  assert.equal(monthOf(new Date('2026-06-30T21:59:59Z')), '2026-06');
  assert.equal(monthOf(new Date('2026-06-30T22:00:00Z')), '2026-07');
  assert.equal(monthOf(new Date('2026-12-31T23:00:00Z')), '2027-01');
});

test('premium bypasses quota using verified Supabase subject, expired access does not', async t => {
  const premium = { expires_date: '2099-01-01T00:00:00Z' };
  const lookup = t.mock.method(global, 'fetch', async () => ({
    ok: true, json: async () => ({ subscriber: { entitlements: { premium } } }),
  }));
  const old = process.env;
  process.env = { ...old, TOUR_QUOTA_ENABLED: 'true', REVENUECAT_API_KEY: 'mock' };
  t.after(() => { process.env = old; });
  const req = { user: { id: 'internal' }, http: { req: { supabaseClaims: { providerSubject: 'subject' } } } };
  assert.equal(await prepareQuota(req), undefined);
  assert.equal(lookup.mock.calls[0].arguments[0], 'https://api.revenuecat.com/v1/subscribers/subject');
  premium.expires_date = '2020-01-01T00:00:00Z';
  assert.equal((await fetchAccess('subject', 'mock')).premium, false);
});

test('RevenueCat failures never debit a free calculation', async t => {
  t.mock.method(global, 'fetch', async () => ({ ok: false }));
  const old = process.env;
  process.env = { ...old, TOUR_QUOTA_ENABLED: 'true', REVENUECAT_API_KEY: 'mock' };
  t.after(() => { process.env = old; });
  const req = {
    user: { id: 'alice' }, http: { req: { supabaseClaims: { providerSubject: 'subject' } } },
    reject(status) { throw new Error(String(status)); },
  };
  await assert.rejects(prepareQuota(req), /503/);
});

test('grace period is respected and sandbox access excluded in production', async t => {
  const premium = { product_identifier: 'year', expires_date: '2021-01-01', grace_period_expires_date: '2099-01-01' };
  const subscriber = { entitlements: { premium }, subscriptions: { year: { is_sandbox: true } } };
  t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => ({ subscriber }) }));
  const old = process.env;
  process.env = { ...old, NODE_ENV: 'production' };
  t.after(() => { process.env = old; });
  assert.equal((await fetchAccess('alice', 'mock')).premium, false);
  subscriber.subscriptions.year.is_sandbox = false;
  assert.equal((await fetchAccess('alice', 'mock')).premium, true);
});

test('14 days start at purchase, including a daylight saving transition, never on restore', () => {
  const purchase = { purchase_date: '2026-03-22T13:02:01Z', is_sandbox: false };
  const subscriber = { non_subscriptions: { hwb_vacation_pass: [purchase] } };
  const start = Date.parse(purchase.purchase_date);
  const end = Date.parse('2026-04-05T13:02:01Z');
  assert.equal(premiumAccess(subscriber, start - 1).premium, false);
  assert.deepEqual(premiumAccess(subscriber, start), { premium: true, passExpiresAt: new Date(end).toISOString() });
  assert.deepEqual(premiumAccess(subscriber, end - 1), premiumAccess(subscriber, start));
  assert.equal(premiumAccess(subscriber, end).premium, false);
});

test('only the newest valid purchase counts, even if an old pass has a permanent entitlement', () => {
  const pass = { purchase_date: '2026-06-02T00:00:00Z', is_sandbox: false };
  const subscriber = {
    entitlements: { premium: { product_identifier: 'hwb_vacation_pass', expires_date: null } },
    non_subscriptions: { hwb_vacation_pass: [
      { ...pass, purchase_date: '2026-06-03T00:00:00Z', refunded_at: '2026-06-04T00:00:00Z' },
      pass, { ...pass, purchase_date: '2026-05-01T00:00:00Z' },
    ] },
  };
  assert.equal(premiumAccess(subscriber, Date.parse('2026-06-05')).passExpiresAt, '2026-06-16T00:00:00.000Z');
  assert.equal(premiumAccess(subscriber, Date.parse('2026-06-16')).premium, false);
});

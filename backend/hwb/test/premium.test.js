const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const cds = require('@sap/cds/lib');
const { fakeBRouter, sendRoute } = require('./fixtures/brouter-server');
const { findAccess, monthOf } = require('../srv/premium');

const subjects = { alice: 'subject-a', bob: 'subject-b' };
cds.env.requires.auth = { kind: 'mocked', users: Object.fromEntries(Object.entries(subjects).map(([id, providerSubject]) =>
  [id, { password: 'pass', roles: ['authenticated-user'], attr: { providerSubject } }])) };
const server = cds.test('serve', 'all', '--in-memory');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [p, q, a, b] = [1, 2, 3, 4].map(uuid);
const DAY = 24 * 60 * 60 * 1000;
const HERE = { latitudeStart: '51.79', longitudeStart: '10.6' };

// RevenueCat is always simulated: these tests must never cause real requests.
const store = { requests: [], down: false, subscriptions: {}, purchases: {} };
const realFetch = global.fetch;
global.fetch = async (url, options) => {
  if (!String(url).startsWith('https://api.revenuecat.com/')) return realFetch(url, options);
  const { pathname, searchParams } = new URL(url);
  const [, customer, resource] = pathname.match(/^\/v2\/projects\/proj\/customers\/([^/]+)\/(subscriptions|purchases)$/);
  store.requests.push({ customer, resource, environment: searchParams.get('environment'), key: options.headers.Authorization });
  if (store.down === true || store.down === resource) throw new TypeError('fetch failed');
  const known = store.subscriptions[customer] ?? store.purchases[customer];
  return known ? Response.json({ items: store[resource][customer] ?? [] }) : Response.json({ type: 'resource_missing' }, { status: 404 });
};
const entitlements = lookup_key => ({ items: [{ lookup_key }] });
const annual = (overrides = {}) => ({ gives_access: true, current_period_ends_at: Date.now() + 100 * DAY, ends_at: null,
  entitlements: entitlements('premium'), ...overrides });
const pass = (overrides = {}) => ({ status: 'owned', purchased_at: Date.now() - DAY, entitlements: entitlements('vacation_pass'), ...overrides });

const headersOf = user => ({ 'content-type': 'application/json',
  ...(user && { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}` }) });
const search = (overrides = {}, user = 'alice') => realFetch(`${server.url}/odata/v4/${user ? 'api/searchHikingRoutes' : 'public/searchGuestHikingRoutes'}`, {
  method: 'POST', headers: headersOf(user), body: JSON.stringify({ maxDuration: 3600, maxDistance: 10000, minStampCount: 1, ...HERE, ...overrides }) });
const plan = async (...args) => {
  const response = await search(...args);
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
};
const status = async (user = 'alice') => {
  const response = await realFetch(`${server.url}/odata/v4/api/getPremiumStatus()`, { headers: headersOf(user) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  return response.json();
};
const setUsed = used => INSERT.into('hwb.db.TourAutomationUsage').entries({ createdBy: 'alice', month: monthOf(new Date()), used });

before(async () => {
  await server;
  await INSERT.into('hwb.db.ExternalUsers').entries(Object.keys(subjects).map(ID => ({ ID, name: ID })));
  await INSERT.into('hwb.db.ParkingSpots').entries([
    { ID: p, name: 'P', latitude: '51.8', longitude: '10.6' }, { ID: q, name: 'Q', latitude: '51.82', longitude: '10.6' }]);
  await INSERT.into('hwb.db.Stampboxes').entries([{ ID: a, number: '1', name: 'A' }, { ID: b, number: '2', name: 'B' }]);
  await INSERT.into('hwb.db.TravelTimes').entries([[p, a], [a, p], [q, b], [b, q]].map(([fromPoi, toPoi], n) => ({
    ID: uuid(10 + n), fromPoi, toPoi, travelMode: 'walk', durationSeconds: 300, distanceMeters: 700, positionString: '10.6;51.8;0;10.61;51.81;0;' })));
});

beforeEach(async t => {
  Object.assign(store, { requests: [], down: false, subscriptions: {}, purchases: {} });
  Object.assign(process.env, { PREMIUM_ENABLED: 'true', REVENUECAT_API_KEY: 'sk_mock', REVENUECAT_PROJECT_ID: 'proj' });
  await DELETE.from('hwb.db.TourAutomationUsage');
  await DELETE.from('hwb.db.PremiumAccess');
  t.mock?.method(console, 'error', () => {});
});

async function withDrives(t) {
  const requests = await fakeBRouter(t, (_, response) => {
    const { lonlats } = requests.at(-1).params;
    sendRoute(response, lonlats.split('|').map(point => [...point.split(',').map(Number), 500]), 1500, 240);
  });
  requests.fromHere = () => requests.filter(({ params }) => params.lonlats?.includes('10.6,51.79'));
  return requests;
}

test('switched off, everything is unlimited with the drives and RevenueCat is not asked', async t => {
  delete process.env.PREMIUM_ENABLED;
  await withDrives(t);
  await setUsed(5);
  const { enabled, ...others } = await status();
  assert.equal(enabled, false);
  assert.ok(Object.entries(others).every(([key, value]) => key.startsWith('@') || value == null));
  for (const user of ['alice', null]) {
    const answer = await plan({}, user);
    assert.ok(answer.results.length && answer.results.every(({ driveThere, driveBack }) => driveThere && driveBack));
    assert.ok(!('approachRequiresPremium' in answer));
  }
  assert.equal(store.requests.length, 0);
  assert.equal((await SELECT.one.from('hwb.db.TourAutomationUsage')).used, 5);
});

test('without Premium the drives from the position are neither calculated nor answered, for guests as well', async t => {
  const requests = await withDrives(t);
  for (const user of ['alice', null]) {
    const answer = await plan({}, user);
    assert.ok(answer.results.length);
    assert.equal(answer.results[0].path[0].travelTime.fromPoi, p);
    assert.doesNotMatch(JSON.stringify(answer), /driveThere|driveBack/);
    assert.equal(answer.approachRequiresPremium, true);
  }
  // Nothing the client sends changes that.
  for (const extra of [{ premium: true }, { withApproach: true }, { approachRequiresPremium: false }]) {
    const text = await (await search(extra)).text();
    assert.doesNotMatch(text, /driveThere|driveBack/);
  }
  assert.equal(requests.fromHere().length, 0);
});

test('a chosen parking spot is planned the same with and without Premium', async t => {
  await withDrives(t);
  const spot = { latitudeStart: '51.8' };
  const free = await plan(spot);
  assert.ok(free.results[0].driveThere && !('approachRequiresPremium' in free));
  store.subscriptions['subject-a'] = [annual()];
  const { '@odata.context': _context, ...paid } = await plan(spot);
  assert.deepEqual(paid.results, free.results);
});

test('a parking spot with more decimals than the app knows is still a chosen one', async t => {
  await withDrives(t);
  await UPDATE('hwb.db.ParkingSpots').set({ latitude: '51.800000123456789' }).where({ ID: p });
  t.after(() => UPDATE('hwb.db.ParkingSpots').set({ latitude: '51.8' }).where({ ID: p }));
  assert.ok((await plan({ latitudeStart: '51.8' })).results[0].driveThere);
});

test('Premium gives the drives and unlimited searches; the subject comes from the login', async t => {
  await withDrives(t);
  await setUsed(5);
  store.subscriptions['subject-a'] = [annual()];
  const answer = await plan();
  assert.ok(answer.results[0].driveThere && answer.results[0].driveBack);
  assert.deepEqual([...new Set(store.requests.map(({ customer, key }) => `${customer} ${key}`))], ['subject-a Bearer sk_mock']);
  assert.equal((await SELECT.one.from('hwb.db.TourAutomationUsage')).used, 5);
  assert.deepEqual([(await status()).kind, (await status('bob')).premium], ['annual', false]);
});

test('only searches with a result count, and parallel ones share the last free search', async () => {
  assert.equal((await status()).remaining, 5);
  assert.deepEqual((await plan({ minStampCount: 20 })).results, []);
  for (let i = 0; i < 4; i++) assert.ok((await plan()).results.length);
  assert.equal((await status()).remaining, 1);
  const parallel = await Promise.all([search(), search(), search()]);
  assert.deepEqual(parallel.map(response => response.status).sort(), [200, 429, 429]);
  assert.equal((await status()).remaining, 0);
  assert.equal((await search({}, 'bob')).status, 200);
});

test('an expired pass ends the access, and the used searches still count', async t => {
  await withDrives(t);
  await setUsed(4);
  store.purchases['subject-a'] = [pass({ purchased_at: Date.now() - 14 * DAY + 60_000 })];
  const active = await status();
  assert.equal(active.kind, 'pass');
  assert.ok(Date.parse(active.passExpiresAt) - Date.now() <= 60_000);
  assert.ok((await plan()).results[0].driveThere);
  store.purchases['subject-a'][0].purchased_at -= 120_000;
  const expired = await status();
  assert.deepEqual([expired.premium, expired.remaining], [false, 1]);
  assert.equal((await plan()).results[0].driveThere, undefined);
  assert.equal((await search()).status, 429);
});

test('without RevenueCat confirmed access lasts until its own end, and nobody else gets any', async () => {
  store.subscriptions['subject-a'] = [annual()];
  await setUsed(5);
  assert.equal((await status()).premium, true);
  store.down = true;
  assert.equal((await status()).premium, true);
  assert.equal((await search()).status, 200);
  const other = await status('bob');
  assert.deepEqual([other.premium, other.unconfirmed, other.remaining], [false, true, 5]);
  assert.equal((await plan({}, 'bob')).results[0].driveThere, undefined);

  await UPDATE('hwb.db.PremiumAccess').set({ validUntil: new Date(Date.now() - 1000).toISOString() }).where({ createdBy: 'alice' });
  assert.equal((await status()).premium, false);
  // "Used up" could be wrong for a paid account.
  assert.equal((await search()).status, 503);
  store.down = false;
  store.subscriptions['subject-a'] = [annual({ gives_access: false })];
  assert.equal((await status()).premium, false);
  store.down = true;
  assert.equal((await status()).premium, false, 'a withdrawn access does not come back');
});

test('a refund is remembered even when the search that found it is rejected', async () => {
  store.purchases['subject-a'] = [pass()];
  assert.equal((await status()).kind, 'pass');
  await setUsed(5);
  store.purchases['subject-a'][0].status = 'refunded';
  assert.equal((await search()).status, 429);
  store.down = true;
  assert.equal((await status()).premium, false);
});

test('one unanswered request does not hide what the other one says', async () => {
  store.subscriptions['subject-a'] = [annual()];
  store.down = 'purchases';
  assert.deepEqual([(await status()).kind, (await status('bob')).unconfirmed], ['annual', true]);
  store.subscriptions['subject-a'] = [annual({ gives_access: false })];
  assert.equal((await status()).premium, false);
  store.down = true;
  assert.equal((await status()).premium, false);
});

test('a wrong project ID does not take away confirmed access', async () => {
  store.purchases['subject-a'] = [pass()];
  await status();
  store.purchases = {};
  assert.equal((await status()).kind, 'pass');
});

test('in production sandbox purchases count only for named testers', async t => {
  t.after(() => { delete process.env.NODE_ENV; delete process.env.REVENUECAT_SANDBOX_USERS; });
  process.env.NODE_ENV = 'production';
  process.env.REVENUECAT_SANDBOX_USERS = 'subject-b';
  await status('alice');
  await status('bob');
  const environments = customer => store.requests.filter(request => request.customer === customer).map(request => request.environment);
  assert.deepEqual([environments('subject-a'), environments('subject-b')], [['production', 'production'], [null, null]]);
});

test('the pass lasts exactly 14 days from its purchase, also across the change to summer time', () => {
  const start = Date.parse('2026-03-22T13:02:01Z');
  const end = Date.parse('2026-04-05T13:02:01Z');
  const bought = [pass({ purchased_at: start })];
  assert.equal(findAccess([], bought, start - 1), null);
  assert.deepEqual(findAccess([], bought, end - 1), { kind: 'pass', validUntil: new Date(end).toISOString() });
  assert.equal(findAccess([], bought, end), null);
  assert.equal(findAccess([], [pass({ purchased_at: start, status: 'refunded' })], start + 1), null);
  assert.equal(findAccess([annual({ gives_access: false })], [], start), null);
  assert.equal(findAccess([annual({ entitlements: entitlements('other') })], [], start), null);
  assert.equal(findAccess([annual()], bought, start + 1).kind, 'annual');
});

test('the month of the free searches is the one in Germany', () => {
  assert.equal(monthOf(new Date('2026-06-30T21:59:59Z')), '2026-06');
  assert.equal(monthOf(new Date('2026-06-30T22:00:00Z')), '2026-07');
  assert.equal(monthOf(new Date('2026-12-31T23:00:00Z')), '2027-01');
});

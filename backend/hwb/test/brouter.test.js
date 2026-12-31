const assert = require('node:assert/strict');
const { test } = require('node:test');
const { brouterUrl, fetchBRouterRoute } = require('../srv/brouter');

const points = [[10.5, 51.8], [10.6, 51.9]];
const route = { features: [{
  properties: { 'track-length': '1000', 'total-time': '60' },
  geometry: { type: 'LineString', coordinates: [[10.5, 51.8, 1], [10.6, 51.9, 2]] },
}] };
const form = { 'content-type': 'application/x-www-form-urlencoded' };
const tokenFor = seconds => `h.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + seconds })).toString('base64url')}.s`;

test('only Cloud Run gets an ID token, which is renewed before it expires', async t => {
  const calls = [];
  let lifetime = 60;
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    calls.push([String(url), headers]);
    return String(url).startsWith('http://metadata.') ? new Response(tokenFor(lifetime)) : Response.json(route);
  });
  await fetchBRouterRoute(brouterUrl('https://routes.example.org'), points, {});
  assert.deepEqual(calls.splice(0), [['https://routes.example.org/brouter', form]]);

  const cloudRun = brouterUrl('https://brouter-1.europe-west1.run.app');
  const metadata = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity'
    + '?audience=https%3A%2F%2Fbrouter-1.europe-west1.run.app';
  await fetchBRouterRoute(cloudRun, points, {});
  lifetime = 3600;
  await fetchBRouterRoute(cloudRun, points, {});
  await fetchBRouterRoute(cloudRun, points, {});
  assert.deepEqual(calls.map(([url]) => url), [metadata, cloudRun.href, metadata, cloudRun.href, cloudRun.href]);
  assert.deepEqual(calls[0][1], { 'Metadata-Flavor': 'Google' });
  assert.match(calls.at(-1)[1].authorization, /^Bearer h\..+\.s$/);
});

test('a missing route is no failure, but a refused or stopped request is', async t => {
  let answer;
  t.mock.method(globalThis, 'fetch', async () => new Response(...answer));
  const ask = () => fetchBRouterRoute(brouterUrl('http://brouter'), points, {});
  for (const text of ['no track found at pass=0', 'target island detected for section 0', 'datafile E15_N50.rd5 not found']) {
    answer = [text, { status: 400 }];
    assert.equal(await ask(), null, text);
  }
  for (const [text, status] of [['operation killed by thread-priority-watchdog after 2 seconds', 400],
    ['pass1 timeout after 10 seconds', 400], ['', 401], ['', 403], ['', 429], ['', 503]]) {
    answer = [text, { status }];
    await assert.rejects(ask(), new RegExp(`HTTP ${status}`), text);
  }
});

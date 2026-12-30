const assert = require('node:assert/strict');
const { format } = require('node:util');
const { test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = { kind: 'mocked', users: { alice: { password: 'pass', roles: ['authenticated-user'] } } };
const lines = [];
const record = (...args) => lines.push(format(...args));
// Replaced before the start, so the server itself has to wrap them.
for (const id of ['odata', 'cov2ap/hpm']) Object.assign(cds.log(id), { info: record, warn: record, error: record });
const server = cds.test('serve', 'all', '--in-memory');

test('the server log never contains the start of a route search', async () => {
  const authorization = `Basic ${Buffer.from('alice:pass').toString('base64')}`;
  const get = (path) => fetch(`${server.url}/odata/${path}`, { headers: { authorization } });
  const post = (path, body) => fetch(`${server.url}/odata/${path}`, {
    method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  await get("v4/api/calculateHikingRoute(maxDuration=3600,latitudeStart='51.8123')");
  await get("v4/public/calculateGuestHikingRoute(maxDuration%3D3600%2ClatitudeStart%3D'51.8123')");
  await get("v4/public/calculateGuestHikingRoute(maxDuration=3600,latitudeStart=@start)?@start='51.8123'");
  await get('v4/public/calculateGuestHikingRoute(latitudeStart=51.8123)');
  await get("v2/api/calculateHikingRoute?maxDuration=3600&latitudeStart='51.8123'");
  await post('v4/api/searchHikingRoutes', { latitudeStart: '51.8123' });
  await post('v4/public/searchGuestHikingRoutes', { latitudeStart: 51.8123 });
  // Both starts are invalid, so the rejection lists them as details.
  const batch = await post('v4/public/$batch', { requests: [
    { id: '1', method: 'POST', url: '/searchGuestHikingRoutes', headers: { 'content-type': 'application/json' },
      body: { latitudeStart: 51.8123, longitudeStart: 51.8123 } },
    { id: '2', method: 'GET', url: '/calculateGuestHikingRoute(latitudeStart=51.8123)' },
  ] });
  assert.deepEqual((await batch.json()).responses.map(({ status }) => status), [400, 400]);
  // What the V2 proxy logs when it cannot reach the V4 service.
  cds.log('cov2ap/hpm').error('[HPM] Error occurred while proxying request %s to %s [%s] (%s)',
    "localhost/odata/v2/api/calculateHikingRoute?latitudeStart='51.8123'",
    "http://localhost/odata/v4/api/calculateHikingRoute(latitudeStart='51.8123')", 'ECONNRESET', 'reference');
  await get('v4/public/Stampboxes?$top=1');

  const output = lines.join('\n');
  for (const kept of [/v4\/api\/calculateHikingRoute/, /\[HPM\] GET \/odata\/v2\/api\/calculateHikingRoute/,
    /POST \/odata\/v4\/public\/searchGuestHikingRoutes/, /is not a valid String/, /ECONNRESET/, /Stampboxes .*\$top/]) {
    assert.match(output, kept);
  }
  assert.doesNotMatch(output, /51\.8123/);
});

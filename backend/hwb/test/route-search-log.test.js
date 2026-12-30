const assert = require('node:assert/strict');
const { format } = require('node:util');
const { test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = { kind: 'mocked', users: { alice: { password: 'pass', roles: ['authenticated-user'] } } };
const lines = [];
const record = (...args) => lines.push(format(...args));
// Replaced before the start, so the server itself has to wrap them.
Object.assign(cds.log('odata'), { info: record, warn: record });
const server = cds.test('serve', 'all', '--in-memory');

test('the server log never contains the start of a route search', async () => {
  const authorization = `Basic ${Buffer.from('alice:pass').toString('base64')}`;
  const get = (path) => fetch(`${server.url}/odata/v4/${path}`, { headers: { authorization } });
  const post = (path, body) => fetch(`${server.url}/odata/v4/${path}`, {
    method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  // The former GET calls no longer exist.
  const former = encodeURIComponent("maxDuration=3600,latitudeStart='51.8123'");
  assert.equal((await get(`api/calculateHikingRoute(${former})`)).status, 404);
  assert.equal((await get(`public/calculateGuestHikingRoute(${former})`)).status, 404);
  assert.equal((await post('api/searchHikingRoutes', { latitudeStart: '51.8123' })).status, 400);
  assert.equal((await post('public/searchGuestHikingRoutes', { latitudeStart: 51.8123 })).status, 400);
  assert.equal((await post('public/searchGuestHikingRoutes', { latitudeStart: 51.8123, longitudeStart: 51.8123 })).status, 400);
  await get('public/Stampboxes?$top=1');

  const output = lines.join('\n');
  for (const kept of [/GET \/odata\/v4\/api\/calculateHikingRoute/, /404 - Invalid resource path/,
    /POST \/odata\/v4\/public\/searchGuestHikingRoutes/, /ASSERT_DATA_TYPE latitudeStart/, /Stampboxes .*\$top/]) {
    assert.match(output, kept);
  }
  assert.doesNotMatch(output, /51\.8123/);
});

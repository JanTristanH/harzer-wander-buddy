const assert = require('node:assert/strict');
const { test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = { kind: 'mocked' };
const server = cds.test('serve', 'all', '--in-memory');
const load = (path, options) => fetch(`${server.url}${path}`, { redirect: 'manual', ...options });

test('association files are public JSON without redirects', async () => {
  for (const path of ['/.well-known/apple-app-site-association', '/.well-known/assetlinks.json']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await load(path, { method });
      assert.equal(response.status, 200, `${method} ${path}`);
      assert.match(response.headers.get('content-type'), /^application\/json/);
    }
  }

  const apple = await (await load('/.well-known/apple-app-site-association')).json();
  // app/__tests__/auth-redirect.test.ts checks the same values in the app configuration.
  const appId = 'XP32Z8J2C3.de.nordpfadsolutions.harzerwanderbuddy';
  const [{ appIDs, components }] = apple.applinks.details;
  assert.deepEqual(appIDs, [appId]);
  assert.deepEqual(apple.webcredentials.apps, [appId]);
  assert.deepEqual(components, [{ '/': '/auth/callback' }]);

  const [{ relation, target }] = await (await load('/.well-known/assetlinks.json')).json();
  assert.deepEqual(relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(target.package_name, 'de.nordpfadsolutions.harzerwanderbuddy');
  assert.equal(target.sha256_cert_fingerprints.length, 3);
  for (const print of target.sha256_cert_fingerprints) assert.match(print, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});

test('the return address offers the app when the phone did not open it', async () => {
  const response = await load('/auth/callback?code=abc-123&next=https%3A%2F%2Fevil.example');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const html = await response.text();
  assert.match(html, /href="harzerwanderbuddyapp:\/\/auth\/callback\?code=abc-123"/);
  assert.doesNotMatch(html, /evil/);

  const failed = await (await load(`/auth/callback?error=access_denied&error_description=${encodeURIComponent('"><script>alert(1)</script>')}`)).text();
  assert.match(failed, /href="harzerwanderbuddyapp:\/\/auth\/callback\?error=access_denied&amp;/);
  assert.doesNotMatch(failed, /<script/);
});

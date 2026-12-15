const assert = require('node:assert/strict');
const { test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    reader: { password: 'pass', roles: ['authenticated-user'] },
    admin: { password: 'pass', roles: ['authenticated-user', 'admin'] },
  },
};
const server = cds.test('serve', 'all', '--in-memory');
const activePath = 'public/AppAnnouncements?$top=1&$filter=slot%20eq%20%27active%27';
const update = {
  title: 'Update verfügbar',
  message: 'Hol dir die aktuelle App-Version.',
  mode: 'required',
  platform: 'android',
  targetVersion: '1.10.0',
  storeUrl: 'https://play.google.com/store/apps/details?id=de.nordpfadsolutions.harzerwanderbuddy',
};

function request(path, { user, body, method = body ? 'POST' : 'GET' } = {}) {
  return fetch(`${server.url}/odata/v4/${path}`, {
    method,
    headers: {
      ...(user ? { authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

test('only admins can publish and withdraw, while guests read the active announcement', async () => {
  const missing = await request(activePath);
  assert.equal(missing.status, 200);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await missing.json()).value, []);

  const publishPath = 'api/publishAppAnnouncement';
  const withdrawPath = 'api/withdrawAppAnnouncement';
  assert.equal((await request(publishPath, { body: update })).status, 401);
  assert.equal((await request(publishPath, { user: 'reader', body: update })).status, 403);
  assert.equal((await request('public/AppAnnouncements', { body: update })).status, 405);

  for (const invalid of [
    { targetVersion: '1.10' },
    { storeUrl: '' },
    { storeUrl: 'https://play.google.com.example.org/store/apps/details?id=de.nordpfadsolutions.harzerwanderbuddy' },
    { storeUrl: 'https://apps.apple.com/de/app/id123456' },
    { storeUrl: 'https://play.google.com/store/apps/details?id=de.other.app' },
    { mode: 'forced' },
  ]) {
    const response = await request(publishPath, { user: 'admin', body: { ...update, ...invalid } });
    assert.equal(response.status, 400, JSON.stringify(invalid));
  }

  const published = await request(publishPath, { user: 'admin', body: update });
  assert.equal(published.status, 200);
  const { value: firstRevision } = await published.json();
  const active = await request(activePath);
  assert.equal(active.status, 200);
  assert.equal(active.headers.get('cache-control'), 'no-store');
  const [row] = (await active.json()).value;
  for (const [field, value] of Object.entries(update)) assert.equal(row[field], value);
  assert.equal(row.revision, firstRevision);
  assert.equal((await request(withdrawPath, { user: 'reader', body: { revision: firstRevision } })).status, 403);

  const both = await request(publishPath, {
    user: 'admin',
    body: { ...update, platform: 'both', storeUrl: 'https://apps.apple.com/de/app/harzer-wander-buddy/id123456' },
  });
  assert.equal(both.status, 200);
  const [bothPlatforms] = (await (await request(activePath)).json()).value;
  assert.equal(bothPlatforms.platform, 'both');

  const replacement = await request(publishPath, {
    user: 'admin',
    body: { ...update, mode: 'info', title: 'Wartungsarbeiten' },
  });
  assert.equal(replacement.status, 200);
  const { value: revision } = await replacement.json();
  assert.notEqual(revision, firstRevision);
  assert.equal((await request(withdrawPath, { user: 'admin', body: { revision: firstRevision } })).status, 409);

  const [info] = (await (await request(activePath)).json()).value;
  assert.equal(info.title, 'Wartungsarbeiten');
  assert.equal(info.platform, null);
  assert.equal(info.targetVersion, null);
  assert.equal(info.storeUrl, null);
  assert.equal((await request(withdrawPath, { user: 'admin', body: { revision } })).status, 204);
  assert.deepEqual((await (await request(activePath)).json()).value, []);
});

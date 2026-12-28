const assert = require('node:assert/strict');
const { test } = require('node:test');
const cds = require('@sap/cds/lib');

const { matchesVersionRange, parseVersionRange } = require('../srv/version-range');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    reader: { password: 'pass', roles: ['authenticated-user'] },
    admin: { password: 'pass', roles: ['authenticated-user', 'admin'] },
  },
};
const server = cds.test('serve', 'all', '--in-memory');
const prompt = {
  title: 'Neue Version verfügbar',
  message: 'Die neue Version bringt Offline-Karten.',
  imageUrl: 'https://example.org/update.png',
  actionUrl: 'https://play.google.com/store/apps/details?id=de.nordpfadsolutions.harzerwanderbuddy',
  actionLabel: 'Jetzt aktualisieren',
  platform: 'android',
  versionRange: '<1.10.0',
  mode: 'required',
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

test('version ranges cover exact versions, partial versions, comparators, hyphens and alternatives', () => {
  const cases = [
    ['<=2.10.x', '2.10.3', true],
    ['>2.10.x', '2.10.3', false],
    ['>2.10', '2.11.0', true],
    ['<=2', '2.11.0', true],
    ['<=2.10.0', '2.10.3', false],
    ['', '0.1.0', true],
    ['1.8.0', '1.8.0', true],
    ['1.8.0', '1.8.1', false],
    ['1.8', '1.8.7', true],
    ['1.8.x', '1.9.0', false],
    ['<1.10.0', '1.9.9', true],
    ['<1.10.0', '1.10.0', false],
    ['>= 1.2 < 1.5', '1.4.9', true],
    ['>=1.2.0 <1.5.0', '1.5.0', false],
    ['1.2.0 - 1.4.5', '1.4.5', true],
    ['1.2.0 - 1.4', '1.4.9', true],
    ['1.2.0 - 1.4', '1.5.0', false],
    ['1.0.0 || 2.x', '2.3.1', true],
    ['1.0.0, 1.1.0', '1.1.0', true],
    ['<2.0.0', null, false],
  ];
  for (const [range, version, expected] of cases) {
    assert.equal(matchesVersionRange(range, version), expected, `${range} / ${version}`);
  }
  for (const invalid of ['abc', '1.x.3', '<', '1.2.3.4', '||', '1.0 -', '>=x', 'x'.repeat(201)]) {
    assert.equal(parseVersionRange(invalid), null, invalid);
  }
});

test('only admins manage update prompts; the public list shows active prompts without author data', async () => {
  const savePath = 'api/saveAppUpdatePrompt';
  assert.equal((await request(savePath, { body: prompt })).status, 401);
  assert.equal((await request(savePath, { user: 'reader', body: prompt })).status, 403);
  assert.equal((await request('api/AppUpdatePrompts', { user: 'reader' })).status, 403);
  assert.equal((await request('public/AppUpdatePrompts', { body: prompt })).status, 405);

  for (const invalid of [
    { title: '' },
    { message: 'x'.repeat(1001) },
    { mode: 'forced' },
    { platform: 'web' },
    { actionUrl: 'http://example.org' },
    { actionUrl: 'javascript:alert(1)' },
    { imageUrl: 'http://example.org/a.png' },
    { versionRange: '1.x.3' },
    { actionLabel: 'x'.repeat(41) },
  ]) {
    const response = await request(savePath, { user: 'admin', body: { ...prompt, ...invalid } });
    assert.equal(response.status, 400, JSON.stringify(invalid));
  }

  const created = await request(savePath, { user: 'admin', body: prompt });
  assert.equal(created.status, 200);
  const { value: id } = await created.json();
  const optional = await request(savePath, {
    user: 'admin',
    body: { ...prompt, mode: 'optional', platform: 'all', versionRange: '', imageUrl: '', active: false },
  });
  const { value: inactiveId } = await optional.json();

  const publicList = await request('public/AppUpdatePrompts');
  assert.equal(publicList.status, 200);
  assert.equal(publicList.headers.get('cache-control'), 'no-store');
  const { value } = await publicList.json();
  assert.deepEqual(value.map(row => row.ID), [id]);
  assert.equal(value[0].versionRange, '<1.10.0');
  assert.equal(value[0].createdBy, undefined);
  assert.equal(value[0].modifiedBy, undefined);
  assert.ok(value[0].modifiedAt);

  const adminList = await (await request('api/AppUpdatePrompts', { user: 'admin' })).json();
  assert.equal(adminList.value.length, 2);
  assert.equal(adminList.value.find(row => row.ID === inactiveId).imageUrl, null);

  const edited = await request(savePath, { user: 'admin', body: { ...prompt, ID: id, mode: 'optional' } });
  assert.equal(edited.status, 200);
  const [after] = (await (await request('public/AppUpdatePrompts')).json()).value;
  assert.equal(after.mode, 'optional');
  assert.notEqual(after.modifiedAt, value[0].modifiedAt);

  assert.equal((await request('api/deleteAppUpdatePrompt', { user: 'reader', body: { ID: id } })).status, 403);
  assert.equal((await request('api/deleteAppUpdatePrompt', { user: 'admin', body: { ID: id } })).status, 204);
  assert.equal((await request('api/deleteAppUpdatePrompt', { user: 'admin', body: { ID: id } })).status, 404);
  assert.equal((await request(savePath, { user: 'admin', body: { ...prompt, ID: id } })).status, 404);
  assert.deepEqual((await (await request('public/AppUpdatePrompts')).json()).value, []);
});

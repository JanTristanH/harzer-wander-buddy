const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    reader: { password: 'pass', roles: ['authenticated-user'] },
    admin: { password: 'pass', roles: ['authenticated-user', 'admin'] },
  },
};
const server = cds.test('serve', 'all', '--in-memory');
const stampId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const url = name => `https://example.org/${name}.jpg`;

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
const patch = (body, user = 'admin', id = stampId) => request(`api/Stampboxes(${id})`, { user, body, method: 'PATCH' });
async function photos(service = 'public', id = stampId) {
  const response = await request(`${service}/StampPhotos?$filter=stamp_ID eq ${id}&$orderby=position`,
    service === 'api' ? { user: 'reader' } : {});
  assert.equal(response.status, 200);
  return (await response.json()).value;
}
const urls = rows => rows.map(row => row.url);
const stamp = () => cds.ql.SELECT.one.from('hwb.db.Stampboxes').where({ ID: stampId });

beforeEach(async () => {
  await cds.ql.DELETE.from('hwb.db.StampPhotos');
  await cds.ql.DELETE.from('hwb.db.Stampboxes');
  await cds.ql.INSERT.into('hwb.db.Stampboxes').entries(
    { ID: stampId, number: '1', name: 'Eins', heroImageUrl: url('title'), imageCaption: 'Titel' },
    { ID: otherId, number: '2', name: 'Zwei', heroImageUrl: url('other') },
  );
});

test('only admins write photos; guests and users read them', async () => {
  const body = { photos: [{ url: url('a') }] };
  assert.equal((await patch(body, null)).status, 401);
  assert.equal((await patch(body, 'reader')).status, 403);
  assert.deepEqual(await photos(), []);
  assert.equal((await patch(body)).status, 200);
  assert.deepEqual(urls(await photos('public')), [url('a')]);
  assert.deepEqual(urls(await photos('api')), [url('a')]);
  const [{ ID }] = await photos();

  // The entity itself is read-only, so validation and ordering cannot be bypassed.
  for (const [service, user] of [['api', 'admin'], ['api', 'reader'], ['public', undefined]]) {
    const row = { stamp_ID: stampId, position: 1, url: 'javascript:alert(1)' };
    for (const [path, method] of [['StampPhotos', 'POST'], [`StampPhotos(${ID})`, 'PATCH'], [`StampPhotos(${ID})`, 'DELETE']]) {
      const response = await request(`${service}/${path}`, { user, method, body: method === 'DELETE' ? undefined : row });
      assert.ok([403, 405].includes(response.status), `${service} ${user} ${method}: ${response.status}`);
    }
  }
  const nested = await request(`api/Stampboxes(${stampId})/photos`, { user: 'admin', body: { position: 9, url: 'x' } });
  assert.ok([403, 405].includes(nested.status), `nested: ${nested.status}`);
  assert.deepEqual(urls(await photos()), [url('a')]);
});

test('photos keep the sent order through add, edit, reorder, title change and removal', async () => {
  assert.equal((await patch({ photos: [{ url: url('a'), caption: ' Text A ' }, { url: url('b') }, { url: url('c') }] })).status, 200);
  const first = await photos();
  assert.deepEqual(first.map(row => [row.position, row.url, row.caption]),
    [[1, url('a'), 'Text A'], [2, url('b'), null], [3, url('c'), null]]);

  // c becomes the title, the old title moves to the end, a gets a new text, b is removed.
  assert.equal((await patch({
    heroImageUrl: url('c'), imageCaption: 'Text C',
    photos: [{ url: url('a'), caption: 'Neu' }, { url: url('title'), caption: 'Titel' }],
  })).status, 200);
  const second = await photos();
  assert.deepEqual(second.map(row => [row.position, row.url, row.caption]),
    [[1, url('a'), 'Neu'], [2, url('title'), 'Titel']]);
  assert.equal(second[0].ID, first[0].ID);
  const row = await stamp();
  assert.deepEqual([row.heroImageUrl, row.imageCaption], [url('c'), 'Text C']);

  const expanded = await request(`api/Stampboxes(${stampId})?$expand=photos($orderby=position)`, { user: 'reader' });
  assert.deepEqual(urls((await expanded.json()).photos), [url('a'), url('title')]);
});

test('older clients read and write the title without losing additional photos', async () => {
  await patch({ photos: [{ url: url('a') }] });
  const response = await patch({ name: 'Eins neu', heroImageUrl: '/legacy/path.jpg', imageCaption: 'Alt' });
  assert.equal(response.status, 200);
  assert.deepEqual(urls(await photos()), [url('a')]);
  const legacy = await (await request(`public/Stampboxes?$select=ID,heroImageUrl,imageCaption&$filter=ID eq ${stampId}`)).json();
  assert.equal(legacy.value[0].heroImageUrl, '/legacy/path.jpg');
  // A stored value outside today's rules stays editable together with new photos.
  assert.equal((await patch({ heroImageUrl: '/legacy/path.jpg', photos: [{ url: url('b') }] })).status, 200);
  assert.deepEqual(urls(await photos()), [url('b')]);
});

test('removing every photo also clears the legacy image fallback', async () => {
  await cds.ql.UPDATE('hwb.db.Stampboxes').set({ heroImageUrl: null, image: url('legacy') }).where({ ID: stampId });
  assert.equal((await patch({ photos: [{ url: url('a') }] })).status, 200);
  assert.equal((await stamp()).image, url('legacy'));
  assert.equal((await patch({ heroImageUrl: '', imageCaption: '', photos: [] })).status, 200);
  const row = await stamp();
  assert.deepEqual([row.heroImageUrl, row.image], [null, null]);
  assert.deepEqual(await photos(), []);
});

test('invalid photo lists are rejected as a whole', async () => {
  await patch({ photos: [{ url: url('keep') }] });
  const invalid = [
    { photos: null },
    { photos: {} },
    { photos: [{ url: '' }] },
    { photos: [{ caption: 'ohne URL' }] },
    { photos: [{ url: 'http://example.org/a.jpg' }] },
    { photos: [{ url: 'javascript:alert(1)' }] },
    { photos: [{ url: 'https://user:secret@example.org/a.jpg' }] },
    { photos: [{ url: 'https://example.org/a b.jpg' }] },
    { photos: [{ url: `https://example.org/odata/v2/api/Attachments/${otherId}/content` }] },
    { photos: [{ url: `https://example.org/${'x'.repeat(2048)}` }] },
    { photos: [{ url: url('a'), caption: 'x'.repeat(2049) }] },
    { photos: [{ url: url('a') }, { url: url('a') }] },
    { photos: [{ url: url('title') }] },
    { heroImageUrl: '', photos: [{ url: url('a') }] },
    { heroImageUrl: 'javascript:alert(1)', photos: [] },
    { photos: Array.from({ length: 20 }, (_, index) => ({ url: url(index) })) },
  ];
  for (const body of invalid) {
    const response = await patch({ name: 'Darf nicht gespeichert werden', ...body });
    assert.equal(response.status, 400, JSON.stringify(body).slice(0, 120));
  }
  assert.deepEqual(urls(await photos()), [url('keep')]);
  assert.deepEqual([(await stamp()).name, (await stamp()).heroImageUrl], ['Eins', url('title')]);
});

test('photos belong to one stamp: create, shared URLs and delete', async () => {
  const created = await request('api/Stampboxes', { user: 'admin', body: {
    name: 'Neu', latitude: 51.8, longitude: 10.6, heroImageUrl: url('n0'), photos: [{ url: url('n1') }, { url: url('n2') }],
  } });
  assert.equal(created.status, 201);
  const { ID } = await created.json();
  assert.deepEqual(urls(await photos('public', ID)), [url('n1'), url('n2')]);

  await patch({ photos: [{ url: url('a') }] });
  await patch({ photos: [{ url: url('a') }] }, 'admin', otherId); // the same URL may be used elsewhere
  assert.equal((await request(`api/Stampboxes(${stampId})`, { user: 'admin', method: 'DELETE' })).status, 204);
  assert.deepEqual(await photos(), []);
  assert.deepEqual(urls(await photos('public', otherId)), [url('a')]);
});

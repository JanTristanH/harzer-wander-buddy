import { createStampings } from '@/lib/api';

jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test' } }));

function respond(body: unknown) {
  global.fetch = jest.fn(async () => ({
    ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body),
  })) as unknown as typeof fetch;
  return global.fetch as jest.Mock;
}

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

test('sends all stamps as one atomic OData $batch', async () => {
  const fetchMock = respond({ responses: [{ id: '0', status: 201 }, { id: '1', status: 201 }] });
  await createStampings('token', ['a', 'b']);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://example.test/odata/v4/api/$batch');
  expect(JSON.parse(init.body).requests).toEqual(['a', 'b'].map((ID, i) => ({
    id: String(i), atomicityGroup: 'stamps', method: 'POST', url: 'Stampings',
    headers: { 'content-type': 'application/json' }, body: { stamp: { ID } },
  })));
});

test('rejects when a part of the batch failed', async () => {
  respond({ responses: [{ id: '0', status: 404, body: { error: { message: 'missing' } } }] });
  await expect(createStampings('token', ['a', 'b'])).rejects.toMatchObject({ status: 404 });
});

test('sends nothing without stamps', async () => {
  const fetchMock = respond({});
  await createStampings('token', []);
  expect(fetchMock).not.toHaveBeenCalled();
});

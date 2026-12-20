import { fetchOwnStampings } from '@/lib/api';

jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test' } }));

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

const ids = Array.from({ length: 21 }, (_, i) => `44444444-4444-4444-8444-${String(i).padStart(12, '0')}`);
const owner = "O'Neil+test&more";
const page = (value: unknown[]) => ({ ok: true, status: 200, json: async () => ({ value }) });

it('groups own visits in selection order across pages and bounded stamp filters', async () => {
  const full = Array.from({ length: 200 }, (_, i) => ({ ID: String(i), stamp_ID: ids[1], createdBy: owner }));
  const read = jest.fn()
    .mockResolvedValueOnce(page(full))
    .mockResolvedValueOnce(page([
      { ID: 'another', stamp_ID: ids[1], createdBy: owner },
      { ID: 'first', stamp_ID: ids[0], createdBy: owner },
      { ID: 'foreign', stamp_ID: ids[0], createdBy: 'friend' },
    ]))
    .mockResolvedValueOnce(page([{ ID: 'last', stamp_ID: ids[20], createdBy: owner }]));
  global.fetch = read;
  const visits = await fetchOwnStampings('token', [...ids, ids[0]], owner);
  expect([...visits.keys()]).toEqual(ids);
  expect(visits.get(ids[0])).toEqual(['first']);
  expect(visits.get(ids[1])).toEqual([...full.map(row => row.ID), 'another']);
  expect(visits.get(ids[2])).toEqual([]);
  expect(visits.get(ids[20])).toEqual(['last']);

  expect(read).toHaveBeenCalledTimes(3);
  read.mock.calls.forEach(([url], i) => {
    expect(url.length).toBeLessThan(2048);
    const params = new URL(url).searchParams;
    const chunk = i === 2 ? ids.slice(20) : ids.slice(0, 20);
    expect(params.get('$filter')).toBe(`createdBy eq 'O''Neil+test&more' and (${chunk.map(id => 'stamp_ID eq ' + id).join(' or ')})`);
    expect(params.get('$orderby')).toBe('ID asc');
    expect(params.get('$skip')).toBe(i === 1 ? '200' : '0');
    expect(params.get('$top')).toBe('200');
  });
});

it('rejects the entire selection on a later unauthorized read', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(page([{ ID: 'first', stamp_ID: ids[0], createdBy: owner }]))
    .mockResolvedValueOnce({ status: 401 });
  await expect(fetchOwnStampings('token', ids, owner)).rejects.toMatchObject({ name: 'UnauthorizedError' });
});

import { createTour, fetchTourPath, fetchTourPaths, fetchTransientTourByIdListTravelTimes, updateTourByPOIList } from '@/lib/api';
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test' } }));

const positionString = '10.6;51.7;0;10.61;51.72;0;10.62;51.71;0';
const path = [{ tour_ID: 'tour', travelTime_ID: 'leg', rank: 1, travelTime: { ID: 'leg', positionString, travelMode: 'drive' } }];
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
function respond(body: unknown) {
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => body })) as unknown as typeof fetch;
}

it('retains service geometry when loading a saved tour with expanded travel times', async () => {
  respond({ value: path });
  const result = await fetchTourPath('token', 'tour');
  expect(result[0].travelTime?.positionString).toBe(positionString);
  expect(result[0].travelTime?.travelMode).toBe('drive');
  expect(decodeURIComponent(String((global.fetch as jest.Mock).mock.calls[0][0]))).toContain('$expand=travelTime');
});

it('retains service geometry for transient tours', async () => {
  respond({ value: JSON.stringify({ id: 'tour', path }) });
  const result = await fetchTransientTourByIdListTravelTimes('token', 'leg');
  expect(result.path[0].travelTime?.positionString).toBe(positionString);
  expect(result.path[0].travelTime?.travelMode).toBe('drive');
});

it('retains recalculated geometry after editing tour stops', async () => {
  respond({ value: JSON.stringify({ ID: 'tour', path }) });
  const result = await updateTourByPOIList('token', { TourID: 'tour', POIList: 'a;b' });
  expect(result.path[0].travelTime?.positionString).toBe(positionString);
  expect(result.path[0].travelTime?.travelMode).toBe('drive');
});

it('uses the link ID when the structured update response omits the nested ID', async () => {
  respond({ ID: 'tour', path: [{ ...path[0], travelTime: { positionString, fromPoi: 'a', toPoi: 'b', travelMode: 'walk' } }] });
  const result = await updateTourByPOIList('token', { TourID: 'tour', POIList: 'a;b' });
  expect(result.path[0].travelTime).toEqual(expect.objectContaining({ ID: 'leg', positionString, fromPoi: 'a', toPoi: 'b' }));
});

it('rejects a failed path read instead of replacing an offline route with an empty path', async () => {
  global.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
  await expect(fetchTourPath('token', 'tour')).rejects.toThrow('Network request failed');
});

it('allows a successful empty path response', async () => {
  respond({ value: [] });
  await expect(fetchTourPath('token', 'tour')).resolves.toEqual([]);
});

describe('several tour paths in one request', () => {
  it('returns every tour in rank order, also without segments', async () => {
    respond({ value: [
      { tour_ID: 'b', travelTime_ID: 'b1', rank: 512 }, { tour_ID: 'a', travelTime_ID: 'a2', rank: 1024 },
      { tour_ID: 'a', travelTime_ID: 'a1', rank: 512 },
    ] });
    const answer = global.fetch;
    global.fetch = jest.fn(async (url: unknown) => String(url).includes('/TourSingleStops')
      ? { ok: true, status: 200, json: async () => ({ value: [] }) } : answer(url as string)) as unknown as typeof fetch;
    const paths = await fetchTourPaths('token', ['a', 'b', 'empty']);
    expect([...paths].map(([id, entries]) => [id, entries.map(entry => entry.travelTime_ID)]))
      .toEqual([['a', ['a1', 'a2']], ['b', ['b1']], ['empty', []]]);
    const url = new URL(String((global.fetch as jest.Mock).mock.calls[0][0]));
    expect(url.searchParams.get('$filter')).toBe('tour_ID in (a,b,empty)');
  });

  it('rejects a response at the row limit instead of returning incomplete paths', async () => {
    respond({ value: Array.from({ length: 1000 }, (_, rank) => ({ tour_ID: 'a', travelTime_ID: `leg-${rank}`, rank })) });
    await expect(fetchTourPaths('token', ['a', 'b'])).rejects.toMatchObject({ name: 'TruncatedResponseError' });
  });
});

describe('list image after saving a tour', () => {
  const imageUrl = 'https://example.test/tour-preview/tour.webp';
  const save = {
    create: () => createTour('token', { name: 'Tour', idListTravelTimes: 'leg' }),
    update: () => updateTourByPOIList('token', { TourID: 'tour', POIList: 'a;b' }),
  };

  function respondToSave(idListTravelTimes: string, image: () => Promise<unknown>) {
    const fetchMock = jest.fn(async (url: unknown) => String(url).includes('/tour-preview/')
      ? await image()
      : Promise.resolve({ ok: true, status: 200, json: async () => ({ ID: 'tour', idListTravelTimes, path }) }));
    global.fetch = fetchMock as unknown as typeof fetch;
    return () => fetchMock.mock.calls.map(([url]) => String(url));
  }

  it.each(['create', 'update'] as const)('starts rendering on %s without waiting for it', async (kind) => {
    const urls = respondToSave('leg', () => new Promise(() => {}));
    await expect(save[kind]()).resolves.toMatchObject({ ID: 'tour' });
    expect(urls().filter((url) => url === imageUrl)).toHaveLength(1);
    expect(global.fetch).toHaveBeenCalledWith(imageUrl, expect.objectContaining({ cache: 'no-store' }));
  });

  it('keeps the save successful when the image request fails', async () => {
    respondToSave('leg', () => Promise.reject(new TypeError('Network request failed')));
    await expect(save.update()).resolves.toMatchObject({ ID: 'tour' });
  });

  it('requests no image for a new tour without a route', async () => {
    const urls = respondToSave('', () => Promise.resolve({ ok: false, status: 404 }));
    await save.create();
    expect(urls()).not.toContain(imageUrl);
  });
});

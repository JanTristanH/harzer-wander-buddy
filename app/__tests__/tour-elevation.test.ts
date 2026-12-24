import { calculateHikingRoute, fetchTourById, fetchTours, updateTourByPOIList } from '@/lib/api';
import { formatTourElevation, isTourElevationIncomplete } from '@/lib/tour-elevation';

jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test' } }));

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

const response = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

const leg = (rank: number, elevationGain: number | null, elevationLoss: number | null, travelMode = 'walk') => ({
  tour_ID: 'tour', travelTime_ID: `leg-${rank}`, rank,
  travelTime: { ID: `leg-${rank}`, distanceMeters: 500, durationSeconds: 600, travelMode, elevationGain, elevationLoss },
});

it.each([
  ['complete', { totalElevationGain: 320.4, totalElevationLoss: 300 }, '↑320 m • ↓300 m'],
  ['partly unknown', { totalElevationGain: 320.4, totalElevationLoss: 300, elevationIncomplete: true }, 'mind. ↑320 m • ↓300 m'],
  ['measured 0 m', { totalElevationGain: 0, totalElevationLoss: 0, elevationIncomplete: false }, '↑0 m • ↓0 m'],
  ['unknown', { totalElevationGain: null, totalElevationLoss: null, elevationIncomplete: true }, null],
  ['unknown, stored as 0 by an older backend', { totalElevationGain: 0, totalElevationLoss: 0, elevationIncomplete: true }, null],
  ['missing', {}, null],
])('formats %s tour elevation', (_name, tour, expected) => {
  expect(formatTourElevation(tour)).toBe(expected);
});

it('recognizes incomplete totals from the path, without counting drives', () => {
  const totals = { totalElevationGain: 100, totalElevationLoss: 80 };
  expect(isTourElevationIncomplete(totals, [leg(1, 100.9, 80.9), leg(2, null, null, 'drive')])).toBe(false);
  expect(isTourElevationIncomplete(totals, [leg(1, 100, 80), leg(2, null, null)])).toBe(true);
  // The second leg got its elevation after the tour was saved.
  expect(isTourElevationIncomplete(totals, [leg(1, 100, 80), leg(2, 50, 40)])).toBe(true);
});

it('marks recalculated and suggested tours even when the backend only sends the path', async () => {
  const totals = { totalElevationGain: 100, totalElevationLoss: 80, path: [leg(1, 100, 80), leg(2, null, null)] };
  global.fetch = jest.fn(async () => response(200, { ID: 'tour', ...totals })) as unknown as typeof fetch;
  expect(await updateTourByPOIList('token', { TourID: 'tour', POIList: 'a;b;a' }))
    .toMatchObject({ totalElevationGain: 100, elevationIncomplete: true });

  global.fetch = jest.fn(async () => response(200, { results: [{ id: 'route', ...totals }] })) as unknown as typeof fetch;
  const { results } = await calculateHikingRoute('token', {} as Parameters<typeof calculateHikingRoute>[1]);
  expect(results[0]).toMatchObject({ totalElevationGain: 100, elevationIncomplete: true });
});

describe('loading tours', () => {
  const row = { ID: 'tour', name: 'Runde', totalElevationGain: 320, totalElevationLoss: 300 };

  it('takes the flag from the backend', async () => {
    global.fetch = jest.fn(async () => response(200, { value: [{ ...row, elevationIncomplete: true }] })) as unknown as typeof fetch;
    expect((await fetchTours('token'))[0].elevationIncomplete).toBe(true);
    expect((await fetchTourById('token', 'tour')).elevationIncomplete).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('still loads from an older backend that rejects the unknown field', async () => {
    global.fetch = jest.fn(async (url: unknown) => String(url).includes('elevationIncomplete')
      ? response(400, { error: { message: 'Property "elevationIncomplete" does not exist' } })
      : response(200, { value: [row] })) as unknown as typeof fetch;
    const [tour] = await fetchTours('token');
    expect(tour).toMatchObject({ totalElevationGain: 320, totalElevationLoss: 300 });
    expect(tour.elevationIncomplete).toBeUndefined();
    expect((await fetchTourById('token', 'tour')).totalElevationGain).toBe(320);
  });

  it('does not repeat a request that failed for another reason', async () => {
    global.fetch = jest.fn(async () => response(503, {})) as unknown as typeof fetch;
    await expect(fetchTours('token')).rejects.toThrow();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

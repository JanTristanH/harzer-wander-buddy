import { fetchTourPath, fetchTourPaths, updateTourByPOIList } from '@/lib/api';
import { canSwapStops, removeStopAt, replaceStart, splitStartPin, startPinCoordinate, startPinId } from '@/lib/start-pin';
import { routeStopAccessibilityLabel, routeStopEntries } from '@/lib/tour-automation';
import { buildTourRouteSegments, derivePoiSequence } from '@/lib/tour-route';
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test' } }));

const pin = startPinId({ latitude: 51.801234, longitude: 10.6 });
const isParking = (id: string) => id.startsWith('p') && !id.startsWith('pin:');

it('keeps about one metre of the position', () => {
  expect(pin).toBe('pin:51.80123,10.60000');
  expect(startPinCoordinate(pin)).toEqual({ latitude: 51.80123, longitude: 10.6 });
  expect(startPinCoordinate('a')).toBeNull();
});

it.each([
  [[], [pin]],
  [['a', 'b'], [pin, 'a', 'b']],
  [['p1', 'a'], [pin, 'a']],
  [['p1', 'a', 'p1'], [pin, 'a', pin]],
  [['a', 'b', 'a'], [pin, 'a', 'b', pin]],
  [['pin:1,1', 'a', 'pin:1,1'], [pin, 'a', pin]],
])('makes the pin the start of %j', (stops, expected) => {
  expect(replaceStart(stops, pin, isParking)).toEqual(expected);
});

it('replaces a pin by a place without visiting it twice', () => {
  expect(replaceStart([pin, 'a', 'b'], 'a', isParking)).toEqual(['a', 'b']);
  expect(replaceStart([pin, 'a', pin], 'p1', isParking)).toEqual(['p1', 'a', 'p1']);
});

it('removes and moves stops around the pin', () => {
  expect(removeStopAt([pin, 'a', pin], 0)).toEqual(['a']);
  expect(removeStopAt([pin, 'a', pin], 1)).toEqual([pin]);
  expect(removeStopAt([pin, 'a', pin], 2)).toEqual([pin, 'a']);
  expect(canSwapStops([pin, 'a', 'b', pin], 1, 2)).toBe(true);
  expect(canSwapStops([pin, 'a', 'b', pin], 1, 0)).toBe(false);
  expect(canSwapStops([pin, 'a', 'b', pin], 2, 3)).toBe(false);
  expect(splitStartPin(['a', 'b'])).toEqual({ stopIds: ['a', 'b'], start: null });
});

describe('with the server', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });
  const positionString = '10.6;51.80123;0;10.61;51.81;0';
  const leg = (rank: number, fromPoi: string, toPoi: string) => ({ tour_ID: 'tour', travelTime_ID: `${rank}`, rank,
    travelTime: { ID: `${rank}`, fromPoi, toPoi, positionString, travelMode: 'walk', distanceMeters: 1000, durationSeconds: 900 } });
  const own = [leg(0, 'tour', 'a'), leg(32767, 'b', 'tour')];

  it('joins the private walks to the stored path, for one and for several tours', async () => {
    global.fetch = jest.fn(async (url: unknown) => ({ ok: true, status: 200, json: async () => ({
      value: String(url).includes('/TourStarts')
        ? [{ tour_ID: 'tour', latitude: 51.80123, longitude: 10.6, legs: JSON.stringify(own) }] : [leg(512, 'a', 'b')],
    }) })) as unknown as typeof fetch;
    const path = await fetchTourPath('token', 'tour');
    expect(derivePoiSequence(path)).toEqual([pin, 'a', 'b', pin]);
    expect(buildTourRouteSegments(path, [pin, 'a', 'b', pin])).toHaveLength(3);
    expect((await fetchTourPaths('token', ['tour'])).get('tour')).toEqual(path);
    for (const [url] of (global.fetch as jest.Mock).mock.calls) expect(String(url)).not.toContain('51.8');

    const [start] = routeStopEntries({ path } as never, []);
    expect(start.point).toMatchObject({ name: 'Stecknadel', latitude: 51.80123, longitude: 10.6 });
    expect(routeStopAccessibilityLabel(start, 0, 4, null)).toBe('Start A: Stecknadel, Startpunkt');
  });

  it('shows others the single stop of a tour from a start', async () => {
    global.fetch = jest.fn(async (url: unknown) => ({ ok: true, status: 200, json: async () => ({
      value: String(url).includes('/TourSingleStops') ? [{ tour_ID: 'tour', onlyStop: 'a' }] : [],
    }) })) as unknown as typeof fetch;
    const path = await fetchTourPath('token', 'tour');
    const stops = routeStopEntries({ path } as never, [{ ID: 'a', name: 'Brocken', poiType: 'stamp' }] as never);
    expect(stops).toEqual([expect.objectContaining({ isStart: true, leg: null, point: expect.objectContaining({ ID: 'a' }) })]);
    expect((await fetchTourPaths('token', ['tour'])).get('tour')).toEqual(path);
  });

  it('sends the start in the body only and names it again in the answer', async () => {
    const fetchMock = jest.fn(async (_url: unknown, _init?: RequestInit) => ({ ok: true, status: 200, json: async () => ({ ID: 'tour', path: own }) }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const saved = await updateTourByPOIList('token', { TourID: 'tour', POIList: [pin, 'a', 'b', pin].join(';') });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain('51.8');
    expect(JSON.parse(String(init?.body))).toEqual({ TourID: 'tour', POIList: 'a;b', latitudeStart: 51.80123, longitudeStart: 10.6, returnToStart: true });
    expect(saved.path.map(({ travelTime }) => [travelTime?.fromPoi, travelTime?.toPoi])).toEqual([[pin, 'a'], ['b', pin]]);
    expect(saved.distance).toBe(2000);
  });
});

import { calculateGuestHikingRoute, calculateHikingRoute, type HikingRouteParameters } from '@/lib/api';
jest.mock('@/lib/config', () => ({
  appConfig: { backendUrl: 'https://example.test' },
}));

const parameters: HikingRouteParameters = {
  maxDepth: 16,
  maxDuration: 7200,
  maxDistance: 20000,
  minStampCount: 1,
  allowDriveInRoute: false,
  latitudeStart: '51.8',
  longitudeStart: '10.6',
  groupMode: 'missing_all',
  groupFilterStampings: "friend'with#space",
  ensureResult: true,
};

test('retains ranked geometry and group metrics', async () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      searchLimited: true,
      startParkingDistance: '166521.4',
      relaxation: {
        stage: 4,
        reasons: ['moreParking', 'fartherStart', 'longerDuration', 'madeUpReason'],
        maxDuration: '10800',
        minStampCount: '1',
        startDistanceMeters: '45000.6',
      },
      results: [
        {
          id: 'edge-1;edge-2',
          idListTravelTimes: 'edge-1;edge-2',
          previewSvg: '<svg/>',
          stampCount: 3,
          matchingStampCount: 2,
          newStampCountForUser: 2,
          distance: '1200',
          duration: '3600',
          groupSize: 2,
          AverageGroupStampings: 0.5,
          totalElevationGain: 60,
          totalElevationLoss: 60,
          path: [
            {
              travelTime_ID: 'edge-1',
              rank: 512,
              travelTime: {
                ID: 'edge-1',
                fromPoi: 'parking',
                toPoi: 'stamp',
                durationSeconds: '3600',
                distanceMeters: '1200',
                positionString: '10;51;0;11;52;0;',
                travelMode: 'walk',
              },
            },
          ],
        },
      ],
    }),
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
  try {
    const response = await calculateHikingRoute('token', parameters);
    expect(response.searchLimited).toBe(true);
    expect(response.startParkingDistance).toBe(166521);
    expect(response.relaxation).toEqual({
      stage: 4,
      reasons: ['moreParking', 'fartherStart', 'longerDuration'],
      maxDuration: 10800,
      minStampCount: 1,
      startDistanceMeters: 45001,
    });
    expect(response.results[0]).toMatchObject({
      id: 'edge-1;edge-2',
      matchingStampCount: 2,
      averageGroupStampings: 0.5,
      previewSvg: '<svg/>',
      groupSize: 2,
      path: [
        {
          travelTime_ID: 'edge-1',
          rank: 512,
          travelTime: {
            durationSeconds: 3600,
            positionString: '10;51;0;11;52;0;',
          },
        },
      ],
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test('a response without a relaxation reports none', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      results: [],
      searchLimited: false,
      startParkingDistance: null,
    }),
  })) as unknown as typeof fetch;
  try {
    const response = await calculateHikingRoute('token', {
      ...parameters,
      ensureResult: false,
    });
    expect(response.relaxation).toBeNull();
  } finally {
    global.fetch = originalFetch;
  }
});

describe.each([
  ['signed in', 'api/searchHikingRoutes', 'api/calculateHikingRoute(',
    () => calculateHikingRoute('token', parameters)],
  ['as a guest', 'public/searchGuestHikingRoutes', 'public/calculateGuestHikingRoute(',
    () => calculateGuestHikingRoute({ maxDuration: 7200, maxDistance: 20000, minStampCount: 1, latitudeStart: '51.8', longitudeStart: '10.6' })],
])('searching %s', (_name, action, legacyFunction, search) => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });
  const respond = (...statuses: number[]) => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => {
      const status = statuses.shift() ?? 200;
      return { ok: status < 400, status, json: async () => ({ results: [], searchLimited: true }), text: async () => '' };
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  };

  test('keeps the start out of the URL', async () => {
    const fetchMock = respond(200);
    expect((await search()).searchLimited).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://example.test/odata/v4/${action}`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(init?.body))).toMatchObject({ latitudeStart: '51.8', longitudeStart: '10.6' });
  });

  test('uses the former function on a backend without the action', async () => {
    const fetchMock = respond(404, 200);
    expect((await search()).searchLimited).toBe(true);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toContain(`/odata/v4/${legacyFunction}`);
    expect(decodeURIComponent(url)).toContain("latitudeStart='51.8'");
    expect(init?.method).toBeUndefined();
  });

  test.each([400, 401, 429, 500])('does not repeat a search answered with %d', async (status) => {
    const fetchMock = respond(status);
    await expect(search()).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

test('the former function call escapes text and keeps booleans unquoted', async () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn(async (url: string) => url.includes('searchHikingRoutes')
    ? { ok: false, status: 404, text: async () => '' }
    : { ok: true, status: 200, json: async () => ({ results: [] }) });
  global.fetch = fetchMock as unknown as typeof fetch;
  try {
    await calculateHikingRoute('token', parameters);
    const { hash, pathname } = new URL(fetchMock.mock.calls[1][0]);
    expect(hash).toBe('');
    expect(decodeURIComponent(pathname)).toContain("groupFilterStampings='friend''with#space'");
    expect(decodeURIComponent(pathname)).toContain('ensureResult=true');
  } finally {
    global.fetch = originalFetch;
  }
});

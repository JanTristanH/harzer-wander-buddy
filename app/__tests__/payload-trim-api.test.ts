import { QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  buildPointsOfInterestFromCatalog,
  fetchLatestVisitedStamp,
  fetchParkingDetail,
  fetchParkingSpots,
  fetchProfileOverview,
  fetchPublicMapData,
  fetchPublicStampDetail,
  fetchPublicStampboxes,
  fetchRouteToStampFromPosition,
  fetchStampDetail,
  fetchStampboxes,
  fetchTourById,
  fetchTourPath,
  fetchTours,
  fetchUserProfileOverview,
  type FriendsOverviewData,
  type Stampbox,
} from '@/lib/api';
import {
  fetchSharedInactiveStampPois,
  fetchSharedParkingSpots,
  fetchSharedStampsOverview,
  invalidateParkingCatalogQueries,
  invalidateStampCatalogQueries,
  queryKeys,
} from '@/lib/queries';

jest.mock('@/lib/config', () => ({
  appConfig: {
    backendUrl: 'https://example.test',
  },
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn(async () => body),
    text: jest.fn(async () => JSON.stringify(body)),
  } as unknown as Response;
}

describe('OData payload trimming', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('gives up on a read that never answers', async () => {
    jest.useFakeTimers();
    try {
      global.fetch = jest.fn((_url, init) => new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
      })) as typeof fetch;
      const result = expect(fetchParkingSpots('access-token')).rejects.toThrow('Verbindung ist zu langsam');
      await jest.advanceTimersByTimeAsync(45_000);
      await result;
    } finally {
      jest.useRealTimers();
    }
  });

  it('derives no walking time or elevation from a straight line the backend reports', async () => {
    const known = { distanceMeters: 3892, durationSeconds: 3503, elevationGainMeters: 120, elevationLossMeters: 40 };
    const target = { stampId: 'torfhaus', latitude: 51.8, longitude: 10.5 };
    const load = (body: object) => {
      global.fetch = jest.fn(async () => jsonResponse(body)) as typeof fetch;
      return fetchRouteToStampFromPosition('access-token', target);
    };

    expect(await load({ ...known, isStraightLine: true })).toEqual({
      distanceMeters: 3892, durationSeconds: null, elevationGainMeters: null, elevationLossMeters: null, isStraightLine: true,
    });
    expect(await load({ ...known, isStraightLine: false })).toEqual({ ...known, isStraightLine: false });
    // Backends released before the field do not send it.
    expect(await load(known)).toEqual(known);
  });

  it('keeps unknown elevation of a walking route apart from a measured 0 m', async () => {
    const load = (elevation: object) => {
      global.fetch = jest.fn(async () =>
        jsonResponse({ distanceMeters: 5400, durationSeconds: 4860, ...elevation, isStraightLine: false })) as typeof fetch;
      return fetchRouteToStampFromPosition('access-token', { stampId: 'torfhaus', latitude: 51.8, longitude: 10.5 });
    };
    const unknown = {
      distanceMeters: 5400, durationSeconds: 4860, elevationGainMeters: null, elevationLossMeters: null, isStraightLine: false,
    };

    expect(await load({ elevationGainMeters: null, elevationLossMeters: null })).toEqual(unknown);
    expect(await load({})).toEqual(unknown);
    expect(await load({ elevationGainMeters: 0, elevationLossMeters: 0 }))
      .toEqual({ ...unknown, elevationGainMeters: 0, elevationLossMeters: 0 });
  });

  it('selects only needed Tour2TravelTime and travelTime fields in fetchTourPath', async () => {
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ value: [] })
    );
    global.fetch = fetchMock as typeof fetch;

    await fetchTourPath('access-token', '11111111-1111-1111-1111-111111111111');

    expect(fetchMock.mock.calls.slice(1).map(([url]) => new URL(String(url)).pathname))
      .toEqual(['/odata/v4/api/TourStarts', '/odata/v4/api/TourSingleStops']);
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/odata/v4/api/Tour2TravelTime');
    expect(url.searchParams.get('$select')).toBe('tour_ID,travelTime_ID,rank');
    expect(url.searchParams.get('$expand')).toBe(
      'travelTime($select=ID,positionString,fromPoi,toPoi,durationSeconds,distanceMeters,travelMode,elevationGain,elevationLoss,source)'
    );
  });

  it('trims creator expand in fetchTours and fetchTourById to name and picture', async () => {
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse({
          value: [{ ID: 'tour-1', name: 'Brockenrunde', creator: { name: 'Alice', picture: ' /alice.jpg ' } }],
        })
    );
    global.fetch = fetchMock as typeof fetch;

    const tours = await fetchTours('access-token');
    const tour = await fetchTourById('access-token', 'tour-1');

    expect(tours[0]?.createdByName).toBe('Alice');
    expect(tour.createdByName).toBe('Alice');
    expect(tours[0]?.createdByPicture).toBe('/alice.jpg');
    expect(tour.createdByPicture).toBe('/alice.jpg');

    for (const call of fetchMock.mock.calls) {
      const url = new URL(String(call[0]));
      expect(url.searchParams.get('$expand')).toBe('creator($select=name,picture)');
    }
  });

  it('loads all pages of tours and drops rows repeated by a shifted page', async () => {
    const rows = Array.from({ length: 260 }, (_, index) => ({ ID: `tour-${index}`, name: `Tour ${index}` }));
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const skip = Number(new URL(String(input)).searchParams.get('$skip') ?? 0);
      return jsonResponse({ value: skip ? rows.slice(skip - 1) : rows.slice(0, 250) });
    });
    global.fetch = fetchMock as typeof fetch;

    const tours = await fetchTours('access-token', ['alice', 'bob']);

    expect(tours.map((tour) => tour.ID)).toEqual(rows.map((row) => row.ID));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const second = new URL(String(fetchMock.mock.calls[1]?.[0])).searchParams;
    expect(second.get('$skip')).toBe('250');
    expect(second.get('$orderby')).toBe('createdAt desc,ID asc');
    expect(second.get('$filter')).toContain('groupFilterStampings');
  });

  it('trims stamp expand in fetchLatestVisitedStamp to ID,number,name', async () => {
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse({
          value: [
            {
              ID: 'visit-1',
              visitedAt: '2026-06-01T10:00:00Z',
              stamp_ID: 'stamp-1',
              stamp: { ID: 'stamp-1', number: '009', name: 'Brockenhaus' },
            },
          ],
        })
    );
    global.fetch = fetchMock as typeof fetch;

    const latest = await fetchLatestVisitedStamp('access-token', 'alice');
    expect(latest).toEqual({
      stampId: 'stamp-1',
      stampNumber: '009',
      stampName: 'Brockenhaus',
      visitedAt: '2026-06-01T10:00:00Z',
    });

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.searchParams.get('$expand')).toBe('stamp($select=ID,number,name)');
  });

  it('trims neighborStamp expand in fetchStampDetail and fetchParkingDetail to 7 used fields', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestedUrls.push(url);
      if (url.pathname.endsWith('/Stampboxes')) {
        return jsonResponse({ value: [{ ID: 'stamp-1', number: '001', name: 'Brocken' }] });
      }
      if (url.pathname.endsWith('/ParkingSpots')) {
        return jsonResponse({ value: [{ ID: 'parking-1', name: 'Torfhaus' }] });
      }
      if (url.pathname.includes('/ParkingSpots(')) {
        return jsonResponse({ ID: 'parking-1', name: 'Torfhaus' });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    await fetchStampDetail('access-token', 'stamp-1', 'alice');
    await fetchParkingDetail('access-token', 'parking-1');

    const neighborStampUrl = requestedUrls.find((url) =>
      url.pathname.endsWith('/NeighborsStampStamp')
    );
    const neighborParkingStampUrl = requestedUrls.find((url) =>
      url.pathname.endsWith('/NeighborsParkingStamp')
    );

    const expectedExpand =
      'neighborStamp($select=ID,number,name,heroImageUrl,image,imageCaption,activeNotices)';
    expect(neighborStampUrl?.searchParams.get('$expand')).toBe(expectedExpand);
    expect(neighborParkingStampUrl?.searchParams.get('$expand')).toBe(expectedExpand);
  });

  it('marks neighbors without a walking route as straight line and derives no walking time for them', async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input));
      if (pathname.endsWith('/Stampboxes')) return jsonResponse({ value: [{ ID: 'stamp-1', name: 'Brocken' }] });
      if (pathname.endsWith('/ParkingSpots')) return jsonResponse({ value: [{ ID: 'parking-1', name: 'Torfhaus' }] });
      if (/\/Neighbors(Stamp|Parking)Parking$/.test(pathname)) {
        return jsonResponse({ value: ['routed', 'unrouted'].map((id) => (
          { ID: 'origin', NeighborsID: id, distanceKm: 3.9, neighborParking: { ID: id, name: id } }
        )) });
      }
      if (pathname.endsWith('/TravelTimes')) {
        return jsonResponse({ value: [{ toPoi: 'routed', distanceMeters: 5400, durationSeconds: 4860, travelMode: 'walk' }] });
      }
      return jsonResponse({ value: [] });
    }) as typeof fetch;

    for (const { nearbyParking } of [
      await fetchStampDetail('access-token', 'stamp-1', 'alice'),
      await fetchParkingDetail('access-token', 'parking-1'),
    ]) {
      expect(nearbyParking[0]).toMatchObject({ distanceKm: 5.4, durationMinutes: 81 });
      expect(nearbyParking[0].isStraightLine).toBeFalsy();
      expect(nearbyParking[1]).toMatchObject({ distanceKm: 3.9, durationMinutes: null, isStraightLine: true });
    }
  });

  describe('detail requests', () => {
    const visit = { stampingId: 'v1', friendId: 'bob', visitedAt: '2026-06-01T10:00:00Z' };
    function mockDetailFetch(friendVisits: () => Response) {
      const requests: { path: string; url: URL; body?: string }[] = [];
      global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const path = url.pathname.split('/').at(-1)!;
        requests.push({ path, url, body: init?.body as string | undefined });
        if (path === 'getStampFriendVisits') return friendVisits();
        if (path === 'Stampboxes') return jsonResponse({ value: [{ ID: 'stamp-1', name: 'Brocken' }] });
        if (path === 'ParkingSpots') return jsonResponse({ value: [{ ID: 'parking-1', name: 'Torfhaus' }] });
        if (path === 'MyFriends') {
          return jsonResponse({ value: ['bob', 'carl'].map((ID) => ({ ID, name: ID, status: 'accepted' })) });
        }
        if (path === 'Stampings') {
          return jsonResponse({ value: [{ ID: 'v1', createdBy: 'bob', stamp_ID: 'stamp-1', visitedAt: visit.visitedAt }] });
        }
        return jsonResponse({ value: [] });
      }) as typeof fetch;
      return requests;
    }

    it('starts every request at once and asks no second time for friends without a visit', async () => {
      const requests = mockDetailFetch(() => jsonResponse({ value: JSON.stringify([visit]) }));
      const pending = fetchStampDetail('access-token', 'stamp-1', 'alice');
      const startedAtOnce = requests.length;
      const detail = await pending;

      expect(requests).toHaveLength(startedAtOnce);
      expect(requests.some(({ path }) => path === 'Stampings')).toBe(false);
      const visits = requests.filter(({ path }) => path === 'getStampFriendVisits');
      // An empty list means "all friends" for every backend version.
      expect(visits.map(({ body }) => JSON.parse(body!))).toEqual([{ sStampId: 'stamp-1', sGroupUserIds: '' }]);
      expect(detail.friendVisits).toMatchObject([{ id: 'v1', name: 'bob', createdAt: visit.visitedAt }]);
      const routes = requests.find(({ path }) => path === 'TravelTimes');
      expect(routes?.url.searchParams.get('$filter')).toBe('fromPoi eq stamp-1');

      const parkingRequests = mockDetailFetch(() => jsonResponse({}, 500));
      const pendingParking = fetchParkingDetail('access-token', 'parking-1');
      const parkingStartedAtOnce = parkingRequests.length;
      await pendingParking;
      expect(parkingRequests).toHaveLength(parkingStartedAtOnce);
    });

    it.each([
      ['fails', () => jsonResponse({}, 503)],
      ['is unusable', () => jsonResponse({ value: '' })],
    ])('marks friend visits as unavailable without further requests when the action %s', async (_case, friendVisits) => {
      const requests = mockDetailFetch(friendVisits);
      const detail = await fetchStampDetail('access-token', 'stamp-1', 'alice');
      expect(requests.some(({ path }) => path === 'Stampings')).toBe(false);
      expect(detail).toMatchObject({ friendVisits: [], unavailable: ['friendVisits'] });
    });

    it('reads friend visits directly from an older backend without the action', async () => {
      const requests = mockDetailFetch(() => jsonResponse({}, 404));
      const detail = await fetchStampDetail('access-token', 'stamp-1', 'alice');
      expect(requests.filter(({ path }) => path === 'Stampings')).toHaveLength(1);
      expect(detail.friendVisits).toMatchObject([{ id: 'v1', name: 'bob' }]);
    });

    it('sends no friend request without friends', async () => {
      const requests = mockDetailFetch(() => jsonResponse({}, 500));
      const detail = await fetchStampDetail('access-token', 'stamp-1', 'alice', undefined, []);
      expect(requests.some(({ path }) => ['getStampFriendVisits', 'Stampings'].includes(path))).toBe(false);
      expect(detail.friendVisits).toEqual([]);
    });
  });

  it('derives PointsOfInterest matching OData orderBy asc parity (historical/future stamps, string order, ties)', () => {
    const validTodayStamps: Stampbox[] = [
      {
        ID: 'stamp-2',
        number: '2',
        orderBy: '2',
        name: '  Torfhaus  ',
        description: 'Aussicht',
        heroImageUrl: 'https://example.test/hero.jpg',
        imageCaption: 'Foto',
        latitude: 51.802,
        longitude: 10.537,
      },
      {
        ID: 'stamp-010',
        number: '010',
        orderBy: '010',
        name: 'Brocken',
        latitude: 51.799,
        longitude: 10.615,
      },
      {
        ID: 'stamp-tie-a',
        number: '010a',
        orderBy: '010',
        name: 'Tie First',
        latitude: 51.79,
        longitude: 10.61,
      },
      {
        ID: 'stamp-no-orderby',
        number: '050',
        orderBy: undefined,
        name: 'Ohne OrderBy',
        latitude: 51.78,
        longitude: 10.6,
      },
      {
        ID: 'stamp-no-coords',
        number: '003',
        orderBy: '003',
        name: 'Ohne Koordinaten',
        latitude: undefined,
        longitude: 10.6,
      },
    ];
    const inactiveStamps: Stampbox[] = [
      {
        ID: 'stamp-expired',
        number: '001',
        orderBy: '001',
        name: 'Verlegte Stempelstelle',
        latitude: 51.75,
        longitude: 10.55,
      },
      {
        ID: 'stamp-future',
        number: '999',
        orderBy: '999',
        name: 'Sonderstempel Zukunft',
        latitude: 51.76,
        longitude: 10.56,
      },
      // Overlap duplicate should be deduplicated cleanly
      {
        ID: 'stamp-010',
        number: '010',
        orderBy: '010',
        name: 'Brocken Duplicate',
        latitude: 51.799,
        longitude: 10.615,
      },
      {
        ID: 'stamp-009-inactive',
        number: '009',
        orderBy: '010',
        name: 'Alte Stempelstelle',
        latitude: 51.798,
        longitude: 10.614,
      },
    ];
    const parkingSpots = [
      {
        ID: 'parking-1',
        name: 'Parkplatz Nord',
        description: 'Gratis',
        latitude: 51.81,
        longitude: 10.54,
      },
      {
        ID: 'parking-invalid',
        name: 'Ungueltig',
        latitude: Number.NaN,
        longitude: 10.54,
      },
    ];

    const derived = buildPointsOfInterestFromCatalog(validTodayStamps, parkingSpots, inactiveStamps);
    // Matches CAP's AllPointsOfInterest?$orderby=orderBy asc&$top=1000 ordering:
    // NULL orderBy first, then code-unit lexicographical orderBy ('001' < '010' < '2' < '999'),
    // breaking ties by ID asc across active stamps, inactive stamps, and parking spots.
    expect(derived.map((poi) => poi.ID)).toEqual([
      'stamp-no-orderby',
      'stamp-expired',
      'stamp-009-inactive',
      'stamp-010',
      'stamp-tie-a',
      'stamp-2',
      'parking-1',
      'stamp-future',
    ]);
    expect(derived.find((poi) => poi.ID === 'stamp-2')).toEqual({
      ID: 'stamp-2',
      name: 'Torfhaus',
      poiType: 'stamp',
      stampNumber: '2',
      orderBy: '2',
      latitude: 51.802,
      longitude: 10.537,
      heroImageUrl: 'https://example.test/hero.jpg',
      imageCaption: 'Foto',
      description: 'Aussicht',
    });
  });

  it('omits guest-ignored visit fields in fetchPublicStampboxes and fetchPublicStampDetail', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestedUrls.push(url);
      return jsonResponse({
        value: [{ ID: 'stamp-1', number: '001', orderBy: '001', name: 'Brocken' }],
      });
    });
    global.fetch = fetchMock as typeof fetch;

    const list = await fetchPublicStampboxes('validToday');
    const detail = await fetchPublicStampDetail('stamp-1');

    expect(list[0]).toMatchObject({
      hasVisited: false,
      totalGroupStampings: 0,
      stampedUsers: [],
      stampedUserIds: [],
    });
    expect(detail.stamp).toMatchObject({
      hasVisited: false,
      totalGroupStampings: 0,
      stampedUsers: [],
      stampedUserIds: [],
    });

    for (const url of requestedUrls) {
      const fields = url.searchParams.get('$select')?.split(',') ?? [];
      expect(fields).not.toContain('hasVisited');
      expect(fields).not.toContain('totalGroupStampings');
      expect(fields).not.toContain('stampedUsers');
      expect(fields).not.toContain('stampedUserIds');
    }
  });

  it('omits stampedUsers in fetchStampboxes', async () => {
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ value: [] })
    );
    global.fetch = fetchMock as typeof fetch;

    await fetchStampboxes('access-token', 'validToday', ['alice']);

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    const fields = url.searchParams.get('$select')?.split(',') ?? [];
    expect(fields).toContain('stampedUserIds');
    expect(fields).not.toContain('stampedUsers');
  });

  it('keeps the validToday URL stable within the hour so the ETag cache can answer with 304', async () => {
    jest.useFakeTimers({ now: new Date('2026-06-01T10:05:01.123Z') });
    try {
      const fetchMock = jest.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ value: [] })
      );
      global.fetch = fetchMock as typeof fetch;

      await fetchStampboxes('access-token', 'validToday');
      jest.setSystemTime(new Date('2026-06-01T10:55:09.456Z'));
      await fetchStampboxes('access-token', 'validToday');
      jest.setSystemTime(new Date('2026-06-01T11:00:00.000Z'));
      await fetchStampboxes('access-token', 'validToday');

      const [first, sameHour, nextHour] = fetchMock.mock.calls.map(([input]) => String(input));
      expect(sameHour).toBe(first);
      expect(nextHour).not.toBe(first);
    } finally {
      jest.useRealTimers();
    }
  });

  it('fetches Stampboxes at most once in fetchUserProfileOverview without prefetched stamps', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestedUrls.push(url);
      if (url.pathname.endsWith('/Users')) {
        return jsonResponse({ value: [{ ID: 'bob', name: 'Bob' }] });
      }
      if (url.pathname.endsWith('/Stampboxes')) {
        return jsonResponse({
          value: [
            {
              ID: 'stamp-1',
              number: '001',
              orderBy: '001',
              name: 'Brocken',
              hasVisited: true,
              totalGroupStampings: 2,
              stampedUserIds: ['alice', 'bob'],
            },
            {
              ID: 'stamp-2',
              number: '002',
              orderBy: '002',
              name: 'Torfhaus',
              hasVisited: false,
              totalGroupStampings: 1,
              stampedUserIds: ['bob'],
            },
          ],
        });
      }
      if (url.pathname.endsWith('/MyFriends')) {
        return jsonResponse({
          value: [{ ID: 'bob', name: 'Bob', FriendshipID: 'fr-1', status: 'accepted', isAllowedToStampForMe: true }],
        });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    const overview = await fetchUserProfileOverview('access-token', 'bob', 'alice');

    const stampboxCalls = requestedUrls.filter((url) => url.pathname.endsWith('/Stampboxes'));
    expect(stampboxCalls).toHaveLength(1);
    expect(stampboxCalls[0]?.searchParams.get('$filter')).toBe(
      "groupFilterStampings ne 'alice,bob'"
    );
    expect(stampboxCalls[0]?.searchParams.get('$select')?.split(',')).not.toContain('stampedUsers');
    expect(overview.relationship).toBe('friend');
    expect(overview.visitedCount).toBe(2);
    expect(overview.sharedVisitedCount).toBe(1);
    expect(overview.stampBuckets).toEqual({ shared: 1, friendOnly: 1, meOnly: 0, neither: 0 });
  });

  it('fetches only visit flags and skips MyFriends/PendingFriendshipRequests when prefetched data is passed to fetchUserProfileOverview', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestedUrls.push(url);
      if (url.pathname.endsWith('/Users')) {
        return jsonResponse({ value: [{ ID: 'bob', name: 'Bob' }] });
      }
      if (url.pathname.endsWith('/Stampboxes')) {
        return jsonResponse({
          value: [
            {
              ID: 'stamp-1',
              hasVisited: true,
              totalGroupStampings: 2,
              stampedUserIds: ['alice', 'bob'],
            },
            {
              ID: 'stamp-2',
              hasVisited: true,
              totalGroupStampings: 1,
              stampedUserIds: ['alice'],
            },
          ],
        });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    const prefetchedStamps: Stampbox[] = [
      { ID: 'stamp-1', number: '001', orderBy: '001', name: 'Brocken', hasVisited: true },
      { ID: 'stamp-2', number: '002', orderBy: '002', name: 'Torfhaus', hasVisited: true },
    ];
    const prefetchedFriends: FriendsOverviewData = {
      currentUserId: 'alice',
      friendCount: 1,
      incomingRequestCount: 0,
      outgoingRequestCount: 0,
      friends: [
        {
          id: 'bob',
          name: 'Bob',
          friendshipId: 'fr-1',
          isAllowedToStampForMe: true,
          isAllowedToStampForFriend: false,
          visitedCount: 1,
          completionPercent: 50,
        },
      ],
      incomingRequests: [],
      outgoingRequests: [],
    };

    const overview = await fetchUserProfileOverview(
      'access-token',
      'bob',
      'alice',
      prefetchedStamps,
      prefetchedFriends
    );

    const stampboxCalls = requestedUrls.filter((url) => url.pathname.endsWith('/Stampboxes'));
    expect(stampboxCalls).toHaveLength(1);
    expect(stampboxCalls[0]?.searchParams.get('$select')).toBe(
      'ID,hasVisited,myVisitCount,totalGroupStampings,stampedUserIds'
    );
    expect(requestedUrls.some((url) => url.pathname.endsWith('/MyFriends'))).toBe(false);
    expect(requestedUrls.some((url) => url.pathname.endsWith('/PendingFriendshipRequests'))).toBe(
      false
    );
    expect(overview.relationship).toBe('friend');
    expect(overview.friendshipId).toBe('fr-1');
    expect(overview.isAllowedToStampForMe).toBe(true);
    expect(overview.visitedCount).toBe(1);
    expect(overview.sharedVisitedCount).toBe(1);
    expect(overview.stampBuckets).toEqual({ shared: 1, friendOnly: 0, meOnly: 1, neither: 0 });
  });

  it('skips MyFriends in fetchStampDetail when prefetchedFriends are supplied', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestedUrls.push(url);
      if (url.pathname.endsWith('/Stampboxes')) {
        return jsonResponse({ value: [{ ID: 'stamp-1', number: '001', name: 'Brocken' }] });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    await fetchStampDetail('access-token', 'stamp-1', 'alice', ['alice'], []);

    expect(requestedUrls.some((url) => url.pathname.endsWith('/MyFriends'))).toBe(false);
  });

  it('treats fresh server comparison rows as authoritative: discards removed cached stamps and falls back on missing IDs or empty cache', async () => {
    // 1. Stale cache contains stamp-2 which server omitted, and stale hasVisited=true on stamp-1
    const staleFetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/Users')) {
        return jsonResponse({ value: [{ ID: 'bob', name: 'Bob' }] });
      }
      if (url.pathname.endsWith('/Stampboxes')) {
        return jsonResponse({
          value: [
            {
              ID: 'stamp-1',
              hasVisited: false,
              totalGroupStampings: 1,
              stampedUserIds: ['bob'],
            },
          ],
        });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = staleFetchMock as typeof fetch;

    const staleCache: Stampbox[] = [
      { ID: 'stamp-1', number: '001', orderBy: '001', name: 'Brocken', hasVisited: true, stampedUserIds: ['alice'] },
      { ID: 'stamp-2', number: '002', orderBy: '002', name: 'Removed', hasVisited: true, stampedUserIds: ['alice', 'bob'] },
    ];
    const staleOverview = await fetchUserProfileOverview('access-token', 'bob', 'alice', staleCache);
    expect(staleOverview.stampComparisons.map((item) => item.stamp.ID)).toEqual(['stamp-1']);
    expect(staleOverview.stampBuckets).toEqual({ shared: 0, friendOnly: 1, meOnly: 0, neither: 0 });
    expect(staleOverview.visitedCount).toBe(1);
    expect(staleOverview.completionPercent).toBe(100);

    // 2. Incomplete cache missing new stamp-3 falls back to full grouped fetchStampboxes
    const incompleteUrls: URL[] = [];
    const incompleteFetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      incompleteUrls.push(url);
      if (url.pathname.endsWith('/Users')) {
        return jsonResponse({ value: [{ ID: 'bob', name: 'Bob' }] });
      }
      if (url.pathname.endsWith('/Stampboxes')) {
        const select = url.searchParams.get('$select') || '';
        if (select === 'ID,hasVisited,totalGroupStampings,stampedUserIds') {
          return jsonResponse({
            value: [
              { ID: 'stamp-1', hasVisited: true, totalGroupStampings: 2, stampedUserIds: ['alice', 'bob'] },
              { ID: 'stamp-3', hasVisited: false, totalGroupStampings: 1, stampedUserIds: ['bob'] },
            ],
          });
        }
        return jsonResponse({
          value: [
            { ID: 'stamp-1', number: '001', orderBy: '001', name: 'Brocken', hasVisited: true, totalGroupStampings: 2, stampedUserIds: ['alice', 'bob'] },
            { ID: 'stamp-3', number: '003', orderBy: '003', name: 'Neu', hasVisited: false, totalGroupStampings: 1, stampedUserIds: ['bob'] },
          ],
        });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = incompleteFetchMock as typeof fetch;

    const incompleteOverview = await fetchUserProfileOverview(
      'access-token',
      'bob',
      'alice',
      [{ ID: 'stamp-1', number: '001', orderBy: '001', name: 'Brocken' }]
    );
    expect(incompleteUrls.filter((u) => u.pathname.endsWith('/Stampboxes'))).toHaveLength(2);
    expect(incompleteOverview.stampComparisons.map((item) => item.stamp.ID)).toEqual(['stamp-1', 'stamp-3']);
    expect(incompleteOverview.stampBuckets).toEqual({ shared: 1, friendOnly: 1, meOnly: 0, neither: 0 });

    // 3. Empty cache skips lightweight probe and performs a single full grouped fetch
    const emptyUrls: URL[] = [];
    const emptyFetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      emptyUrls.push(url);
      if (url.pathname.endsWith('/Users')) {
        return jsonResponse({ value: [{ ID: 'bob', name: 'Bob' }] });
      }
      if (url.pathname.endsWith('/Stampboxes')) {
        return jsonResponse({
          value: [
            { ID: 'stamp-1', number: '001', orderBy: '001', name: 'Brocken', hasVisited: true, totalGroupStampings: 1, stampedUserIds: ['alice'] },
          ],
        });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = emptyFetchMock as typeof fetch;

    const emptyOverview = await fetchUserProfileOverview('access-token', 'bob', 'alice', []);
    const emptyStampCalls = emptyUrls.filter((u) => u.pathname.endsWith('/Stampboxes'));
    expect(emptyStampCalls).toHaveLength(1);
    expect(emptyStampCalls[0]?.searchParams.get('$select')).toContain('name');
    expect(emptyOverview.stampBuckets).toEqual({ shared: 0, friendOnly: 0, meOnly: 1, neither: 0 });
  });

  it('preserves ParkingSpots description and image for map/tour search and fallback metadata', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(new URL(String(input)));
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    await fetchParkingSpots('access-token');
    await fetchPublicMapData();

    const parkingUrls = requestedUrls.filter((u) => u.pathname.endsWith('/ParkingSpots'));
    expect(parkingUrls).toHaveLength(2);
    expect(parkingUrls[0]?.searchParams.get('$select')).toBe(
      'ID,name,description,image,latitude,longitude'
    );
    expect(parkingUrls[1]?.searchParams.get('$select')).toBe(
      'ID,name,description,image,latitude,longitude'
    );
  });

  it('forces fresh ParkingSpots refetch and invalidates all group map views after admin parking changes', async () => {
    let callCount = 0;
    const fetchMock = jest.fn(async () => {
      callCount += 1;
      return jsonResponse({
        value: [
          {
            ID: 'p-1',
            name: callCount === 1 ? 'Alt' : 'Neu',
            description: 'Loipenstart',
            latitude: 51.8,
            longitude: 10.5,
          },
        ],
      });
    });
    global.fetch = fetchMock as typeof fetch;

    const queryClient = new QueryClient();
    const selfMapKey = queryKeys.mapData('alice');
    const groupMapKey = queryKeys.mapData('alice', ['bob']);
    const poiKey = queryKeys.pointsOfInterest('alice');
    queryClient.setQueryData(selfMapKey, { stamps: [], parkingSpots: [] });
    queryClient.setQueryData(groupMapKey, { stamps: [], parkingSpots: [] });
    queryClient.setQueryData(poiKey, []);

    const first = await fetchSharedParkingSpots(queryClient, 'access-token', 'alice', false);
    expect(first[0]?.name).toBe('Alt');
    expect(callCount).toBe(1);

    // Warm cache reuses existing rows without a network request
    const cached = await fetchSharedParkingSpots(queryClient, 'access-token', 'alice', false);
    expect(cached[0]?.name).toBe('Alt');
    expect(callCount).toBe(1);

    // After admin parking write, shared parking cache is cleared and ALL group map views are invalidated
    await invalidateParkingCatalogQueries(queryClient, 'alice', 'p-1');
    expect(queryClient.getQueryState(selfMapKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(groupMapKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(poiKey)?.isInvalidated).toBe(true);

    const refreshed = await fetchSharedParkingSpots(queryClient, 'access-token', 'alice', false);
    expect(refreshed[0]?.name).toBe('Neu');
    expect(callCount).toBe(2);
    queryClient.clear();
  });

  it('restarts an active pending map consumer with no cached data instead of leaving it stuck loading', async () => {
    let resolveFirstFetch!: (res: ReturnType<typeof jsonResponse>) => void;
    let callCount = 0;
    const fetchMock = jest.fn(() => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<ReturnType<typeof jsonResponse>>((resolve) => {
          resolveFirstFetch = resolve;
        });
      }
      return Promise.resolve(
        jsonResponse({
          value: [
            {
              ID: 'p-1',
              name: 'Frisch gespeichert',
              description: 'Loipenstart',
              latitude: 51.8,
              longitude: 10.5,
            },
          ],
        })
      );
    });
    global.fetch = fetchMock as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const mapKey = queryKeys.mapData('alice');
    const observer = new QueryObserver(queryClient, {
      queryKey: mapKey,
      queryFn: async () => ({
        stamps: [],
        parkingSpots: await fetchSharedParkingSpots(queryClient, 'access-token', 'alice', false),
      }),
    });

    const unsubscribe = observer.subscribe(() => {});
    // Initial active consumer has no cached data and is awaiting the first parking fetch.
    expect(observer.getCurrentResult().status).toBe('pending');
    expect(observer.getCurrentResult().fetchStatus).toBe('fetching');
    expect(callCount).toBe(1);

    // Admin parking write invalidates while the first fetch is still in flight.
    // Must cancel, issue a replacement fetch, and settle with fresh data without
    // waiting on the superseded request.
    await invalidateParkingCatalogQueries(queryClient, 'alice', 'p-1');

    expect(callCount).toBe(2);
    expect(observer.getCurrentResult().status).toBe('success');
    expect(observer.getCurrentResult().fetchStatus).toBe('idle');
    expect(observer.getCurrentResult().data?.parkingSpots[0]?.name).toBe('Frisch gespeichert');

    // Even if the superseded first request resolves late, fresh data remains intact.
    resolveFirstFetch(
      jsonResponse({
        value: [{ ID: 'p-1', name: 'Veraltet', latitude: 51.8, longitude: 10.5 }],
      })
    );
    await Promise.resolve();
    expect(observer.getCurrentResult().data?.parkingSpots[0]?.name).toBe('Frisch gespeichert');

    unsubscribe();
    queryClient.clear();
  });

  it('refreshes warmed inactive stamp POI cache after admin stamp save', async () => {
    let expiredName = 'Alter abgelaufener Stempel';
    let inactiveFetchCount = 0;
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/Stampboxes')) {
        const filter = url.searchParams.get('$filter') ?? '';
        if (filter.includes('validTo lt')) {
          inactiveFetchCount += 1;
          return jsonResponse({
            value: [
              {
                ID: 'expired-1',
                number: '999',
                name: expiredName,
                validTo: '2020-01-01T00:00:00.000Z',
                latitude: 51.75,
                longitude: 10.6,
              },
            ],
          });
        }
        return jsonResponse({ value: [] });
      }
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const poiKey = queryKeys.pointsOfInterest('alice');
    const observer = new QueryObserver(queryClient, {
      queryKey: poiKey,
      queryFn: async () => {
        const [overview, inactiveStamps, parkingSpots] = await Promise.all([
          fetchSharedStampsOverview(queryClient, 'access-token', 'alice'),
          fetchSharedInactiveStampPois(queryClient, 'access-token', 'alice'),
          fetchSharedParkingSpots(queryClient, 'access-token', 'alice'),
        ]);
        return buildPointsOfInterestFromCatalog(overview.stamps, parkingSpots, inactiveStamps);
      },
    });

    const unsubscribe = observer.subscribe(() => {});
    await queryClient.refetchQueries({ queryKey: poiKey });

    expect(inactiveFetchCount).toBe(1);
    expect(observer.getCurrentResult().data?.find((poi) => poi.ID === 'expired-1')?.name).toBe(
      'Alter abgelaufener Stempel'
    );

    // Admin updates the expired stamp while the inactive stamp cache is still fresh (< 15m).
    expiredName = 'Neuer abgelaufener Stempel';
    await invalidateStampCatalogQueries(queryClient, 'alice', 'expired-1');

    expect(inactiveFetchCount).toBe(2);
    expect(observer.getCurrentResult().status).toBe('success');
    expect(observer.getCurrentResult().fetchStatus).toBe('idle');
    expect(observer.getCurrentResult().data?.find((poi) => poi.ID === 'expired-1')?.name).toBe(
      'Neuer abgelaufener Stempel'
    );

    unsubscribe();
    queryClient.clear();
  });

  it('cancels an in-flight initial map stamp load during admin save so pre-save data cannot be cached', async () => {
    let resolvePreSaveStamps!: (res: ReturnType<typeof jsonResponse>) => void;
    let stampFetchCount = 0;
    const fetchMock = jest.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/Stampboxes')) {
        stampFetchCount += 1;
        if (stampFetchCount === 1) {
          return new Promise<ReturnType<typeof jsonResponse>>((resolve) => {
            resolvePreSaveStamps = resolve;
          });
        }
        return Promise.resolve(
          jsonResponse({
            value: [
              {
                ID: 's-1',
                number: '001',
                orderBy: '001',
                name: 'Nach dem Speichern',
                latitude: 51.8,
                longitude: 10.6,
              },
            ],
          })
        );
      }
      return Promise.resolve(jsonResponse({ value: [] }));
    });
    global.fetch = fetchMock as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const mapKey = queryKeys.mapData('alice');
    const sharedStampsKey = queryKeys.stampsOverviewByFilter('alice', 'validToday');
    const observer = new QueryObserver(queryClient, {
      queryKey: mapKey,
      queryFn: async () => {
        const refreshStamps = Boolean(queryClient.getQueryData(mapKey));
        const [overview, parkingSpots] = await Promise.all([
          fetchSharedStampsOverview(queryClient, 'access-token', 'alice', undefined, refreshStamps),
          fetchSharedParkingSpots(queryClient, 'access-token', 'alice', false),
        ]);
        return { stamps: overview.stamps, parkingSpots };
      },
    });

    const unsubscribe = observer.subscribe(() => {});
    // Active map consumer is on its initial fetch with no cached data; pre-save stamp response is held.
    expect(observer.getCurrentResult().status).toBe('pending');
    expect(observer.getCurrentResult().fetchStatus).toBe('fetching');
    expect(stampFetchCount).toBe(1);

    // Admin save invalidates while initial fetch is still in flight.
    await invalidateStampCatalogQueries(queryClient, 'alice', 's-1');

    expect(stampFetchCount).toBe(2);
    expect(observer.getCurrentResult().status).toBe('success');
    expect(observer.getCurrentResult().fetchStatus).toBe('idle');
    expect(observer.getCurrentResult().data?.stamps[0]?.name).toBe('Nach dem Speichern');
    expect(queryClient.getQueryState(sharedStampsKey)?.isInvalidated).toBe(false);
    expect(
      (queryClient.getQueryData<{ stamps: Stampbox[] }>(sharedStampsKey)?.stamps ?? [])[0]?.name
    ).toBe('Nach dem Speichern');

    // Late resolution of the superseded pre-save request must not overwrite fresh cache data.
    resolvePreSaveStamps(
      jsonResponse({
        value: [
          {
            ID: 's-1',
            number: '001',
            orderBy: '001',
            name: 'Vor dem Speichern',
            latitude: 51.8,
            longitude: 10.6,
          },
        ],
      })
    );
    await Promise.resolve();
    expect(observer.getCurrentResult().data?.stamps[0]?.name).toBe('Nach dem Speichern');
    expect(
      (queryClient.getQueryData<{ stamps: Stampbox[] }>(sharedStampsKey)?.stamps ?? [])[0]?.name
    ).toBe('Nach dem Speichern');

    unsubscribe();
    queryClient.clear();
  });

  it('omits detail-only Stampboxes fields on list fetches unless includeDetails is requested', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(new URL(String(input)));
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    await fetchStampboxes('access-token', 'validToday');
    await fetchPublicStampboxes('validToday');
    await fetchStampboxes('access-token', 'all', undefined, { includeDetails: true });

    const detailOnlyFields = ['sourceUrl', 'sourceCheckedAt', 'validFrom'];
    const listFields = requestedUrls[0]?.searchParams.get('$select')?.split(',') ?? [];
    const publicListFields = requestedUrls[1]?.searchParams.get('$select')?.split(',') ?? [];
    const adminFields = requestedUrls[2]?.searchParams.get('$select')?.split(',') ?? [];

    for (const field of detailOnlyFields) {
      expect(listFields).not.toContain(field);
      expect(publicListFields).not.toContain(field);
      expect(adminFields).toContain(field);
    }
    expect(listFields).toContain('imageCaption');
    expect(publicListFields).toContain('imageCaption');
    expect(listFields).toContain('description');
    expect(listFields).toContain('validTo');
  });

  it('omits redundant createdBy from fetchProfileOverview Stampings select', async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(new URL(String(input)));
      return jsonResponse({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;

    await fetchProfileOverview('access-token', 'alice', { id: 'alice' });

    const stampingsUrl = requestedUrls.find((u) => u.pathname.endsWith('/Stampings'));
    expect(stampingsUrl).toBeDefined();
    const fields = stampingsUrl?.searchParams.get('$select')?.split(',') ?? [];
    expect(fields).toContain('ID');
    expect(fields).toContain('stamp_ID');
    expect(fields).toContain('visitedAt');
    expect(fields).not.toContain('createdBy');
  });
});


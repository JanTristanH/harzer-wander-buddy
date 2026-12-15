import {
  buildPointsOfInterestFromCatalog,
  fetchLatestVisitedStamp,
  fetchParkingDetail,
  fetchPublicStampDetail,
  fetchPublicStampboxes,
  fetchStampDetail,
  fetchStampboxes,
  fetchTourById,
  fetchTourPath,
  fetchTours,
  fetchUserProfileOverview,
  type FriendsOverviewData,
  type Stampbox,
} from '@/lib/api';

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

  it('selects only needed Tour2TravelTime and travelTime fields in fetchTourPath', async () => {
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ value: [] })
    );
    global.fetch = fetchMock as typeof fetch;

    await fetchTourPath('access-token', '11111111-1111-1111-1111-111111111111');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/odata/v4/api/Tour2TravelTime');
    expect(url.searchParams.get('$select')).toBe('tour_ID,travelTime_ID,rank');
    expect(url.searchParams.get('$expand')).toBe(
      'travelTime($select=ID,positionString,fromPoi,toPoi,durationSeconds,distanceMeters,travelMode,elevationGain,elevationLoss)'
    );
  });

  it('trims creator expand in fetchTours and fetchTourById to name only', async () => {
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse({
          value: [{ ID: 'tour-1', name: 'Brockenrunde', creator: { name: 'Alice' } }],
        })
    );
    global.fetch = fetchMock as typeof fetch;

    const tours = await fetchTours('access-token');
    const tour = await fetchTourById('access-token', 'tour-1');

    expect(tours[0]?.createdByName).toBe('Alice');
    expect(tour.createdByName).toBe('Alice');

    for (const call of fetchMock.mock.calls) {
      const url = new URL(String(call[0]));
      expect(url.searchParams.get('$expand')).toBe('creator($select=name)');
    }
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

  it('derives sorted PointsOfInterest locally and drops rows without finite coordinates', () => {
    const stamps: Stampbox[] = [
      {
        ID: 'stamp-2',
        number: '010',
        orderBy: '010',
        name: '  Torfhaus  ',
        description: 'Aussicht',
        heroImageUrl: 'https://example.test/hero.jpg',
        imageCaption: 'Foto',
        latitude: 51.802,
        longitude: 10.537,
      },
      {
        ID: 'stamp-1',
        number: '002',
        orderBy: '002',
        name: 'Brocken',
        latitude: 51.799,
        longitude: 10.615,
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

    expect(buildPointsOfInterestFromCatalog(stamps, parkingSpots)).toEqual([
      {
        ID: 'stamp-1',
        name: 'Brocken',
        poiType: 'stamp',
        stampNumber: '002',
        orderBy: '002',
        latitude: 51.799,
        longitude: 10.615,
        heroImageUrl: undefined,
        imageCaption: undefined,
        description: undefined,
      },
      {
        ID: 'stamp-2',
        name: 'Torfhaus',
        poiType: 'stamp',
        stampNumber: '010',
        orderBy: '010',
        latitude: 51.802,
        longitude: 10.537,
        heroImageUrl: 'https://example.test/hero.jpg',
        imageCaption: 'Foto',
        description: 'Aussicht',
      },
      {
        ID: 'parking-1',
        name: 'Parkplatz Nord',
        poiType: 'parking',
        stampNumber: undefined,
        orderBy: '999',
        latitude: 51.81,
        longitude: 10.54,
        heroImageUrl: undefined,
        imageCaption: undefined,
        description: 'Gratis',
      },
    ]);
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
      'ID,hasVisited,totalGroupStampings,stampedUserIds'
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
});

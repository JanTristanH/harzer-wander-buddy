import {
  fetchLatestVisitedStamp,
  fetchParkingDetail,
  fetchStampDetail,
  fetchTourById,
  fetchTourPath,
  fetchTours,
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
});

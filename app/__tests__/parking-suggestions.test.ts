import type { PointOfInterest } from '@/lib/api';
import { buildParkingSuggestions, describeParkingLocation, filterParkingSuggestions } from '@/lib/parking-suggestions';

const points: PointOfInterest[] = [
  { ID: 's9', name: 'Brocken', poiType: 'stamp', stampNumber: '9', latitude: 51.8, longitude: 10.6 },
  { ID: 's57', name: 'Selketal', poiType: 'stamp', stampNumber: '57', latitude: 51.68, longitude: 10.97 },
  { ID: 'special', name: 'Sonderstempel', poiType: 'stamp', stampNumber: '9900', latitude: 51.681, longitude: 10.971 },
  { ID: 'p57', name: 'Parkplatz', poiType: 'parking', latitude: 51.681, longitude: 10.971 },
  { ID: 'p9', name: 'Parkplatz', poiType: 'parking', latitude: 51.801, longitude: 10.6 },
  { ID: 'nowhere', name: 'Parkplatz ohne Lage', poiType: 'parking' },
];

test('without a position, spots follow the number of their nearest regular stamp', () => {
  const suggestions = buildParkingSuggestions(points, null);
  expect(suggestions.map(({ point }) => point.ID)).toEqual(['p9', 'p57']);
  expect(suggestions.map(describeParkingLocation)).toEqual([
    'Nächster Stempel: 9 Brocken, 111 m Luftlinie',
    'Nächster Stempel: 57 Selketal, 131 m Luftlinie',
  ]);
});

test('with a position, the closest spots come first and show the straight-line distance', () => {
  const suggestions = buildParkingSuggestions(points, { latitude: 51.683, longitude: 10.971 });
  expect(suggestions.map(({ point }) => point.ID)).toEqual(['p57', 'p9']);
  expect(describeParkingLocation(suggestions[0])).toBe('222 m Luftlinie · Nächster Stempel: 57 Selketal');
  expect(describeParkingLocation(suggestions[1])).toMatch(/^\d+,\d km Luftlinie · Nächster Stempel: 9 Brocken$/);
});

test('the search also finds a spot by its nearest stamp', () => {
  const suggestions = buildParkingSuggestions(points, null);
  const ids = (search: string) => filterParkingSuggestions(suggestions, search).map(({ point }) => point.ID);
  expect(ids(' 57 ')).toEqual(['p57']);
  expect(ids('5')).toEqual([]);
  expect(ids('brock')).toEqual(['p9']);
  expect(ids('PARKPLATZ')).toEqual(['p9', 'p57']);
});

test('ignores non-finite coordinates and handles a missing regular stamp', () => {
  const suggestions = buildParkingSuggestions([
    { ...points[0], latitude: NaN }, { ...points[4], longitude: Infinity }, points[3],
  ], null);
  expect(suggestions).toEqual([{ point: points[3], nearestStamp: null, stampKm: Infinity, distanceKm: null }]);
});

test('keeps the first equidistant stamp and accounts for longitude scale', () => {
  const parking = { ...points[3], latitude: 60, longitude: 10 };
  const east = { ...points[0], latitude: 60, longitude: 11 };
  const west = { ...points[1], latitude: 60, longitude: 9 };
  const north = { ...points[0], latitude: 60.75, longitude: 10 };
  for (const [first, second] of [[east, west], [west, east]]) {
    expect(buildParkingSuggestions([north, first, second, parking], null)[0].nearestStamp).toBe(first);
  }
});

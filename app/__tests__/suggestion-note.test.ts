import { suggestionNote } from '@/lib/tour-automation';
import type { HikingRouteRelaxation } from '@/lib/api';

const relaxation = (overrides: Partial<HikingRouteRelaxation> = {}): HikingRouteRelaxation => ({
  stage: 3,
  reasons: ['moreParking', 'fartherStart'],
  maxDuration: 3600,
  minStampCount: 1,
  startDistanceMeters: 45000,
  ...overrides,
});
const route = (overrides = {}) => ({
  id: 'r1',
  idListTravelTimes: 'e1',
  stampCount: 1,
  matchingStampCount: 1,
  newStampCountForUser: 1,
  distance: 4200,
  duration: 3600,
  groupSize: 1,
  averageGroupStampings: null,
  totalElevationGain: null,
  totalElevationLoss: null,
  path: [
    {
      travelTime_ID: 'e1',
      tour_ID: '',
      rank: 1,
      travelTime: {
        ID: 'e1',
        fromPoi: 'spot-far',
        toPoi: 'stamp-1',
        durationSeconds: 1800,
        distanceMeters: 2100,
        elevationGain: 30,
        elevationLoss: 30,
        positionString: '10;51;0;11;52;0;',
        travelMode: 'walk',
      },
    },
  ],
  ...overrides,
});

test('a far start explains that the rounds begin at the nearest Harz parking spot', () => {
  const note = suggestionNote({ searchLimited: false, startParkingDistance: 166521 });
  expect(note).toContain('Der nächste Parkplatz im Harz ist rund 167 km Luftlinie von deinem Start entfernt.');
  expect(note).toContain('Die Runden starten an Parkplätzen im Harz. Zeit und Strecke sind Schätzwerte. Anreise und Pausen');
});
test('starts in or near the Harz and older saved suggestions keep the short note', () => {
  for (const startParkingDistance of [1460, 19999, null, undefined]) {
    expect(suggestionNote({ searchLimited: false, startParkingDistance })).toBe(
      'Zeit und Strecke sind Schätzwerte. Anreise und Pausen bitte zusätzlich einplanen.'
    );
  }
  expect(suggestionNote({ searchLimited: true })).toMatch(/^Die Suche wurde begrenzt\./);
});

test('a relaxed farther start names the real start spot instead of the Harz note', () => {
  const note = suggestionNote(
    {
      searchLimited: false,
      startParkingDistance: 166521,
      relaxation: relaxation(),
      parameters: { minStampCount: 1, maxDuration: 3600 } as never,
      results: [route()],
    },
    [{ ID: 'spot-far', name: 'Wasserfallparkplatz', poiType: 'parking' } as never]
  );
  expect(note).toContain('Die Runde startet am Parkplatz „Wasserfallparkplatz“, rund 45 km Luftlinie von deinem Start entfernt.');
  expect(note).not.toContain('Der nächste Parkplatz im Harz');
  expect(note).toContain('Die Anfahrt dorthin ist nicht eingeplant.');
});
test('a relaxed farther start without a known spot name still explains the distance', () => {
  const note = suggestionNote(
    {
      searchLimited: false,
      relaxation: relaxation({ startDistanceMeters: null }),
      parameters: { minStampCount: 1, maxDuration: 3600 } as never,
      results: [route()],
    },
    []
  );
  expect(note).toContain('Die Runde startet weiter außerhalb des Harzes.');
});

test('fewer stamps states what the proposal really offers', () => {
  const note = suggestionNote({
    searchLimited: false,
    relaxation: relaxation({ stage: 2, reasons: ['moreParking', 'fewerStamps'] }),
    parameters: { minStampCount: 3, maxDuration: 3600 } as never,
    results: [route({ matchingStampCount: 1 })],
  });
  expect(note).toContain('Gesucht waren 3 Stempel – gefunden wurden 1.');
});

test('a longer duration is only mentioned when the proposal really exceeds the wish', () => {
  const parameters = { minStampCount: 1, maxDuration: 3600 } as never;
  const longer = suggestionNote({
    searchLimited: false,
    relaxation: relaxation({ reasons: ['longerDuration'], maxDuration: 7200 }),
    parameters,
    results: [route({ duration: 5400 })],
  });
  expect(longer).toContain('Die Runde dauert mit rund 1 Std. 30 Min. länger als die gewünschte Zeit.');
  const within = suggestionNote({
    searchLimited: false,
    relaxation: relaxation(),
    parameters,
    results: [route({ duration: 3600 })],
  });
  expect(within).not.toContain('länger als die gewünschte Zeit');
});

test('a longer distance is only mentioned when the round really walks farther', () => {
  const parameters = { minStampCount: 1, maxDuration: 3600, maxDistance: 10000 } as never;
  const farther = suggestionNote({
    searchLimited: false,
    relaxation: relaxation(),
    parameters,
    results: [route({ distance: 12000 })],
  });
  expect(farther).toContain('Die Runde ist mit rund 12,0 km länger als die gewünschte Strecke.');
  const within = suggestionNote({
    searchLimited: false,
    relaxation: relaxation(),
    parameters,
    results: [route({ distance: 9000 })],
  });
  expect(within).not.toContain('länger als die gewünschte Strecke');
});
test('fewer stamps stays silent when the proposal meets the count', () => {
  const note = suggestionNote({
    searchLimited: false,
    relaxation: relaxation({ stage: 2, reasons: ['moreParking', 'fewerStamps'] }),
    parameters: { minStampCount: 3, maxDuration: 3600 } as never,
    results: [route({ matchingStampCount: 3 })],
  });
  expect(note).not.toContain('Gesucht waren');
});
test('already stamped rounds say so, differently for solo and group searches', () => {
  const solo = suggestionNote({
    searchLimited: false,
    relaxation: relaxation({ stage: 5, reasons: ['alreadyStamped'] }),
    parameters: { minStampCount: 1, maxDuration: 3600, groupFilterStampings: '' } as never,
    results: [route()],
  });
  expect(solo).toContain('Diese Runde liegt komplett in deinem schon gesammelten Gebiet.');
  const group = suggestionNote({
    searchLimited: false,
    relaxation: relaxation({ stage: 5, reasons: ['alreadyStamped'] }),
    parameters: { minStampCount: 1, maxDuration: 3600, groupFilterStampings: 'friend' } as never,
    results: [route()],
  });
  expect(group).toContain('Diese Runde liegt komplett in eurem schon gesammelten Gebiet.');
});
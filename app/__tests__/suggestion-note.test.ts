import { formatTourTrip, routeName, suggestionNote } from '@/lib/tour-automation';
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
      startParkingDistance: 30000,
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
test('the note does not ask to plan a trip that is already shown', () => {
  const drive = { durationSeconds: 720, distanceMeters: 8400 };
  const note = suggestionNote({ searchLimited: false, relaxation: relaxation(), results: [route({ driveThere: drive, driveBack: drive })] });
  expect(note).toBe('Die Runde startet an einem weiter entfernten Parkplatz, rund 45 km Luftlinie von deinem Start entfernt. '
    + 'Zeit und Strecke sind Schätzwerte. Pausen bitte zusätzlich einplanen.');
});
test('the note describes the shown proposal, not the first one', () => {
  const near = route({ id: 'r2', matchingStampCount: 2, duration: 3000 });
  near.path = near.path.map((step) => ({ ...step, travelTime: { ...step.travelTime, fromPoi: 'spot-near' } }));
  const suggestions = {
    searchLimited: false,
    startParkingDistance: 1100,
    relaxation: relaxation({ reasons: ['moreParking', 'fartherStart', 'longerDuration', 'fewerStamps'] }),
    parameters: { minStampCount: 2, maxDuration: 3600, maxDistance: 20000, latitudeStart: '51.8', longitudeStart: '10.6' } as never,
    results: [route({ duration: 5400 }), near],
  };
  const points = [
    { ID: 'spot-far', name: 'Weit weg', poiType: 'parking', latitude: 52.2, longitude: 10.6 } as never,
    { ID: 'spot-near', name: 'Nebenan', poiType: 'parking', latitude: 51.81, longitude: 10.6 } as never,
  ];
  const first = suggestionNote(suggestions, points);
  expect(first).toContain('„Weit weg“, rund 44 km Luftlinie');
  expect(first).toContain('Gesucht waren 2 Stempel – gefunden wurde 1.');
  expect(first).toContain('länger als die gewünschte Zeit');
  // The second round starts at the nearest spot and meets every wish.
  expect(suggestionNote(suggestions, points, 1)).toBe(
    'Zeit und Strecke sind Schätzwerte. Anreise und Pausen bitte zusätzlich einplanen.'
  );
});
test('starting beyond the usual nearby spots is explained in every relaxation stage', () => {
  const note = suggestionNote(
    {
      searchLimited: false,
      startParkingDistance: 1500,
      relaxation: relaxation({ stage: 1, reasons: ['moreParking'], startDistanceMeters: 8300 }),
      parameters: { minStampCount: 1, maxDuration: 3600, maxDistance: 20000 } as never,
      results: [route()],
    },
    [{ ID: 'spot-far', name: 'Wasserfallparkplatz', poiType: 'parking' } as never]
  );
  expect(note).toContain('Die Runde startet am Parkplatz „Wasserfallparkplatz“, rund 8 km Luftlinie von deinem Start entfernt.');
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
  expect(note).toContain('Die Runde startet an einem weiter entfernten Parkplatz.');
});

test('fewer stamps states what the proposal really offers', () => {
  const note = suggestionNote({
    searchLimited: false,
    relaxation: relaxation({ stage: 2, reasons: ['moreParking', 'fewerStamps'] }),
    parameters: { minStampCount: 3, maxDuration: 3600 } as never,
    results: [route({ matchingStampCount: 1 })],
  });
  expect(note).toContain('Gesucht waren 3 Stempel – gefunden wurde 1.');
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
test('a known round for a group with "Fehlt allen" does not claim everyone has every stamp', () => {
  const note = suggestionNote({
    searchLimited: false,
    relaxation: relaxation({ stage: 5, reasons: ['alreadyStamped', 'fewerStamps'] }),
    parameters: { minStampCount: 2, maxDuration: 3600, groupFilterStampings: 'friend', groupMode: 'missing_all' } as never,
    results: [route({ matchingStampCount: 0 })],
  });
  expect(note).toContain('Auf dieser Runde gibt es keinen Stempel, der euch allen fehlt.');
  expect(note).not.toContain('komplett');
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

test('proposal names keep distinct landmarks in route order without the walking distance', () => {
  const first = route().path[0];
  const second = { ...first, rank: 2, travelTime: { ...first.travelTime, fromPoi: 'stamp-1', toPoi: 'stamp-2' } };
  const proposal = { ...route(), path: [second, first] };
  const stamp = { ID: 'stamp-1', poiType: 'stamp', name: 'Wolfswarte (NPH)' };
  const next = { ...stamp, ID: 'stamp-2', name: 'Burg (Ruine)' };
  expect(routeName(proposal, [next, stamp])).toBe('Hexenrunde · Wolfswarte – Burg (Ruine)');
  expect(routeName(proposal, [stamp, { ...next, name: 'Wolfswarte' }])).toBe('Hexenrunde · Wolfswarte');
  const landmark = 'W'.repeat(75);
  expect(routeName(proposal, [{ ...stamp, name: landmark }, next])).toContain(landmark);
  const long = routeName(proposal, [stamp, next].map(point => ({ ...point, name: point.name.repeat(20) })));
  expect(long.length).toBeLessThanOrEqual(120);
  expect(long).toMatch(/… – Burg.*…$/);
});

test('missing points use the start or a plain name unless a guest already chose the title', () => {
  const parking = { ID: 'spot-far', poiType: 'parking', name: 'Torfhaus (NPH)' };
  expect(routeName(route(), [parking])).toBe('Hexenrunde · Torfhaus');
  expect(routeName(route(), [])).toBe('Harzrunde');
  expect(routeName({ ...route(), suggestedName: 'Runde · Wolfswarte · 4,2 km' }, [])).toBe('Runde · Wolfswarte · 4,2 km');
});

test('proposals start with different words, and each one keeps its own', () => {
  const parking = { ID: 'spot-far', poiType: 'parking', name: 'Torfhaus' };
  const names = () => Array.from({ length: 5 }, (_, i) => routeName({ ...route(), id: `leg-${i}` }, [parking]));
  expect(new Set(names()).size).toBeGreaterThan(1);
  expect(names()).toEqual(names());
});

test('the trip by car names both ways and stays away while one is unknown', () => {
  const driveThere = { durationSeconds: 720, distanceMeters: 8400 };
  expect(formatTourTrip({ driveThere, driveBack: { durationSeconds: 780, distanceMeters: 9000 } })).toBe(
    'Mit dem Auto: Hinfahrt 12 Min. (8,4 km), Rückfahrt 13 Min. (9,0 km). Beides kommt zur Wanderzeit dazu.');
  expect(formatTourTrip({ driveThere })).toBeNull();
});

import { canOfferParkingAsStart, insertStop, nearestStops, planTourInsertion, suggestTourName } from '@/lib/tour-editing';

const at = (longitude: number, latitude = 51.8) => ({ latitude, longitude });

test('an open tour continues at its end and offers a shorter gap', () => {
  const ids = ['a', 'b', 'c'];
  const line = [at(10.5), at(10.6), at(10.7)];
  expect(planTourInsertion(ids, line, at(10.8))).toEqual({ index: 3, betweenIndex: null });
  expect(planTourInsertion(ids, line, at(10.55))).toEqual({ index: 3, betweenIndex: 1 });
  expect(planTourInsertion([], [], at(10.5))).toEqual({ index: 0, betweenIndex: null });
});

test('a round trip keeps its return to the start', () => {
  const ids = ['a', 'b', 'c', 'A'];
  const loop = [at(10.5), at(10.6), at(10.6, 51.9), at(10.5)];
  expect(planTourInsertion(ids, loop, at(10.61, 51.85))).toEqual({ index: 2, betweenIndex: null });
  expect(planTourInsertion(ids, [null, null, null, null], at(10.6))).toEqual({ index: 3, betweenIndex: null });
  expect(insertStop(ids, 2, 'x')).toEqual(['a', 'b', 'x', 'c', 'A']);
});

test('nearby stops skip existing ones and stay in range', () => {
  const stops = [{ ID: 'far', ...at(11.5) }, { ID: 'B', ...at(10.52) }, { ID: 'c', ...at(10.53) }, { ID: 'd', ...at(10.51) }];
  expect(nearestStops(stops, at(10.5), ['b']).map((stop) => stop.ID)).toEqual(['d', 'c']);
});

const stamp = (name: string) => ({ ID: `id-${name}`, name, kind: 'open-stamp' });
const parking = (name: string) => ({ ID: `id-${name}`, name, kind: 'parking' });
const nameOf = (...stops: ({ ID: string; name: string; kind: string } | null)[]) =>
  suggestTourName(stops.map((stop, index) => stop?.ID ?? `unknown-${index}`), stops);

test('suggested names follow the stops', () => {
  const lot = parking('Parkplatz für 91, 114 sehr steiler Weg');
  expect(nameOf()).toBeNull();
  expect(nameOf(stamp('Brocken'))).toBe('Tour · Brocken');
  expect(nameOf(stamp('Brocken'), stamp('Achtermann'), stamp('Wolfswarte (NPH)'))).toBe('Brocken – Wolfswarte');
  expect(nameOf(lot, stamp('Brocken'), lot)).toBe('Rundtour · Brocken');
  expect(nameOf(lot, stamp('Brocken'), stamp('Achtermann'), lot)).toBe('Rundtour · Brocken – Achtermann');
  // Two different places can share a name.
  expect(nameOf(stamp('Bismarckturm'), { ...stamp('Bismarckturm'), ID: 'other' })).toBe('Tour · Bismarckturm');
});

test('parking spots only name a tour without stamps, and only by their town', () => {
  expect(nameOf(parking('Parkplatz'))).toBeNull();
  expect(nameOf(parking('Parkplatz für 57'), parking('179 Drive in Stempel '))).toBeNull();
  expect(nameOf(parking('Elbingerode (Harz'))).toBe('Tour · Elbingerode');
  expect(nameOf(parking('Altenau - 3 L504'), parking('Goslar -'))).toBe('Altenau – Goslar');
  expect(nameOf(parking('Goslar -'), stamp('Brocken'))).toBe('Tour · Brocken');
});

test('places without a name never show up as an ID', () => {
  expect(nameOf({ ID: 'a1b2', name: 'a1b2', kind: 'open-stamp' }, null)).toBeNull();
  expect(nameOf({ ID: 'a1b2', name: 'a1b2', kind: 'open-stamp' }, stamp('Brocken'))).toBe('Tour · Brocken');
});

test('long names are shortened at additions and words', () => {
  const long = stamp('Startpunkt Harzer Hexenstieg in Osterode Eselstreiber Denkmal');
  expect(nameOf(long, stamp('Brocken'))).toBe('Startpunkt Harzer Hexenstieg in Osterode… – Brocken');
  expect(nameOf(long, stamp('Hochwasserschutzbecken Kalte Bode, Königshütte')))
    .toBe('Startpunkt Harzer… – Hochwasserschutzbecken…');
  expect(nameOf(stamp('x'.repeat(200)), stamp('y'.repeat(200)), stamp('x'.repeat(200)))!.length).toBeLessThanOrEqual(60);
});

test('a parking spot is offered as the start only when it was added at the end', () => {
  const lot = { kind: 'parking' };
  const brocken = { kind: 'open-stamp' };
  expect(canOfferParkingAsStart([brocken], lot, 1)).toBe(true);
  expect(canOfferParkingAsStart([brocken, lot, brocken], lot, 3)).toBe(true);
  expect(canOfferParkingAsStart([], lot, 0)).toBe(false);
  expect(canOfferParkingAsStart([lot, brocken], lot, 2)).toBe(false);
  expect(canOfferParkingAsStart([brocken, brocken], lot, 1)).toBe(false);
  expect(canOfferParkingAsStart([brocken], brocken, 1)).toBe(false);
  expect(canOfferParkingAsStart([null, brocken], lot, 2)).toBe(false);
});

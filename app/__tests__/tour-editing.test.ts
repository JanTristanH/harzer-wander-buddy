import { insertStop, nearestStops, planTourInsertion, suggestTourName } from '@/lib/tour-editing';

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

test('names follow the route', () => {
  expect(suggestTourName(['a'], ['Brocken'])).toBeNull();
  expect(suggestTourName(['a', 'b'], ['Brocken', 'Torfhaus'])).toBe('Brocken – Torfhaus');
  expect(suggestTourName(['p', 'b', 'p'], ['Brocken'])).toBe('Runde bei Brocken');
});

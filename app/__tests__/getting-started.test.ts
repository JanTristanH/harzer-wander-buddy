import { destinations, nearestStop, tomorrow } from '@/lib/getting-started';

const start = { ID: 'a', name: 'Start', number: '1', latitude: 51, longitude: 10 };

it('unlocks at local midnight even if the destination was picked late on New Year’s Eve', () => {
  expect(tomorrow(new Date(2026, 11, 31, 23, 59))).toBe(new Date(2027, 0, 1).getTime());
});

it('suggests the nearest unvisited regular stamp with coordinates, excluding the starting point', () => {
  const close = { ...start, ID: 'b', number: '2', latitude: 51.01 };
  const choices = destinations([
    start,
    { ...start, ID: 'special', number: 'S1' },
    { ...start, ID: 'unknown', latitude: undefined },
    { ...start, ID: 'visited', hasVisited: true },
    { ...start, ID: 'far', latitude: 52 },
    close,
  ]);
  expect(choices).toHaveLength(4);
  const next = nearestStop(start, choices);
  expect(next?.stamp).toEqual(close);
  expect(next?.distance).toBeCloseTo(1.112, 2);
  expect(nearestStop(start, [start])).toBeUndefined();
});

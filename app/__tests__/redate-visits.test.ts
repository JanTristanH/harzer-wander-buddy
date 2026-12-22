import { planRedate, redateVisits } from '@/lib/redate-visits';

it('plans only places with a single visit and counts the rest', () => {
  expect(planRedate(new Map([
    ['a', []],
    ['b', [{ ID: 'one', visitedAt: '2025-01-01T10:00:00Z' }]],
    ['c', [{ ID: 'two' }, { ID: 'three' }]],
    ['d', [{ ID: 'old', createdAt: '2020-01-01T10:00:00Z' }]],
  ]))).toEqual({
    visits: [{ id: 'one', visitedAt: '2025-01-01T10:00:00Z' }, { id: 'old', visitedAt: '2020-01-01T10:00:00Z' }],
    unvisitedCount: 1, repeatedCount: 1,
  });
});

it('keeps the time of day, skips unchanged days and never moves a visit into the future', () => {
  jest.useFakeTimers({ now: new Date(2026, 0, 15, 12, 0) });
  const visits = [
    { id: 'evening', visitedAt: new Date(2025, 6, 31, 18, 45).toISOString() },
    { id: 'same', visitedAt: new Date(2026, 0, 15, 9, 0).toISOString() },
  ];
  expect(redateVisits(visits, new Date(2025, 1, 28))[0].visitedAt).toBe(new Date(2025, 1, 28, 18, 45).toISOString());
  expect(redateVisits(visits, new Date(2026, 0, 15))).toEqual([
    { id: 'evening', visitedAt: new Date(2026, 0, 15, 12, 0).toISOString() },
  ]);
  jest.useRealTimers();
});

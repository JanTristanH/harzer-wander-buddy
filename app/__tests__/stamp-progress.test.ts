import type { Stampbox } from '@/lib/api';
import { comparisonProgress, stampListCounts, stampProgress, updatedStampProgress } from '@/lib/stamp-progress';

const stamps: Stampbox[] = [
  { ID: 'a', name: 'A', number: '1', hasVisited: true },
  { ID: 'b', name: 'B', number: '01', hasVisited: true },
  { ID: 'c', name: 'C', number: '222', hasVisited: false },
  { ID: 'd', name: 'D', number: '2', stampType: 'special', hasVisited: true },
];

test('online, comparison and pending progress agree while lists count all rows', () => {
  const expected = { visitedCount: 1, totalCount: 2, openCount: 1, completionPercent: 50 };
  expect(stampProgress(stamps)).toEqual(expected);
  const previous = stamps.map(stamp => ({ ...stamp, hasVisited: false }));
  expect(updatedStampProgress({ stamps: previous, ...stampProgress(previous) }, stamps)).toEqual(expected);
  expect(comparisonProgress(stamps.map(stamp => ({
    stamp, userVisited: !!stamp.hasVisited, meVisited: stamp.ID !== 'a',
  })))).toEqual({
    ...expected, sharedVisitedCount: 1, stampBuckets: { shared: 2, friendOnly: 1, meOnly: 1, neither: 0 },
  });
  expect(stampListCounts(stamps)).toEqual({ visited: 3, missing: 1, all: 4 });
});

test('special-only catalog has no regular progress', () => {
  expect(stampProgress([stamps[3]])).toEqual({ visitedCount: 0, totalCount: 0, openCount: 0, completionPercent: 0 });
});

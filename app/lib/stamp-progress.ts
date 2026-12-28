import type { Stampbox, UserProfileOverviewData } from './api';
import { regularStampCounts } from './stamp-catalog';

export function computeCompletionPercent(visitedCount: number, totalCount: number) {
  return totalCount > 0 ? Math.max(0, Math.min(100, Math.round(visitedCount / totalCount * 100))) : 0;
}

export function progressFromCounts(visitedCount: number, totalCount: number) {
  return {
    visitedCount,
    totalCount,
    openCount: totalCount - visitedCount,
    completionPercent: computeCompletionPercent(visitedCount, totalCount),
  };
}

export const PROGRESS_UNAVAILABLE = 'Fortschritt gerade nicht verfügbar';

export function friendProgressText(friend: { visitedCount: number; completionPercent: number; progressUnavailable?: boolean }) {
  return friend.progressUnavailable ? PROGRESS_UNAVAILABLE : `${friend.visitedCount} Stempel • ${friend.completionPercent}%`;
}

export function stampProgress(stamps: Stampbox[]) {
  const { visited, total } = regularStampCounts(stamps);
  return progressFromCounts(visited, total);
}

// A cached list can be partial. Apply only the change in distinct regular numbers.
export function updatedStampProgress(
  previous: { stamps: Stampbox[]; visitedCount: number; totalCount: number },
  stamps: Stampbox[]
) {
  const delta = regularStampCounts(stamps).visited - regularStampCounts(previous.stamps).visited;
  const visited = Math.max(0, Math.min(previous.totalCount, previous.visitedCount + delta));
  return progressFromCounts(visited, previous.totalCount);
}

// Filter counts include every row, even special stamps and relocated sites.
export function stampListCounts(stamps: Stampbox[]) {
  const visited = stamps.filter(stamp => stamp.hasVisited).length;
  return { visited, missing: stamps.length - visited, all: stamps.length };
}

export function comparisonProgress(comparisons: UserProfileOverviewData['stampComparisons']) {
  const stampBuckets = { shared: 0, friendOnly: 0, meOnly: 0, neither: 0 };
  const shared: Stampbox[] = [];
  const stamps = comparisons.map(({ stamp, userVisited, meVisited }) => {
    if (userVisited && meVisited) {
      stampBuckets.shared++;
      shared.push(stamp);
    } else if (userVisited) {
      stampBuckets.friendOnly++;
    } else if (meVisited) {
      stampBuckets.meOnly++;
    } else {
      stampBuckets.neither++;
    }
    return { ...stamp, hasVisited: userVisited };
  });
  return { ...stampProgress(stamps), sharedVisitedCount: regularStampCounts(shared).total, stampBuckets };
}

import type { Stampbox } from './api';
import { badgeGoalOptions, badgeGoalStampIds, matchesBadgeGoal } from './badge-goal';
import type { BadgeAlbum, BadgeEntry } from './badge-types';

type GoalStamp = Pick<Stampbox, 'ID' | 'number' | 'name' | 'hasVisited'>;
export type NextGoal<T extends GoalStamp = GoalStamp> = {
  goal: BadgeEntry;
  /** Different stamps needed for the badge, collected and still missing. */
  total: number;
  remaining: number;
  /** Nearest stamp that counts towards the goal; null without a location. */
  nearest: { stamp: T; distanceKm: number } | null;
};

/** Mandatory stamps also count towards a total, so the larger condition decides. */
function goalSize(goal: BadgeEntry) {
  const threshold = goal.progress.filter(part => part.label === 'Gesamtstempel');
  const places = goal.progress.filter(part => part.label !== 'Gesamtstempel');
  const sum = (parts: BadgeEntry['progress'], value: (part: BadgeEntry['progress'][number]) => number) =>
    parts.reduce((result, part) => result + value(part), 0);
  const missing = (part: BadgeEntry['progress'][number]) => Math.max(0, part.total - part.current);
  return {
    total: Math.max(sum(threshold, part => part.total), sum(places, part => part.total)),
    remaining: Math.max(sum(threshold, missing), sum(places, missing)),
  };
}

/**
 * The open badge that needs the fewest further stamps. Ties keep the album order, so the
 * goal only changes with the collection. Goals whose missing stamps are not in the
 * list (for example removed places) are left out: nobody could reach them.
 */
export function nextBadgeGoal<T extends GoalStamp>(
  album: BadgeAlbum | undefined,
  stamps: readonly { stamp: T; distanceKm: number | null }[]
): NextGoal<T> | null {
  let best: NextGoal<T> | null = null;
  for (const goal of badgeGoalOptions(album)) {
    const { total, remaining } = goalSize(goal);
    if (remaining <= 0 || (best && remaining >= best.remaining)) continue;
    const ids = badgeGoalStampIds(goal);
    const missing = stamps.filter(({ stamp }) => matchesBadgeGoal(stamp, goal, ids));
    if (missing.length < remaining) continue;
    let nearest: NextGoal<T>['nearest'] = null;
    for (const { stamp, distanceKm } of missing) {
      if (distanceKm !== null && (!nearest || distanceKm < nearest.distanceKm)) nearest = { stamp, distanceKm };
    }
    best = { goal, total, remaining, nearest };
  }
  return best;
}

export function hasReachedAllBadges(album: BadgeAlbum | undefined) {
  return Boolean(album?.entries.length) && badgeGoalOptions(album).length === 0;
}

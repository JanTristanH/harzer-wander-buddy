import type { BadgeAlbum, BadgeEntry } from './badge-types';

/**
 * Stamp IDs still missing for a badge goal, or `null` when every unvisited
 * regular stamp (1–222) counts towards it.
 */
export function badgeGoalStampIds(goal: BadgeEntry): Set<string | null> | null {
  if (!goal.required.length || (goal.id === 'steiger' && goal.progress[0].current < goal.progress[0].total)) return null;
  const poolComplete = goal.id === 'witch' && goal.progress[0].current >= goal.progress[0].total;
  return new Set(goal.required.filter(stamp => !stamp.visited && (!poolComplete || stamp.mandatory)).map(stamp => stamp.id));
}

export function isRegularStampNumber(number: string | undefined) {
  return Boolean(number && /^\d+$/.test(number) && Number(number) >= 1 && Number(number) <= 222);
}

/** Whether an unvisited stamp still brings the user closer to the badge goal. */
export function matchesBadgeGoal(
  stamp: { ID: string; number?: string; hasVisited?: boolean },
  goal: BadgeEntry | undefined,
  goalStampIds: Set<string | null> | null
) {
  if (!goal || stamp.hasVisited) return false;
  return goalStampIds ? goalStampIds.has(stamp.ID) : isRegularStampNumber(stamp.number);
}

/** Badges that can still be chosen as a goal. */
export function badgeGoalOptions(album: BadgeAlbum | undefined) {
  return album?.entries.filter(entry => !entry.unlocked) ?? [];
}

/** Shows visited stamps only, so nothing would match a badge goal. */
export function visitFilterForBadgeGoal<T extends string>(visitFilter: T | 'visited', goalId: string): T | 'visited' | 'all' {
  return goalId && visitFilter === 'visited' ? 'all' : visitFilter;
}

/** Every chosen goal asks for a new zoom, even the one that is already active; clearing cancels it. */
export function nextBadgeGoalFitRequest(current: number, goalId: string) {
  return goalId ? current + 1 : 0;
}

export function isBadgeGoalFitPending(request: number, handled: number) {
  return request > 0 && request !== handled;
}

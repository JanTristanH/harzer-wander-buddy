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

/**
 * Zoom requests for badge goals. `request` only grows, so a goal chosen after a cancelled one
 * always counts as new; `handled` catches up once the map zoomed or the request was cancelled.
 */
export type BadgeGoalFit = { request: number; handled: number };
export const initialBadgeGoalFit: BadgeGoalFit = { request: 0, handled: 0 };

export function requestBadgeGoalFit(fit: BadgeGoalFit): BadgeGoalFit {
  return { request: fit.request + 1, handled: fit.handled };
}

/** The map zoomed to the goal, or the zoom is no longer wanted. */
export function settleBadgeGoalFit(fit: BadgeGoalFit): BadgeGoalFit {
  return { request: fit.request, handled: fit.request };
}

export function isBadgeGoalFitPending(fit: BadgeGoalFit) {
  return fit.request !== fit.handled;
}

/**
 * Navigating to a specific stamp wins over a badge goal requested at the same time.
 * Guests have no badge album, so a goal link does nothing for them.
 */
export function shouldApplyRequestedBadgeGoal(badgeGoal: string | undefined, stampId: string | undefined, isAuthenticated: boolean) {
  return Boolean(isAuthenticated && badgeGoal && !stampId);
}

/**
 * A pending zoom waits for the render of its own goal: effects in the same commit as an
 * earlier effect that requested it still see the previous goal and its stamps.
 */
export function isBadgeGoalFitReady(fit: BadgeGoalFit, committedRequest: number) {
  return isBadgeGoalFitPending(fit) && fit.request === committedRequest;
}

/** The first fit shows all map points, unless a badge goal zoom is still pending. */
export function shouldFitInitialViewport({ ready, fitted, goalFit }: { ready: boolean; fitted: boolean; goalFit: BadgeGoalFit }) {
  return ready && !fitted && !isBadgeGoalFitPending(goalFit);
}

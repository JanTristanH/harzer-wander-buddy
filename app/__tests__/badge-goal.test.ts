import {
  badgeGoalOptions, badgeGoalStampIds, initialBadgeGoalFit, isBadgeGoalFitPending, matchesBadgeGoal, requestBadgeGoalFit,
  settleBadgeGoalFit, shouldApplyRequestedBadgeGoal, shouldFitInitialViewport, visitFilterForBadgeGoal, isBadgeGoalFitReady,
} from '@/lib/badge-goal';
import type { BadgeAlbum, BadgeEntry } from '@/lib/badge-types';

function entry(overrides: Partial<BadgeEntry>): BadgeEntry {
  return {
    id: 'goethe', name: 'Goethe', category: '', frame: '', icon: 'feather', condition: '',
    unlocked: false, acquiredAt: null, titles: [], progress: [{ label: '', current: 0, total: 1 }], required: [],
    ...overrides,
  };
}

describe('badge goal', () => {
  it('limits a goal with required stamps to the unvisited ones', () => {
    const goal = entry({ required: [
      { id: 'a', number: '1', name: 'A', visited: false, mandatory: true },
      { id: 'b', number: '2', name: 'B', visited: true, mandatory: true },
    ] });
    const ids = badgeGoalStampIds(goal);
    expect(matchesBadgeGoal({ ID: 'a', number: '1' }, goal, ids)).toBe(true);
    expect(matchesBadgeGoal({ ID: 'b', number: '2' }, goal, ids)).toBe(false);
    expect(matchesBadgeGoal({ ID: 'c', number: '3' }, goal, ids)).toBe(false);
  });

  it('uses all unvisited regular stamps for a goal without required stamps', () => {
    const goal = entry({ id: 'wanderkaiser' });
    const ids = badgeGoalStampIds(goal);
    expect(ids).toBeNull();
    expect(matchesBadgeGoal({ ID: 'x', number: '222' }, goal, ids)).toBe(true);
    expect(matchesBadgeGoal({ ID: 'x', number: '222', hasVisited: true }, goal, ids)).toBe(false);
    expect(matchesBadgeGoal({ ID: 's', number: 'S1' }, goal, ids)).toBe(false);
    expect(matchesBadgeGoal({ ID: 'y', number: '223' }, goal, ids)).toBe(false);
  });

  it('shows only mandatory stamps once the witch pool is complete', () => {
    const goal = entry({ id: 'witch', progress: [{ label: '', current: 9, total: 9 }], required: [
      { id: 'm', number: '69', name: 'M', visited: false, mandatory: true },
      { id: 'p', number: '10', name: 'P', visited: false, mandatory: false },
    ] });
    const ids = badgeGoalStampIds(goal);
    expect(matchesBadgeGoal({ ID: 'm' }, goal, ids)).toBe(true);
    expect(matchesBadgeGoal({ ID: 'p' }, goal, ids)).toBe(false);
  });

  it('matches nothing while the goal is not loaded', () => {
    expect(matchesBadgeGoal({ ID: 'a', number: '1' }, undefined, null)).toBe(false);
  });

  it('offers only badges that are not unlocked yet', () => {
    const album = { entries: [entry({ id: 'a' }), entry({ id: 'b', unlocked: true })] } as BadgeAlbum;
    expect(badgeGoalOptions(album).map(e => e.id)).toEqual(['a']);
    expect(badgeGoalOptions(undefined)).toEqual([]);
  });

  it('uses every regular stamp for the Harzer Steiger until its pool is complete', () => {
    const required = [
      { id: 'b1', number: '1', name: 'B1', visited: false, mandatory: true },
      { id: 'b2', number: '2', name: 'B2', visited: true, mandatory: true },
    ];
    const open = entry({ id: 'steiger', progress: [{ label: '', current: 50, total: 111 }], required });
    expect(badgeGoalStampIds(open)).toBeNull();
    expect(matchesBadgeGoal({ ID: 'x', number: '150' }, open, null)).toBe(true);

    const poolDone = entry({ id: 'steiger', progress: [{ label: '', current: 111, total: 111 }], required });
    const ids = badgeGoalStampIds(poolDone);
    expect(matchesBadgeGoal({ ID: 'b1', number: '1' }, poolDone, ids)).toBe(true);
    expect(matchesBadgeGoal({ ID: 'b2', number: '2' }, poolDone, ids)).toBe(false);
    expect(matchesBadgeGoal({ ID: 'x', number: '150' }, poolDone, ids)).toBe(false);
  });

  it('zooms again when the same goal is requested repeatedly and cancels the zoom when cleared', () => {
    let fit = requestBadgeGoalFit(initialBadgeGoalFit);
    expect(isBadgeGoalFitPending(fit)).toBe(true);
    fit = settleBadgeGoalFit(fit);
    expect(isBadgeGoalFitPending(fit)).toBe(false);

    fit = requestBadgeGoalFit(fit);
    expect(isBadgeGoalFitPending(fit)).toBe(true);
    fit = settleBadgeGoalFit(fit); // cleared before the map zoomed
    expect(isBadgeGoalFitPending(fit)).toBe(false);
  });

  it('zooms for a goal chosen after a goal was zoomed to and then cleared', () => {
    let fit = settleBadgeGoalFit(requestBadgeGoalFit(initialBadgeGoalFit)); // chosen and zoomed
    fit = settleBadgeGoalFit(fit); // "Kein Ziel" or a single stamp
    fit = requestBadgeGoalFit(fit); // next goal
    expect(isBadgeGoalFitPending(fit)).toBe(true);
  });

  it('lets stamp navigation win over a badge goal requested at the same time', () => {
    expect(shouldApplyRequestedBadgeGoal('goethe', 'stamp-1', true)).toBe(false);
    expect(shouldApplyRequestedBadgeGoal('goethe', undefined, true)).toBe(true);
    expect(shouldApplyRequestedBadgeGoal(undefined, undefined, true)).toBe(false);

    // The stamp cancels a goal zoom that is still pending.
    expect(isBadgeGoalFitPending(settleBadgeGoalFit(requestBadgeGoalFit(initialBadgeGoalFit)))).toBe(false);
  });

  it('drops a visited-only filter that would hide every goal stamp', () => {
    expect(visitFilterForBadgeGoal<'all' | 'open'>('visited', 'goethe')).toBe('all');
    expect(visitFilterForBadgeGoal<'all' | 'open'>('open', 'goethe')).toBe('open');
    expect(visitFilterForBadgeGoal<'all' | 'open'>('visited', '')).toBe('visited');
  });

  it('fits the whole map again when a goal is cleared before data or album loaded', () => {
    const requested = requestBadgeGoalFit(initialBadgeGoalFit);
    expect(shouldFitInitialViewport({ ready: true, fitted: false, goalFit: requested })).toBe(false);
    // Chip or map reset removes the goal while it is still loading.
    const cleared = settleBadgeGoalFit(requested);
    expect(shouldFitInitialViewport({ ready: false, fitted: false, goalFit: cleared })).toBe(false);
    expect(shouldFitInitialViewport({ ready: true, fitted: false, goalFit: cleared })).toBe(true);
    expect(shouldFitInitialViewport({ ready: true, fitted: true, goalFit: cleared })).toBe(false);
  });

  it('ignores a badge goal link for guests', () => {
    expect(shouldApplyRequestedBadgeGoal('goethe', undefined, false)).toBe(false);
  });

  it('waits for the render of a new goal before zooming', () => {
    // Goethe was zoomed to and its render committed.
    const goethe = settleBadgeGoalFit(requestBadgeGoalFit(initialBadgeGoalFit));
    const committed = goethe.request;
    // A jump to the witch goal requests a zoom; later effects of the same commit still render Goethe.
    const witch = requestBadgeGoalFit(goethe);
    expect(isBadgeGoalFitReady(witch, committed)).toBe(false);
    // The next render shows the witch goal.
    expect(isBadgeGoalFitReady(witch, witch.request)).toBe(true);
    expect(isBadgeGoalFitReady(settleBadgeGoalFit(witch), witch.request)).toBe(false);
  });
});

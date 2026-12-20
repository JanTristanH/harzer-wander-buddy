import { badgeGoalOptions, badgeGoalStampIds, matchesBadgeGoal } from '@/lib/badge-goal';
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
});

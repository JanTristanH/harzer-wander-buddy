import type { BadgeAlbum, BadgeEntry } from '@/lib/badge-types';
import { hasReachedAllBadges, nextBadgeGoal } from '@/lib/next-goal';

const place = (number: string, visited = false, mandatory = true) => ({ id: `id-${number}`, number, name: number, visited, mandatory });
const entry = (overrides: Partial<BadgeEntry>) => ({
  id: 'bronze', name: 'Bronze', unlocked: false, required: [], progress: [], ...overrides,
}) as BadgeEntry;
const album = (...entries: BadgeEntry[]) => ({ entries }) as unknown as BadgeAlbum;
const total = (current: number, count: number) => ({ label: 'Gesamtstempel', current, total: count });
const stamps = Array.from({ length: 222 }, (_, index) => ({
  stamp: { ID: `id-${index + 1}`, number: String(index + 1), name: `Stempel ${index + 1}`, hasVisited: index < 10 },
  distanceKm: index === 0 ? 0.1 : 300 - index as number | null,
}));

it('chooses the open badge with the fewest missing stamps and keeps the album order on ties', () => {
  const silver = entry({ id: 'silver', progress: [total(10, 16)] });
  const prince = entry({ id: 'prince', progress: [total(10, 11)] });
  const goethe = entry({ id: 'goethe', required: [place('9', true), place('20')], progress: [{ label: 'Pflichtstellen', current: 1, total: 2 }] });
  const unlocked = entry({ id: 'bronze', unlocked: true, progress: [total(8, 8)] });

  expect(nextBadgeGoal(album(unlocked, silver, prince, goethe), stamps)).toMatchObject({ goal: { id: 'prince' }, total: 11, remaining: 1 });
  expect(nextBadgeGoal(album(goethe, prince), stamps)?.goal.id).toBe('goethe');
});

it('counts mandatory stamps towards the total and adds places from a pool', () => {
  const steiger = entry({ id: 'steiger', required: [place('37')], progress: [total(110, 111), { label: 'Bergbau-Pflichtstellen', current: 20, total: 23 }] });
  const witch = entry({
    id: 'witch',
    required: [place('69'), place('140'), ...['13', '17', '22'].map(number => place(number, false, false))],
    progress: [{ label: 'Stempel entlang des Hexen-Stiegs', current: 7, total: 9 }, { label: 'Pflichtstellen', current: 0, total: 2 }],
  });
  expect(nextBadgeGoal(album(steiger), stamps)).toMatchObject({ total: 111, remaining: 3 });
  expect(nextBadgeGoal(album(witch), stamps)).toMatchObject({ total: 11, remaining: 4 });
});

it('names the nearest unvisited stamp, and none without a location', () => {
  const silver = album(entry({ id: 'silver', progress: [total(10, 16)] }));
  // Stamp 1 is closer but already collected.
  expect(nextBadgeGoal(silver, stamps)?.nearest).toMatchObject({ stamp: { ID: 'id-222' }, distanceKm: 79 });
  expect(nextBadgeGoal(silver, stamps.map(item => ({ ...item, distanceKm: null })))?.nearest).toBeNull();
});

it('skips badges whose missing places are no longer listed', () => {
  const border = entry({ id: 'border', required: [{ ...place('special'), id: null }], progress: [{ label: 'Pflichtstellen', current: 22, total: 23 }] });
  const silver = entry({ id: 'silver', progress: [total(10, 16)] });
  expect(nextBadgeGoal(album(border, silver), stamps)?.goal.id).toBe('silver');
  expect(nextBadgeGoal(album(border), stamps)).toBeNull();
  expect(hasReachedAllBadges(album(border))).toBe(false);
});

it('reports completion only for a loaded album', () => {
  expect(hasReachedAllBadges(album(entry({ unlocked: true })))).toBe(true);
  expect(hasReachedAllBadges(album())).toBe(false);
  expect(hasReachedAllBadges(undefined)).toBe(false);
});

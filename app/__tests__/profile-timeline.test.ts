import { groupTimelineEntriesByDay, trimTimelineEntries } from '@/lib/profile-timeline';

it('keeps the newest visits when undated entries interrupt the timeline', () => {
  const stamp = { stampId: 'stamp', stampName: 'Brocken' };
  const entries = [
    { ...stamp, id: 'old', visitedAt: '2025-01-01T10:00:00Z' },
    { ...stamp, id: 'missing' },
    { ...stamp, id: 'invalid', visitedAt: 'invalid' },
    { ...stamp, id: 'new', visitedAt: '2026-01-01T10:00:00Z' },
  ];
  expect(trimTimelineEntries(entries, 2).map(entry => entry.id)).toEqual(['new', 'old']);
  expect(groupTimelineEntriesByDay(entries).at(-1)?.items).toEqual(entries.slice(1, 3));
});

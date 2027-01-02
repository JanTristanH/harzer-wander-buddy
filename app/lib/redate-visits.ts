import type { VisitStamping } from '@/lib/api';

export type RedatePlan = {
  /** Places with exactly one own visit; only these change. */
  visits: { id: string; visitedAt: string }[];
  unvisitedCount: number;
  /** Places with several own visits: which one is meant is unclear, so all stay untouched. */
  repeatedCount: number;
};

export function planRedate(visitsByStamp: Map<string, VisitStamping[]>): RedatePlan {
  const plan: RedatePlan = { visits: [], unvisitedCount: 0, repeatedCount: 0 };
  for (const visits of visitsByStamp.values()) {
    if (visits.length === 0) plan.unvisitedCount++;
    else if (visits.length > 1) plan.repeatedCount++;
    else plan.visits.push({ id: visits[0].ID, visitedAt: visits[0].visitedAt || visits[0].createdAt || new Date().toISOString() });
  }
  return plan;
}

/** Moves visits to a local calendar day, keeping their time of day but never beyond now. Skips visits already on that day. */
export function redateVisits(visits: RedatePlan['visits'], day: Date) {
  return visits.flatMap(({ id, visitedAt }) => {
    const date = new Date(visitedAt);
    if (date.toDateString() === day.toDateString()) return [];
    date.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    return [{ id, visitedAt: new Date(Math.min(date.getTime(), Date.now())).toISOString() }];
  });
}

/** Visit time of a past day whose time of day is unknown. Noon keeps the day in other time zones, too. */
export function visitNoon(day: Date, now = new Date()) {
  const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  return new Date(Math.min(noon.getTime(), now.getTime())).toISOString();
}

export function formatVisitDay(date: Date) {
  return date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
}

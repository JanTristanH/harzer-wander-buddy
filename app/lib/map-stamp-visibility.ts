import type { StampMarkerKind } from './group-marker';
import type { StampTypeFilter } from './stamp-catalog';

export type VisitFilter = 'all' | 'visited' | 'open';

export function matchesMapVisitFilter(kind: StampMarkerKind, filter: VisitFilter) {
  return filter === 'all' || kind === (filter === 'visited' ? 'visited-stamp' : 'open-stamp');
}

// Match the parking detail level. Explicit choices and searches bypass this limit.
export const MAP_DETAIL_LONGITUDE_DELTA = 0.18;
export function isMapStampVisible({ special, type, longitudeDelta, explicitFilter = false }: {
  special: boolean; type: StampTypeFilter; longitudeDelta: number; explicitFilter?: boolean;
}) {
  if (type === 'regular') return !special;
  if (type === 'special') return special;
  return !special || type === 'all' || explicitFilter || longitudeDelta < MAP_DETAIL_LONGITUDE_DELTA;
}

// A direct link can target a stamp outside the filters left on the map tab.
export function filtersForRequestedStamp(
  stamp: { special: boolean; themes: readonly string[] },
  type: StampTypeFilter,
  theme: string
) {
  const conflicts = (type === 'regular' && stamp.special) || (type === 'special' && !stamp.special);
  return {
    type: conflicts ? 'auto' as const : type,
    theme: stamp.themes.includes(theme) ? theme : '',
  };
}

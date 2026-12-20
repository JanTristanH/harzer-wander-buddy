import type { HikingRouteResult, PointOfInterest } from '@/lib/api';
import {
  formatRouteOrder,
  routeStopAccessibilityLabel,
  routeStopEntries,
  routeStops,
  routeStopStatus,
} from '@/lib/tour-automation';
import { formatRouteLeg } from '@/lib/tour-leg-format';

const point = (ID: string): PointOfInterest => ({ ID, name: ID.toUpperCase(), poiType: 'stamp', stampNumber: ID });
const points = ['a', 'b', 'c', 'd'].map(point);
const leg = (fromPoi: string, toPoi: string, durationSeconds = 600) => ({
  ID: `${fromPoi}-${toPoi}`, fromPoi, toPoi, durationSeconds, distanceMeters: 1000, elevationGain: 10, elevationLoss: 5,
});
const route = (path: HikingRouteResult['path']) => ({ path } as HikingRouteResult);

test('route order letters continue after Z like in the tour editor', () => {
  expect([1, 2, 26, 27, 28].map(formatRouteOrder)).toEqual(['A', 'B', 'Z', 'AA', 'AB']);
});

test('a missing leg keeps both known endpoints and marks the leg as unknown', () => {
  const entries = routeStopEntries(route([
    { tour_ID: 't', travelTime_ID: 'x', rank: 3, travelTime: leg('c', 'd') },
    { tour_ID: 't', travelTime_ID: 'x', rank: 1, travelTime: leg('a', 'b') },
    { tour_ID: 't', travelTime_ID: 'x', rank: 2 },
  ]), points);
  expect(entries.map((entry) => [entry.point.ID, entry.position, entry.leg?.ID ?? null, entry.isStart])).toEqual([
    ['a', 1, null, true],
    ['b', 2, 'a-b', false],
    ['c', 3, null, false],
    ['d', 4, 'c-d', false],
  ]);
  expect(routeStops(route([
    { tour_ID: 't', travelTime_ID: 'x', rank: 1, travelTime: leg('a', 'b') },
    { tour_ID: 't', travelTime_ID: 'x', rank: 2, travelTime: leg('c', 'd') },
  ]), points).map((stop) => stop.ID)).toEqual(['a', 'b', 'c', 'd']);
  expect(routeStopAccessibilityLabel(entries[2], 2, 4, 'Unbesucht')).toBe('Station 2 C: #c · C, Unbesucht, Etappe unbekannt. Öffnen');
});

test('leg metrics use the editor format and rounding', () => {
  expect(formatRouteLeg(null)).toBe('--:-- h • -- km • ↑-- m • ↓-- m');
  // 30 min 1 s rounds to 30 minutes in the editor; the view must not show 31.
  expect(formatRouteLeg({ durationSeconds: 1801, distanceMeters: 2100, elevationGain: 150.4, elevationLoss: 0 }))
    .toBe('30 min • 2,1 km • ↑150 m • ↓0 m');
  expect(formatRouteLeg({ durationSeconds: 3900, distanceMeters: 12340 })).toBe('1:05 h • 12,3 km • ↑-- m • ↓-- m');
});

test('stop status mirrors the editor list', () => {
  expect(routeStopStatus({ ID: 'p', name: 'P', poiType: 'parking' })).toBe('Parkplatz');
  expect(routeStopStatus(point('s'), { hasVisited: false })).toBe('Unbesucht');
  expect(routeStopStatus(point('s'))).toBeNull();
});

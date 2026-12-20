import { formatRouteLeg, formatRouteOrder, routeStopStatus } from '@/lib/tour-automation';

test('route order letters continue after Z like in the tour editor', () => {
  expect([1, 2, 26, 27, 28].map(formatRouteOrder)).toEqual(['A', 'B', 'Z', 'AA', 'AB']);
});

test('leg metrics keep their position when values are missing', () => {
  expect(formatRouteLeg(null)).toBe('Startpunkt');
  expect(formatRouteLeg({ ID: 'leg', durationSeconds: null, distanceMeters: null, elevationGain: null, elevationLoss: null }))
    .toBe('– Min. · – km · ↑ – m · ↓ – m');
  expect(formatRouteLeg({ ID: 'leg', durationSeconds: 3900, distanceMeters: 12340, elevationGain: 412.4, elevationLoss: 0 }))
    .toBe('1 Std. 5 Min. · 12,3 km · ↑ 412 m · ↓ 0 m');
});

test('stop status mirrors the editor list', () => {
  expect(routeStopStatus({ ID: 'p', name: 'P', poiType: 'parking' })).toBe('Parkplatz');
  expect(routeStopStatus({ ID: 's', name: 'S', poiType: 'stamp' }, { hasVisited: false })).toBe('Unbesucht');
  expect(routeStopStatus({ ID: 's', name: 'S', poiType: 'stamp' })).toBeNull();
});

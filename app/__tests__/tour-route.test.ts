import { buildRouteDirectionArrows, buildTourRouteSegments, findSharedRouteSections, parseRoutePositionString } from '@/lib/tour-route';
import type { TourRouteSegment } from '@/lib/tour-route';
import type { TourPathEntry } from '@/lib/api';

const positionString = '10.6;51.7;0;10.61;51.72;0;10.62;51.71;0';
function leg(fromPoi: string, toPoi: string, rank: number, position = positionString): TourPathEntry {
  return {
    rank, tour_ID: 'tour', travelTime_ID: `${fromPoi}-${toPoi}`,
    travelTime: {
      ID: `${fromPoi}-${toPoi}`, fromPoi, toPoi, positionString: position,
      distanceMeters: null, durationSeconds: null, elevationGain: null, elevationLoss: null,
    },
  };
}

describe('OData tour route geometry', () => {
  it('converts UI5 longitude/latitude triples and retains intermediate bends and the final point', () => {
    const expected = [
      { latitude: 51.7, longitude: 10.6 },
      { latitude: 51.72, longitude: 10.61 },
      { latitude: 51.71, longitude: 10.62 },
    ];
    expect(parseRoutePositionString(positionString)).toEqual(expected);
    expect(parseRoutePositionString(`${positionString};`)).toEqual(expected);
  });

  it.each([undefined, '', '10;51;0', '10;51', '10;;0;11;52;0',
    '10;51;0;NaN;52;0', '10;51;0;11;91;0', '10;51;0;181;52;0'])
  ('omits unusable geometry without drawing across invalid points: %s', (value) => {
    expect(parseRoutePositionString(value)).toEqual([]);
  });

  it('keeps legs separate, follows draft order, and omits gaps rather than connecting them', () => {
    const first = leg('a', 'b', 1);
    const last = leg('c', 'd', 3, '11;52;0;11.1;52.1;0');
    expect(buildTourRouteSegments([last, leg('b', 'c', 2, ''), first], ['A', 'b', 'c', 'd']))
      .toEqual([{ coordinates: parseRoutePositionString(positionString), mode: 'walk' },
        { coordinates: parseRoutePositionString(last.travelTime!.positionString), mode: 'walk' }]);
    expect(buildTourRouteSegments([first, last], ['a', 'd'])).toEqual([]);
    expect(buildTourRouteSegments([first], ['b', 'a'])).toEqual([]);
  });
});

it.each(['drive', 'CAR', 'motor_vehicle', ' auto '])('preserves driving mode %s independently of geometry', (travelMode) => {
  const driving = leg('a', 'b', 1);
  driving.travelTime!.travelMode = travelMode;
  const walking = leg('b', 'c', 2);
  walking.travelTime!.travelMode = 'walk';
  expect(buildTourRouteSegments([walking, driving], ['a', 'b', 'c']).map(({ mode }) => mode))
    .toEqual(['drive', 'walk']);
});

describe('route direction chevrons', () => {
  const east = [{ latitude: 51.7, longitude: 10.6 }, { latitude: 51.7, longitude: 10.62 }];
  it('points along the ordered route and reverses with the route', () => {
    for (const [coordinates, sign] of [[east, 1], [[...east].reverse(), -1]] as const) {
      const arrows = buildRouteDirectionArrows([...coordinates], 0.02, 400);
      expect(arrows.length).toBeGreaterThan(0);
      for (const [left, tip, right] of arrows) {
        expect((tip.longitude - left.longitude) * sign).toBeGreaterThan(0);
        expect((tip.longitude - right.longitude) * sign).toBeGreaterThan(0);
        expect(tip.latitude).toBe(51.7);
      }
    }
  });
  it('uses the local direction after a bend and ignores duplicate coordinates', () => {
    const coordinates = [east[0], east[0], east[1], { latitude: 51.72, longitude: 10.62 }];
    const arrows = buildRouteDirectionArrows(coordinates, 0.02, 400);
    const northArrow = arrows.find(([, tip]) => tip.latitude > 51.7)!;
    expect(northArrow).toBeDefined();
    expect(northArrow[1].latitude).toBeGreaterThan(northArrow[0].latitude);
    expect(northArrow[1].latitude).toBeGreaterThan(northArrow[2].latitude);
    expect(arrows.flat().every(({ latitude, longitude }) => Number.isFinite(latitude + longitude))).toBe(true);
  });
  it('keeps screen size on zoom and omits short or degenerate legs', () => {
    const overview = buildRouteDirectionArrows(east, 0.04, 400);
    const zoomed = buildRouteDirectionArrows(east, 0.02, 400);
    expect(zoomed.length).toBeGreaterThan(overview.length);
    expect(overview[0][1].longitude - overview[0][0].longitude)
      .toBeCloseTo(2 * (zoomed[0][1].longitude - zoomed[0][0].longitude));
    expect(buildRouteDirectionArrows(east, 4, 400)).toEqual([]);
    expect(buildRouteDirectionArrows([east[0], east[0]], 0.02, 400)).toEqual([]);
    expect(buildRouteDirectionArrows([], 0.02, 400)).toEqual([]);
    expect(buildRouteDirectionArrows(east, 0, 400)).toEqual([]);
  });
});

describe('shared outbound and return sections', () => {
  const a = { latitude: 51.7, longitude: 10.6 };
  const b = { latitude: 51.7, longitude: 10.61 };
  const c = { latitude: 51.7, longitude: 10.62 };
  const segment = (coordinates: typeof a[]) => ({ coordinates, mode: 'walk' as const });
  const directions = (segments: TourRouteSegment[], delta = 0.02) => {
    const shared = findSharedRouteSections(segments);
    return segments.map(({ coordinates }, segmentIndex) => buildRouteDirectionArrows(
      coordinates, delta, 400, shared.filter((section) => section.segmentIndex === segmentIndex)
    ));
  };

  // Eastbound arrows belong south of the line, westbound arrows north of it. The 7 px wide
  // white outlines stay apart when every point is more than 3.5 px from the shared line.
  const expectSeparated = (arrows: typeof a[][], delta = 0.02) => {
    expect(arrows.length).toBeGreaterThan(0);
    for (const arrow of arrows) {
      const eastbound = arrow[1].longitude > arrow[0].longitude;
      for (const { latitude } of arrow) {
        expect((a.latitude - latitude) * (eastbound ? 1 : -1)).toBeGreaterThan(3.5 * delta / 400);
      }
    }
  };

  it('moves opposite arrows to their own side on a complete return, including within a single leg', () => {
    const returns: [TourRouteSegment[], number][] = [
      [[segment([a, b, c]), segment([c, b, a])], 0.02],
      [[segment([a, b, c, b, a])], 0.02],
      [[segment([a, a, b, c]), segment([c, a])], 0.01],
      [[segment([a, c]), { coordinates: [c, a], mode: 'drive' }], 0.02],
    ];
    for (const [segments, delta] of returns) {
      const arrows = directions(segments, delta).flat();
      expectSeparated(arrows, delta);
      const eastbound = arrows.filter(([left, tip]) => tip.longitude > left.longitude);
      expect(eastbound).toHaveLength(arrows.length / 2);
    }
  });

  it('keeps the same screen distance on north-south sections', () => {
    const north = { latitude: 51.71, longitude: 10.6 };
    const [outbound, returning] = directions([segment([a, north]), segment([north, a])]);
    const tenPixels = 10 * 0.02 / 400 / Math.cos(a.latitude * Math.PI / 180);
    expect(outbound[0][1].longitude - a.longitude).toBeCloseTo(tenPixels, 6);
    expect(a.longitude - returning[0][1].longitude).toBeCloseTo(tenPixels, 6);
  });

  it('detects partial overlaps with different sampling and keeps arrows centred on the rest', () => {
    const [outbound, returning] = directions([segment([a, c]), segment([c, b])], 0.01);
    const single = outbound.filter(([, tip]) => tip.longitude < b.longitude);
    expect(single.length).toBeGreaterThan(0);
    expect(single.every(([, tip]) => tip.latitude === a.latitude)).toBe(true);
    expectSeparated(outbound.filter(([, tip]) => tip.longitude > b.longitude), 0.01);
    expectSeparated(returning, 0.01);
  });

  it('tolerates small geometry differences without treating parallel trails or crossings as returns', () => {
    const shifted = (point: typeof a, metres: number) => ({ ...point, latitude: point.latitude + metres / 111_320 });
    expect(findSharedRouteSections([segment([a, c]), segment([shifted(c, 1), shifted(a, 1)])])).toHaveLength(2);
    for (const coordinates of [
      [shifted(c, 8), shifted(a, 8)],
      [a, c], // repeated in the same direction
      [{ ...b, latitude: 51.69 }, { ...b, latitude: 51.71 }], // crossing
      [c, { latitude: 51.71, longitude: 10.6 }], // diverging at a turnaround
    ]) {
      expect(findSharedRouteSections([segment([a, c]), segment(coordinates)])).toEqual([]);
    }
  });

  it('preserves ordinary round trips, handles empty geometry, and works across travel modes', () => {
    const loop = [a, b, { latitude: 51.71, longitude: 10.61 }, a];
    expect(findSharedRouteSections([segment(loop)])).toEqual([]);
    expect(directions([segment(loop)])[0].length).toBeGreaterThan(0);
    expect(findSharedRouteSections([])).toEqual([]);
    expect(findSharedRouteSections([segment([a, a])])).toEqual([]);
  });
});

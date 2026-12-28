import { buildRouteDirectionArrows, DIRECTION_ARROW_STROKES, buildTourRouteSegments, derivePoiSequence, findSharedRouteSections, parseRoutePositionString } from '@/lib/tour-route';
import type { RouteCoordinate, TourRouteSegment } from '@/lib/tour-route';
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

const walk = (coordinates: RouteCoordinate[]): TourRouteSegment => ({ coordinates, mode: 'walk' });

describe('route direction chevrons', () => {
  const legArrows = (coordinates: RouteCoordinate[], delta: number) =>
    buildRouteDirectionArrows([walk(coordinates)], delta, 400)[0];
  const east = [{ latitude: 51.7, longitude: 10.6 }, { latitude: 51.7, longitude: 10.62 }];
  it('points along the ordered route and reverses with the route', () => {
    for (const [coordinates, sign] of [[east, 1], [[...east].reverse(), -1]] as const) {
      const arrows = legArrows([...coordinates], 0.02);
      expect(arrows.length).toBeGreaterThan(0);
      for (const [left, tip, right] of arrows) {
        expect((tip.longitude - left.longitude) * sign).toBeGreaterThan(0);
        expect((tip.longitude - right.longitude) * sign).toBeGreaterThan(0);
        expect(tip.latitude).toBeCloseTo(51.7, 9);
      }
    }
  });
  it('uses the local direction after a bend and ignores duplicate coordinates', () => {
    const coordinates = [east[0], east[0], east[1], { latitude: 51.72, longitude: 10.62 }];
    const arrows = legArrows(coordinates, 0.02);
    const northArrow = arrows.find(([, tip]) => tip.latitude > 51.7)!;
    expect(northArrow).toBeDefined();
    expect(northArrow[1].latitude).toBeGreaterThan(northArrow[0].latitude);
    expect(northArrow[1].latitude).toBeGreaterThan(northArrow[2].latitude);
    expect(arrows.flat().every(({ latitude, longitude }) => Number.isFinite(latitude + longitude))).toBe(true);
  });
  it('keeps screen size on zoom and omits short or degenerate legs', () => {
    const overview = legArrows(east, 0.04);
    const zoomed = legArrows(east, 0.02);
    expect(zoomed.length).toBeGreaterThan(overview.length);
    expect(overview[0][1].longitude - overview[0][0].longitude)
      .toBeCloseTo(2 * (zoomed[0][1].longitude - zoomed[0][0].longitude));
    expect(legArrows(east, 4)).toEqual([]);
    expect(legArrows([east[0], east[0]], 0.02)).toEqual([]);
    expect(legArrows([], 0.02)).toEqual([]);
    expect(legArrows(east, 0)).toEqual([]);
  });
});

describe('shared outbound and return sections', () => {
  const a = { latitude: 51.7, longitude: 10.6 };
  const b = { latitude: 51.7, longitude: 10.61 };
  const c = { latitude: 51.7, longitude: 10.62 };
  const segment = walk;
  const directions = (segments: TourRouteSegment[], delta = 0.02) => buildRouteDirectionArrows(segments, delta, 400);

  // Eastbound arrows belong south of the line, westbound arrows north of it. The 8 px wide
  // white outlines leave the 5 px route line free when every point is 6.5 px from its centre.
  const expectSeparated = (arrows: typeof a[][], delta = 0.02) => {
    expect(arrows.length).toBeGreaterThan(0);
    for (const arrow of arrows) {
      const eastbound = arrow[1].longitude > arrow[0].longitude;
      for (const { latitude } of arrow) {
        expect((a.latitude - latitude) * (eastbound ? 1 : -1)).toBeGreaterThan(6.4 * delta / 400);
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
    const offset = 13 * 0.02 / 400 / Math.cos(a.latitude * Math.PI / 180);
    expect(outbound[0][1].longitude - a.longitude).toBeCloseTo(offset, 6);
    expect(a.longitude - returning[0][1].longitude).toBeCloseTo(offset, 6);
  });

  it('detects partial overlaps with different sampling and keeps arrows centred on the rest', () => {
    const [outbound, returning] = directions([segment([a, c]), segment([c, b])], 0.01);
    const single = outbound.filter(([, tip]) => tip.longitude < b.longitude);
    expect(single.length).toBeGreaterThan(0);
    expect(single.every(([, tip]) => Math.abs(tip.latitude - a.latitude) < 1e-9)).toBe(true);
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

describe('arrows of all legs together', () => {
  const HEIGHT = 700;
  const metresPerDegree = 111_320;
  const longitudeScale = Math.cos(51.8 * Math.PI / 180);
  type Point = [east: number, north: number];
  /** Builds a leg from metres, which keeps the described tours readable. */
  const path = (...points: Point[]) => walk(points.map(([east, north]) => ({
    latitude: 51.8 + north / metresPerDegree, longitude: 10.6 + east / metresPerDegree / longitudeScale,
  })));
  const layout = (segments: TourRouteSegment[], metresPerPixel: number) =>
    buildRouteDirectionArrows(segments, metresPerPixel * HEIGHT / metresPerDegree, HEIGHT)
      .map((arrows) => arrows.map((arrow) => arrow.map(({ latitude, longitude }): Point => [
        (longitude - 10.6) * longitudeScale * metresPerDegree / metresPerPixel,
        (latitude - 51.8) * metresPerDegree / metresPerPixel,
      ])));
  const pointToLine = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) => {
    const share = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - ax - share * (bx - ax), y - ay - share * (by - ay));
  };
  const crosses = (a: Point, b: Point, c: Point, d: Point) => {
    const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  };
  /** Free pixels between the white outlines of the two closest arrows; negative when they overlap. */
  const smallestGap = (arrows: Point[][]) => {
    let gap = Infinity;
    arrows.forEach((first, index) => arrows.slice(index + 1).forEach((second) => {
      for (const [a, b] of [[first[0], first[1]], [first[1], first[2]]]) {
        for (const [c, d] of [[second[0], second[1]], [second[1], second[2]]]) {
          gap = Math.min(gap, (crosses(a, b, c, d) ? 0 : Math.min(
            pointToLine(a, c, d), pointToLine(b, c, d), pointToLine(c, a, b), pointToLine(d, a, b)
          )) - DIRECTION_ARROW_STROKES.outline);
        }
      }
    }));
    return gap;
  };
  const length = ({ coordinates }: TourRouteSegment) => coordinates.slice(1).reduce((sum, end, index) => sum + Math.hypot(
    (end.longitude - coordinates[index].longitude) * longitudeScale, end.latitude - coordinates[index].latitude
  ) * metresPerDegree, 0);
  const zooms = Array.from({ length: 60 }, (_, index) => 0.1 * 1.12 ** index);

  // P → 135 → 134 → P: the way to 134 and back is one line, further east the ways part.
  const lastStretch = [
    path([0, 0], [500, -60], [1100, 40]),
    path([1100, 40], [700, 260], [330, 240], [0, 230], [-420, 200]),
    path([-420, 201], [-150, 220], [1, 231], [150, 120], [0, 0]),
  ];
  // P → 133 → 149 → P: a short common piece at the car park, then the ways part at a junction.
  const carPark = [
    path([0, 0], [0, 130], [-60, 230], [-420, 520]),
    path([-420, 520], [-100, 760], [330, 600]),
    path([330, 600], [120, 260], [1.5, 131], [1.5, 0]),
  ];

  it.each([['last stretch', lastStretch], ['car park', carPark]])
  ('never overlaps arrows and keeps one on every leg at any zoom: %s', (_, segments) => {
    for (const metresPerPixel of zooms) {
      const arrows = layout(segments, metresPerPixel);
      expect(smallestGap(arrows.flat())).toBeGreaterThan(1);
      segments.forEach((leg, index) => {
        if (length(leg) / metresPerPixel >= 40) expect(arrows[index].length).toBeGreaterThan(0);
      });
    }
  });

  it('shows both directions beside the line on the last stretch', () => {
    for (const metresPerPixel of [1, 2, 4, 8]) {
      const [, there, back] = layout(lastStretch, metresPerPixel);
      const onStretch = (arrows: Point[][]) => arrows.filter(([, tip]) => tip[0] < 0);
      expect(onStretch(there).some(([left, tip]) => tip[0] < left[0])).toBe(true);
      expect(onStretch(back).some(([left, tip]) => tip[0] > left[0])).toBe(true);
    }
  });

  it('shows both directions on a common piece that is short on the screen', () => {
    for (const metresPerPixel of [1, 2, 4, 6]) {
      const [there, , back] = layout(carPark, metresPerPixel);
      const onPiece = (arrows: Point[][]) => arrows.filter(([, tip]) => tip[1] < 140 / metresPerPixel);
      expect(onPiece(there).some(([left, tip]) => tip[1] > left[1] && tip[0] > 0)).toBe(true);
      expect(onPiece(back).some(([left, tip]) => tip[1] < left[1] && tip[0] < 0)).toBe(true);
    }
  });

  it('separates directions whose lines run a few metres apart on either side', () => {
    for (const offset of [-20, -8, -4, -1, 1, 4, 8, 20]) {
      const segments = [path([0, 0], [900, 0]), path([900, offset], [0, offset])];
      for (const metresPerPixel of zooms) {
        const arrows = layout(segments, metresPerPixel);
        expect(smallestGap(arrows.flat())).toBeGreaterThan(1);
        if (900 / metresPerPixel >= 40) expect(arrows.every((leg) => leg.length > 0)).toBe(true);
      }
    }
  });
});

it('keeps the stop between a leg without route data and the next leg', () => {
  const leg = (fromPoi: string, toPoi: string) => ({
    ID: fromPoi + toPoi, fromPoi, toPoi, durationSeconds: null, distanceMeters: null, elevationGain: null, elevationLoss: null,
  });
  expect(derivePoiSequence([
    { rank: 3, travelTime: leg('c', 'd') },
    { rank: 1, travelTime: leg('a', 'b') },
    { rank: 2 },
  ])).toEqual(['a', 'b', 'c', 'd']);
});

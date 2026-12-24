import React, { useMemo } from 'react';
import { Platform } from 'react-native';

import { Polyline } from '@/components/maps/map-primitives';
import {
  buildRouteDirectionArrows, DIRECTION_ARROW_STROKES, findSharedRouteSections, TOUR_ROUTE_STYLES,
  type TourRouteSegment,
} from '@/lib/tour-route';

/** Native maps report only the region above the sheet; scale it to the full map height. */
export function fullMapLatitudeDelta(latitudeDelta: number, mapHeight: number, sheetHeight: number) {
  const visibleHeight = mapHeight - sheetHeight;
  return Platform.OS === 'web' || visibleHeight <= 0 ? latitudeDelta : latitudeDelta * mapHeight / visibleHeight;
}

const DEFAULT_MITER_LIMIT = 10;
let routeVersion = 0;

/**
 * Chevrons drawn on top of the route. `arrows` are keyed elements, because `AppendOnlyMapChildren`
 * needs every map child directly.
 *
 * Google Maps on Android stacks lines by `zIndex` only. Apple Maps ignores it and draws the line
 * on top that was added or changed last. The miter limit has no effect on round joins, but a new
 * value makes iOS add the arrows again above a changed route. New keys would not work there: arrows
 * that are replaced in one update can stay invisible. Leaflet draws in mount order, so the web does
 * use new keys to keep arrows above a leg that was added later.
 */
export function useRouteDirectionArrows(segments: TourRouteSegment[], latitudeDelta: number, mapHeight: number) {
  const { version, sharedSections } = useMemo(
    () => ({ version: ++routeVersion, sharedSections: findSharedRouteSections(segments) }),
    [segments]
  );
  const arrows = useMemo(() => {
    const raise = Platform.OS === 'ios' ? { miterLimit: DEFAULT_MITER_LIMIT + version } : undefined;
    const webVersion = Platform.OS === 'web' ? `${version}-` : '';
    return segments.flatMap((segment, segmentIndex) =>
      buildRouteDirectionArrows(segment.coordinates, latitudeDelta, mapHeight,
        sharedSections.filter((section) => section.segmentIndex === segmentIndex)
      ).flatMap((coordinates, arrowIndex) => {
        const key = `direction-${webVersion}${segmentIndex}-${arrowIndex}`;
        return [
          <Polyline key={`${key}-outline`} coordinates={coordinates} zIndex={1} {...raise}
            strokeColor="#ffffff" strokeWidth={DIRECTION_ARROW_STROKES.outline} />,
          <Polyline key={key} coordinates={coordinates} zIndex={2} {...raise}
            strokeColor={TOUR_ROUTE_STYLES[segment.mode].color} strokeWidth={DIRECTION_ARROW_STROKES.color} />,
        ];
      })
    );
  }, [segments, sharedSections, version, latitudeDelta, mapHeight]);
  return { arrows, hasSharedSections: sharedSections.length > 0 };
}

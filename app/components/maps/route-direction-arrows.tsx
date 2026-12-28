import React, { useMemo } from 'react';
import { Platform } from 'react-native';

import { Polyline } from '@/components/maps/map-primitives';
import { useMapScheme } from '@/hooks/use-map-scheme';
import {
  buildRouteDirectionArrows, DIRECTION_ARROW_STROKES, findSharedRouteSections, TOUR_ROUTE_COLORS,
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
  const colors = TOUR_ROUTE_COLORS[useMapScheme()];
  const { version, hasSharedSections } = useMemo(
    () => ({ version: ++routeVersion, hasSharedSections: findSharedRouteSections(segments).length > 0 }),
    [segments]
  );
  const arrows = useMemo(() => {
    const raise = Platform.OS === 'ios' ? { miterLimit: DEFAULT_MITER_LIMIT + version } : undefined;
    const webVersion = Platform.OS === 'web' ? `${version}-` : '';
    return buildRouteDirectionArrows(segments, latitudeDelta, mapHeight).flatMap((legArrows, segmentIndex) =>
      legArrows.flatMap((coordinates, arrowIndex) => {
        const key = `direction-${webVersion}${segmentIndex}-${arrowIndex}`;
        return [
          <Polyline key={`${key}-outline`} coordinates={coordinates} zIndex={1} {...raise}
            strokeColor={colors.arrowEdge} strokeWidth={DIRECTION_ARROW_STROKES.outline} />,
          <Polyline key={key} coordinates={coordinates} zIndex={2} {...raise}
            strokeColor={colors[segments[segmentIndex].mode]} strokeWidth={DIRECTION_ARROW_STROKES.color} />,
        ];
      })
    );
  }, [segments, version, latitudeDelta, mapHeight, colors]);
  return { arrows, hasSharedSections };
}

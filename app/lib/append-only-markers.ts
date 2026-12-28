import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { Platform, type ViewStyle } from 'react-native';

type MarkerElement = React.ReactElement<{ selected?: boolean; accessibilityState?: { selected?: boolean } }>;

/** Keeps mounted markers in their order and moves new or remounted ones to the end. */
export function appendNewMarkers<T extends MarkerElement>(markers: T[], mountedTokens: string[]): T[] {
  const byToken = new Map(markers.map((marker) => [markerToken(marker), marker]));
  const mounted = mountedTokens.flatMap((token) => {
    const marker = byToken.get(token);
    byToken.delete(token);
    return marker ? [marker] : [];
  });
  return [...mounted, ...byToken.values()];
}

// Selecting a marker replaces its native view, so it counts as a new one.
export function markerToken(marker: MarkerElement) {
  const { selected, accessibilityState } = marker.props;
  return `${marker.key}:${selected ?? accessibilityState?.selected ? 'selected' : 'normal'}`;
}

/**
 * Fabric sorts positioned children by zIndex, which would put an appended marker before the
 * selected one. Static markers keep the React order; MapKit still stacks them by zIndex.
 *
 * Static markers share one column, so the negative margin makes each of them take up no space.
 * If one moved another, React Native would reset that marker's native frame to its layout size.
 * Markers drawn from an image have no layout size and would vanish until they are remounted.
 */
export function appendOnlyMarkerStyle(contentHeight: number): ViewStyle | undefined {
  if (Platform.OS !== 'ios') return undefined;
  return { position: 'static', alignSelf: 'flex-start', height: contentHeight, marginBottom: -contentHeight };
}

/**
 * On iOS, React Native's legacy interop holds back map children that are inserted before others.
 * If such a marker is removed again before the next map update, its recycled view reaches
 * `AIRMap insertReactSubview` as nil and the app crashes. Children added at the end mount at once.
 * Every element needs the `appendOnly` prop and a key that changes whenever its native marker is recreated.
 */
export function useAppendOnlyMarkers<T extends MarkerElement>(markers: T[]): T[] {
  const mountedTokens = useRef<string[]>([]);
  const ordered = useMemo(
    () => Platform.OS === 'ios' ? appendNewMarkers(markers, mountedTokens.current) : markers,
    [markers]
  );
  useLayoutEffect(() => {
    mountedTokens.current = ordered.map(markerToken);
  }, [ordered]);
  return ordered;
}

/**
 * Applies `useAppendOnlyMarkers` to everything drawn on one map. The order has to hold across all
 * children, so routes and arrows belong in here as well. Fragments are not looked into.
 */
export function AppendOnlyMapChildren({ children }: { children: React.ReactNode }) {
  const elements = useMemo(
    () => Platform.OS === 'ios' ? React.Children.toArray(children) as MarkerElement[] : [],
    [children]
  );
  const ordered = useAppendOnlyMarkers(elements);
  return Platform.OS === 'ios' ? ordered : children;
}

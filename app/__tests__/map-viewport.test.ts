import { MAP_DETAIL_LONGITUDE_DELTA } from '@/lib/map-stamp-visibility';
import {
  MAP_VIEWPORT_PADDING_RATIO,
  NEAREST_FOCUS_LONGITUDE_DELTA,
  centeredPointRegion,
  areMapCoordinatesEqual,
  isCoordinateInPaddedRegion,
  isMapViewportEmpty,
  markerWindowRegion,
  markersInWindow,
  nearestMarkerTargets,
  planNearestMarkerView,
  withMarkerMargin,
} from '@/lib/map-viewport';

describe('map viewport helpers', () => {
  const region = {
    latitude: 51.75,
    longitude: 10.62,
    latitudeDelta: 0.4,
    longitudeDelta: 0.4,
  };

  it('preloads one marker width on each axis during a pan without changing empty bounds', () => {
    const size = { width: 400, height: 800 };
    const nearby = { latitude: 51.972, longitude: 10.865 };
    const inside = (longitude: number) => isCoordinateInPaddedRegion(
      nearby, withMarkerMargin({ ...region, longitude }, size, 46), 0
    );
    expect(inside(10.618)).toBe(false);
    expect(inside(10.62)).toBe(true);
    expect(isCoordinateInPaddedRegion({ ...nearby, latitude: 51.974 },
      withMarkerMargin(region, size, 46), 0)).toBe(false);
    expect(isMapViewportEmpty([{ coordinate: nearby }], region)).toBe(true);
    expect(withMarkerMargin(region, { width: 0, height: 0 }, 46)).toEqual(region);
  });

  it('preloads bottom-anchored pins by their full height below the viewport', () => {
    const padded = withMarkerMargin(region, { width: 400, height: 800 }, 46, 56);
    const below = (px: number) => isCoordinateInPaddedRegion({
      latitude: region.latitude - region.latitudeDelta * (0.5 + px / 800),
      longitude: region.longitude,
    }, padded, 0);
    expect(below(53)).toBe(true);
    expect(below(57)).toBe(false);
    expect(isCoordinateInPaddedRegion({ ...region, longitude: 10.87 }, padded, 0)).toBe(false);
  });

  it('keeps coordinates in the viewport and its padding', () => {
    expect(MAP_VIEWPORT_PADDING_RATIO).toBe(0.25);
    expect(
      isCoordinateInPaddedRegion({ latitude: 51.75, longitude: 10.62 }, region)
    ).toBe(true);
    expect(
      isCoordinateInPaddedRegion({ latitude: 52.04, longitude: 10.62 }, region)
    ).toBe(true);
  });

  it('distinguishes a preloaded marker from one actually in view after a pan', () => {
    const markers = [{ coordinate: { latitude: 52.04, longitude: 10.62 } }];
    expect(isMapViewportEmpty(markers, region)).toBe(true);
    expect(isMapViewportEmpty(markers, { ...region, latitude: 52 })).toBe(false);
  });

  it('only reports an empty filtered list once the camera has valid bounds', () => {
    expect(isMapViewportEmpty([], { ...region, longitudeDelta: 0 })).toBe(false);
    expect(isMapViewportEmpty([], region)).toBe(true);
  });

  it('changes the rendered subset when the viewport moves', () => {
    const coordinates = [
      { id: 'west', latitude: 51.75, longitude: 10.2 },
      { id: 'east', latitude: 51.75, longitude: 11.2 },
    ];
    const westRegion = { ...region, longitude: 10.2, longitudeDelta: 0.2 };
    const eastRegion = { ...region, longitude: 11.2, longitudeDelta: 0.2 };

    expect(
      coordinates
        .filter((coordinate) => isCoordinateInPaddedRegion(coordinate, westRegion))
        .map((coordinate) => coordinate.id)
    ).toEqual(['west']);
    expect(
      coordinates
        .filter((coordinate) => isCoordinateInPaddedRegion(coordinate, eastRegion))
        .map((coordinate) => coordinate.id)
    ).toEqual(['east']);
  });

  it('removes coordinates well outside the padded viewport', () => {
    expect(
      isCoordinateInPaddedRegion({ latitude: 52.2, longitude: 10.62 }, region)
    ).toBe(false);
    expect(
      isCoordinateInPaddedRegion({ latitude: 51.75, longitude: 11.2 }, region)
    ).toBe(false);
  });

  it('handles longitude wrap-around', () => {
    expect(
      isCoordinateInPaddedRegion(
        { latitude: 0, longitude: -179.9 },
        {
          latitude: 0,
          longitude: 179.9,
          latitudeDelta: 1,
          longitudeDelta: 1,
        }
      )
    ).toBe(true);
  });

  it('deduplicates practically identical positions', () => {
    expect(
      areMapCoordinatesEqual(
        { latitude: 51.7500001, longitude: 10.6200001 },
        { latitude: 51.7500002, longitude: 10.6200002 }
      )
    ).toBe(true);
    expect(
      areMapCoordinatesEqual(
        { latitude: 51.75, longitude: 10.62 },
        { latitude: 51.751, longitude: 10.62 }
      )
    ).toBe(false);
  });
});

describe('native detail marker window', () => {
  const region = { latitude: 51.8, longitude: 10.6, latitudeDelta: 0.108, longitudeDelta: 0.08 };

  it('reuses the preload window for short pans and refreshes before the edge or after zoom', () => {
    expect(markerWindowRegion(region, { ...region, longitude: 10.615 })).toBe(region);
    for (const change of [{ longitude: 10.625 }, { latitudeDelta: 0.16 }, { longitudeDelta: 0.03 }]) {
      const next = { ...region, ...change };
      expect(markerWindowRegion(region, next)).toBe(next);
    }
  });

  it('keeps buffered and selected pins by identity without pruning the search list', () => {
    const items = [10.6, 10.675, 10.7, 10.8, 10.9].map(longitude => ({
      special: longitude === 10.9 ? false : undefined,
      id: String(longitude), coordinate: { latitude: region.latitude, longitude },
    }));
    const pins = markersInWindow(items, region, '10.8');
    expect(pins).toEqual([items[0], items[1], items[3], items[4]]);
    expect(pins[1]).toBe(items[1]);
    expect(markersInWindow(items, null, null)).toBe(items);
    expect(items).toHaveLength(5);
  });

  describe('planNearestMarkerView', () => {
    const center = { latitude: region.latitude, longitude: region.longitude };
    const near = { latitude: 51.76, longitude: 10.63 };
    const middle = { latitude: 51.6, longitude: 10.62 };
    const far = { latitude: 51.75, longitude: 11.2 };

    it('fits the center and the nearest always-visible markers', () => {
      const targets = [far, middle, near].map(coordinate => ({ coordinate, detailOnly: false }));
      expect(planNearestMarkerView(targets, center, 2)).toEqual([center, near, middle]);
      expect(planNearestMarkerView(targets, center, 0)).toEqual([]);
      expect(planNearestMarkerView([], center, 3)).toEqual([]);
    });

    it('focuses a nearest detail-only marker alone so the fit cannot cross the detail threshold', () => {
      // Parking spots disappear once the fit zooms out past MAP_DETAIL_LONGITUDE_DELTA.
      const targets = [
        { coordinate: near, detailOnly: true },
        { coordinate: middle, detailOnly: true },
        { coordinate: far, detailOnly: false },
      ];
      expect(planNearestMarkerView(targets, center, 3)).toEqual([near]);
    });

    it('never fits distant detail-only markers together with always-visible ones', () => {
      const targets = [
        { coordinate: near, detailOnly: false },
        { coordinate: middle, detailOnly: true },
        { coordinate: far, detailOnly: false },
      ];
      expect(planNearestMarkerView(targets, center, 3)).toEqual([center, near, far]);
    });
  });

  it('centers a single nearest marker without the selection-sheet offset', () => {
    const marker = { latitude: 51.8, longitude: 10.6 };
    const focus = centeredPointRegion(marker);
    expect(focus).toMatchObject(marker);
    expect(focus.longitudeDelta).toBe(NEAREST_FOCUS_LONGITUDE_DELTA);
    expect(focus.longitudeDelta).toBeLessThan(MAP_DETAIL_LONGITUDE_DELTA);
    // A wide 1920×600 web map at this delta shows only about ±0.008° latitude.
    const wideMap = { ...focus, latitudeDelta: 0.016 };
    expect(isMapViewportEmpty([{ coordinate: marker }], wideMap)).toBe(false);
  });

  it('keeps a parking-only filter at overview zoom and focuses the nearest parking spot', () => {
    // Stamps off, parking on: no marker is visible at overview zoom, but parking still matches.
    const center = { latitude: region.latitude, longitude: region.longitude };
    const parking = { latitude: 51.7, longitude: 10.7 };
    const targets = nearestMarkerTargets([], [{ coordinate: parking }], true);
    expect(targets).toEqual([{ coordinate: parking, detailOnly: true }]);
    expect(planNearestMarkerView(targets, center, 3)).toEqual([parking]);
  });

  it('marks automatic special stamps as detail-only unless an explicit filter reveals them', () => {
    const stamps = [
      { coordinate: { latitude: 51.7, longitude: 10.6 }, special: true },
      { coordinate: { latitude: 51.8, longitude: 10.6 }, special: false },
    ];
    expect(nearestMarkerTargets(stamps, [], true).map(target => target.detailOnly)).toEqual([true, false]);
    expect(nearestMarkerTargets(stamps, [], false).map(target => target.detailOnly)).toEqual([false, false]);
  });
});

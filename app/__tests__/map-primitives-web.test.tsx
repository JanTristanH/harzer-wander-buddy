import { act, render } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';

import { Themes } from '@/constants/theme';
import { ThemeContext } from '@/hooks/use-theme';
import { loadWebMaplibre } from '@/lib/load-web-maplibre';
import { setMapStylePreference } from '@/lib/map-style-preferences';
import MapView, { Marker } from '@/components/maps/map-primitives.web';

const mockDivIcon = jest.fn((options: unknown) => ({ options, type: 'div-icon' }));
const mockIcon = jest.fn((options: unknown) => ({ options, type: 'icon' }));
const mockMaplibreGL = jest.fn((_options: unknown) => ({ addTo: jest.fn(() => ({ remove: jest.fn() })) }));
const mockTileLayer = jest.fn((_url: string, _options: unknown) => ({ addTo: jest.fn(() => ({ remove: jest.fn() })) }));
const mockMapContainer = jest.fn((_props: unknown) => null);
const mockLeafletMarker = jest.fn((_props: unknown) => null);

jest.mock('leaflet', () => ({
  __esModule: true,
  default: {
    divIcon: (options: unknown) => mockDivIcon(options),
    icon: (options: unknown) => mockIcon(options),
    latLngBounds: jest.fn(),
    maplibreGL: (options: unknown) => mockMaplibreGL(options),
    tileLayer: (url: string, options: unknown) => mockTileLayer(url, options),
  },
}));

jest.mock('@/lib/load-web-maplibre', () => ({
  loadWebMaplibre: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('react-leaflet', () => {
  return {
    MapContainer: (props: unknown) => mockMapContainer(props),
    Marker: (props: unknown) => mockLeafletMarker(props),
    Polyline: () => null,
    useMap: jest.fn(),
    useMapEvents: jest.fn(),
  };
});

describe('web map primitives', () => {
  const watchPosition = jest.fn();
  const clearWatch = jest.fn();
  let injectedStyle: { id: string; textContent: string } | null;
  let originalNavigatorDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    injectedStyle = null;
    watchPosition.mockReturnValue(73);
    originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(global, 'navigator');
    Object.defineProperty(global, 'document', {
      configurable: true,
      value: {
        createElement: () => ({ id: '', textContent: '' }),
        getElementById: (id: string) => (injectedStyle?.id === id ? injectedStyle : null),
        head: {
          appendChild: (element: { id: string; textContent: string }) => {
            injectedStyle = element;
          },
        },
      },
    });
    Object.defineProperty(global.window, 'location', {
      configurable: true,
      value: { hostname: 'example.test' },
    });
    Object.defineProperty(global, 'navigator', {
      configurable: true,
      value: {
        geolocation: {
          clearWatch,
          watchPosition,
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(global, 'document', {
      configurable: true,
      value: undefined,
    });
    if (originalNavigatorDescriptor) {
      Object.defineProperty(global, 'navigator', originalNavigatorDescriptor);
    } else {
      Reflect.deleteProperty(global, 'navigator');
    }
  });

  it('keeps one geolocation watch, calls the newest callback, and deduplicates coordinates', async () => {
    const firstCallback = jest.fn();
    const newestCallback = jest.fn();
    const view = await render(
      <MapView onUserLocationChange={firstCallback} showsUserLocation />
    );

    expect(watchPosition).toHaveBeenCalledTimes(1);

    await view.rerender(
      <MapView onUserLocationChange={newestCallback} showsUserLocation />
    );

    expect(watchPosition).toHaveBeenCalledTimes(1);

    const reportPosition = watchPosition.mock.calls[0][0] as PositionCallback;
    const firstPosition = {
      coords: {
        latitude: 51.7544,
        longitude: 10.6182,
      },
    } as GeolocationPosition;

    await act(() => {
      reportPosition(firstPosition);
    });

    expect(firstCallback).not.toHaveBeenCalled();
    expect(newestCallback).toHaveBeenCalledTimes(1);
    expect(newestCallback).toHaveBeenLastCalledWith({
      nativeEvent: {
        coordinate: {
          latitude: 51.7544,
          longitude: 10.6182,
        },
      },
    });

    await act(() => {
      reportPosition(firstPosition);
    });

    expect(newestCallback).toHaveBeenCalledTimes(1);

    await view.unmount();

    expect(clearWatch).toHaveBeenCalledTimes(1);
    expect(clearWatch).toHaveBeenCalledWith(73);
  });

  it('turns gestures off for a still preview and leaves other maps unchanged', async () => {
    const gestures = ['dragging', 'touchZoom', 'doubleClickZoom', 'boxZoom', 'keyboard', 'scrollWheelZoom'];
    const lastProps = () => mockMapContainer.mock.lastCall?.[0] as Record<string, unknown>;

    await render(<MapView />);
    gestures.forEach((gesture) => expect(lastProps()[gesture]).toBe(true));
    expect(lastProps().className).not.toContain('hwb-map-still');

    await render(<MapView interactive={false} />);
    gestures.forEach((gesture) => expect(lastProps()[gesture]).toBe(false));
    expect(lastProps().className).toContain('hwb-map-still');
  });

  it('keeps the number and the full outline when an image marker is selected', async () => {
    await render(<Marker coordinate={{ latitude: 51.76, longitude: 10.62 }} image={{ uri: 'https://example.test/pin-6.png' }} pinColor="#aa806b" pinType="regular" selected>6</Marker>);
    const icon = mockDivIcon.mock.calls.at(-1)![0] as { className: string; html: string };
    expect(icon.html).toContain('<span class="hwb-css-marker__label">6</span>');
    expect(icon.html).toContain('hwb-marker-outline');
    expect(icon.className).not.toContain('hwb-marker-pin-target');
  });

  it('adds the warning badge while preserving the marker number and escaping image attributes', async () => {
    await render(<Marker noticeBadge coordinate={{ latitude: 51.75, longitude: 10.61 }} pinColor="#2e6b4b">146</Marker>);
    const css = mockDivIcon.mock.calls[0][0] as { html: string };
    expect(css.html).toContain('⚡');
    expect(css.html).toContain('146');
    await render(<Marker noticeBadge coordinate={{ latitude: 51.76, longitude: 10.62 }} image={{ uri: 'https://example.test/pin.png?name="quoted"' }} />);
    const image = mockDivIcon.mock.calls[1][0] as { html: string };
    expect(image.html).toContain('<img');
    expect(image.html).toContain('&quot;quoted&quot;');
    expect(image.html).toContain('⚡');
  });

  it('keeps the number, star and notice when selecting a special stamp', async () => {
    const props = { coordinate: { latitude: 51.7, longitude: 10.6 }, pinColor: '#aa806b' };
    const view = await render(<Marker {...props} pinType="regular">9900</Marker>);
    expect((mockDivIcon.mock.calls[0][0] as { html: string }).html).not.toContain('hwb-marker-star');
    await view.rerender(<Marker {...props} pinType="special" selected noticeBadge>9900</Marker>);
    const { html } = mockDivIcon.mock.calls.at(-1)![0] as { html: string };
    for (const token of ['9900', 'hwb-marker-star', 'hwb-marker-outline', '⚡']) expect(html).toContain(token);
  });

  it('keeps the blue P inside the selection outline for parking', async () => {
    await render(<Marker coordinate={{ latitude: 51.7, longitude: 10.6 }} pinType="parking" pinColor="#2f7dd7" selected>P</Marker>);
    const { html } = mockDivIcon.mock.calls.at(-1)![0] as { html: string };
    for (const token of ['>P<', '#2f7dd7', 'hwb-marker-outline']) expect(html).toContain(token);
    expect(html).not.toContain('hwb-marker-star');
  });

  it('highlights selection above other pins and restores the normal icon on close', async () => {
    const props = { coordinate: { latitude: 51.7, longitude: 10.6 }, pinColor: '#123abc', zIndex: 12 };
    const view = await render(<Marker {...props}>SEL</Marker>);
    const normal = mockLeafletMarker.mock.calls.at(-1)![0] as { icon: unknown; zIndexOffset: number };
    await view.rerender(<Marker {...props} selected>SEL</Marker>);
    const selected = mockLeafletMarker.mock.calls.at(-1)![0] as typeof normal;
    expect(selected.zIndexOffset).toBeGreaterThan(10000);
    expect(selected.icon).not.toBe(normal.icon);
    const icon = mockDivIcon.mock.calls.at(-1)![0] as { className: string; html: string };
    expect(icon.className).toContain('hwb-map-marker-selected');
    expect(icon.html).toContain('fill="#ea4335"');
    expect(icon.html).toContain('<circle fill="#a50e0e"');
    expect(icon.html).not.toContain('SEL');
    await view.rerender(<Marker {...props}>SEL</Marker>);
    expect(mockLeafletMarker.mock.calls.at(-1)![0]).toEqual(expect.objectContaining(normal));
  });

  it('activates individual keyboard targets once for Enter and Space', async () => {
    const onPress = jest.fn();
    await render(<Marker coordinate={{ latitude: 51.8, longitude: 10.6 }} onPress={onPress}>9</Marker>);
    const { eventHandlers } = mockLeafletMarker.mock.calls[0][0] as {
      eventHandlers: { keydown: (event: { originalEvent: Partial<KeyboardEvent> }) => void };
    };
    const event = { key: 'Enter', repeat: false, preventDefault: jest.fn(), stopPropagation: jest.fn() };
    eventHandlers.keydown({ originalEvent: event });
    eventHandlers.keydown({ originalEvent: { ...event, repeat: true } });
    eventHandlers.keydown({ originalEvent: { ...event, key: ' ' } });
    eventHandlers.keydown({ originalEvent: { ...event, key: 'ArrowDown' } });
    expect(onPress).toHaveBeenCalledTimes(2);
    expect(event.preventDefault).toHaveBeenCalledTimes(3);
  });

  it('uses raster tiles without loading GL and cleans up when changing renderer', async () => {
    await render(<MapView />);
    const container = mockMapContainer.mock.calls[0][0] as { children: React.ReactNode };
    const basemap = React.Children.toArray(container.children).find(
      child => React.isValidElement(child) && typeof child.type === 'function' && child.type.name === 'OpenFreeMapLayer'
    ) as React.ReactElement<{ styleId: 'raster' | 'standard' }>;
    const layer = await render(React.cloneElement(basemap, { styleId: 'raster' }));
    expect(loadWebMaplibre).not.toHaveBeenCalled();
    expect(mockMaplibreGL).not.toHaveBeenCalled();
    expect(mockTileLayer).toHaveBeenCalledWith('https://tile.openstreetmap.org/{z}/{x}/{y}.png', expect.objectContaining({
      detectRetina: false, updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 1,
    }));
    const raster = mockTileLayer.mock.results[0].value.addTo.mock.results[0].value;
    await layer.rerender(React.cloneElement(basemap, { styleId: 'standard' }));
    expect(raster.remove).toHaveBeenCalledTimes(1);
    expect(mockMaplibreGL).toHaveBeenCalledTimes(1);
    const vector = mockMaplibreGL.mock.results[0].value.addTo.mock.results[0].value;
    await layer.unmount();
    expect(vector.remove).toHaveBeenCalledTimes(1);
  });

  it('does not attach a vector layer if raster was selected while GL was loading', async () => {
    let finishLoading!: () => void;
    jest.mocked(loadWebMaplibre).mockReturnValueOnce(new Promise<void>((resolve) => {
      finishLoading = resolve;
    }));
    await render(<MapView />);
    const container = mockMapContainer.mock.calls[0][0] as { children: React.ReactNode };
    const basemap = React.Children.toArray(container.children).find(
      child => React.isValidElement(child) && typeof child.type === 'function' && child.type.name === 'OpenFreeMapLayer'
    ) as React.ReactElement<{ styleId: 'raster' | 'standard' }>;
    const layer = await render(React.cloneElement(basemap, { styleId: 'standard' }));
    expect(loadWebMaplibre).toHaveBeenCalledTimes(1);
    await layer.rerender(React.cloneElement(basemap, { styleId: 'raster' }));
    await act(async () => { finishLoading(); });
    expect(mockTileLayer).toHaveBeenCalledTimes(1);
    expect(mockMaplibreGL).not.toHaveBeenCalled();
  });

  it.each([1, 2, 3])('limits only the basemap resolution at device pixel ratio %s', async (devicePixelRatio) => {
    const originalRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: devicePixelRatio });
    try {
      await render(<MapView />);
      const container = mockMapContainer.mock.calls[0][0] as { children: React.ReactNode };
      const basemap = React.Children.toArray(container.children).find(
        (child) => React.isValidElement(child) && typeof child.type === 'function' && child.type.name === 'OpenFreeMapLayer'
      );
      const layer = await render(basemap as React.ReactElement);
      await act(async () => {});
      expect(mockMaplibreGL).toHaveBeenCalledWith(expect.objectContaining({
        pixelRatio: Math.min(devicePixelRatio, 1.5),
        fadeDuration: 0,
        style: 'https://tiles.openfreemap.org/styles/liberty',
      }));
      const { remove } = mockMaplibreGL.mock.results[0].value.addTo.mock.results[0].value;
      await layer.unmount();
      expect(remove).toHaveBeenCalledTimes(1);
    } finally {
      if (originalRatio) Object.defineProperty(window, 'devicePixelRatio', originalRatio);
      else Reflect.deleteProperty(window, 'devicePixelRatio');
    }
  });

  it('uses the profile preference for the basemap and attribution without an inline selector', async () => {
    await setMapStylePreference('standard');
    await render(<MapView />);
    await act(async () => { await setMapStylePreference('walking'); });
    const props = mockMapContainer.mock.calls[mockMapContainer.mock.calls.length - 1][0] as { children: React.ReactNode };
    const children = React.Children.toArray(props.children).filter(React.isValidElement);
    const basemap = children.find((child) => typeof child.type === 'function' && child.type.name === 'OpenFreeMapLayer');
    const attribution = children.find((child) => typeof child.type === 'function' && child.type.name === 'OpenFreeMapAttribution');
    expect(basemap?.props).toEqual(expect.objectContaining({ styleId: 'walking' }));
    expect(attribution?.props).toEqual(expect.objectContaining({ styleId: 'walking' }));
    expect(children.some((child) => typeof child.type === 'function' && child.type.name === 'WebMapStyleControl')).toBe(false);
    await act(async () => { await setMapStylePreference('standard'); });
  });

  it('follows the dark design with the readable dark style and returns to the light one', async () => {
    const web = jest.replaceProperty(Platform, 'OS', 'web');
    const basemapIn = (theme: typeof Themes.light) => <ThemeContext.Provider value={theme}><MapView /></ThemeContext.Provider>;
    const layerProps = () => {
      const { children } = mockMapContainer.mock.lastCall![0] as { children: React.ReactNode };
      return React.Children.toArray(children).find(child => React.isValidElement(child) && typeof child.type === 'function' &&
        child.type.name === 'OpenFreeMapLayer') as React.ReactElement<{ styleId: string; scheme: string }>;
    };
    const setStyle = jest.fn();
    mockMaplibreGL.mockImplementationOnce(() => ({ addTo: jest.fn(() => ({ remove: jest.fn(), getMaplibreMap: () => ({ setStyle }) })) }));
    await setMapStylePreference('standard');
    const view = await render(basemapIn(Themes.dark));
    expect((mockMapContainer.mock.lastCall![0] as { className: string }).className).toContain('hwb-map-dark');
    const layer = await render(layerProps());
    await act(async () => {});
    expect(mockMaplibreGL).toHaveBeenLastCalledWith(expect.objectContaining({ style: 'https://tiles.openfreemap.org/styles/fiord' }));
    const [url, { transformStyle }] = setStyle.mock.lastCall!;
    expect(url).toBe('https://tiles.openfreemap.org/styles/fiord');
    const path = { id: 'highway_path', type: 'line', source: 'map', 'source-layer': 'transportation', paint: { 'line-color': '#456' } };
    const water = { id: 'water', type: 'fill', source: 'map', 'source-layer': 'water', paint: { 'fill-color': '#38435C' } };
    const { layers } = transformStyle(undefined, { version: 8, sources: {}, layers: [path, water] });
    expect(layers[0].paint['line-color']).not.toBe('#456');
    expect(layers[1]).toBe(water);

    await view.rerender(basemapIn(Themes.light));
    await layer.rerender(layerProps());
    expect(setStyle).toHaveBeenLastCalledWith('https://tiles.openfreemap.org/styles/liberty', expect.anything());

    // „Hell“ is a light map by name.
    await act(async () => { await setMapStylePreference('light'); });
    await view.rerender(basemapIn(Themes.dark));
    expect(layerProps().props.scheme).toBe('light');
    await act(async () => { await setMapStylePreference('standard'); });
    web.restore();
  });

  it('moves the credits above whatever covers the map bottom and back', async () => {
    const values = new Map<string, string>();
    const container = { classList: { toggle: jest.fn() }, style: {
      setProperty: (name: string, value: string) => values.set(name, value),
      removeProperty: (name: string) => values.delete(name),
    } };
    const map = {
      getContainer: () => container, invalidateSize: jest.fn(), scrollWheelZoom: { enable: jest.fn() },
      getBounds: () => ({ getNorth: () => 52, getSouth: () => 51, getEast: () => 11, getWest: () => 10 }),
      getCenter: () => ({ lat: 51.5, lng: 10.5 }), getZoom: () => 10,
    };
    const listeners = ['addEventListener', 'removeEventListener'] as const;
    const originals = listeners.map(key => Object.getOwnPropertyDescriptor(window, key));
    const view = await render(<MapView attributionPlacement="below-zoom" />);
    try {
      Object.assign(window, { addEventListener: jest.fn(), removeEventListener: jest.fn() });
      const props = mockMapContainer.mock.calls[mockMapContainer.mock.calls.length - 1][0] as { children: React.ReactNode };
      const bridge = React.Children.toArray(props.children).find((child) => React.isValidElement(child) &&
        typeof child.type === 'function' && child.type.name === 'MapInstanceBridge') as React.ReactElement<{ onMapReady: (map: unknown) => void }>;
      await act(() => bridge.props.onMapReady(map));
      expect(values.has('--hwb-attribution-bottom')).toBe(false);

      await view.rerender(<MapView attributionPlacement="below-zoom" attributionBottomOffset={286} />);
      expect(values.get('--hwb-attribution-bottom')).toBe('286px');

      await view.rerender(<MapView attributionPlacement="below-zoom" />);
      expect(values.has('--hwb-attribution-bottom')).toBe(false);
    } finally {
      await view.unmount();
      listeners.forEach((key, index) => {
        const original = originals[index];
        if (original) Object.defineProperty(window, key, original);
        else Reflect.deleteProperty(window, key);
      });
    }
  });
});

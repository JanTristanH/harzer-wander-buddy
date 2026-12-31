import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';

import MapScreen from '@/app/(tabs)/map';
import { fetchRouteMetrics } from '@/lib/api';
import { geometry } from '@/lib/map-marker-style';

const mockAnimateToRegion = jest.fn();
const mockFitToCoordinates = jest.fn();
const mockRecord = jest.fn();
const mockHaptic = jest.fn(async (_event: string) => undefined);
const mockStampDetailQuery = jest.fn();
let mockGroup: { groupUserIds: string[]; selectedFriendIds: string[]; selectedMembers: object[] };
let mockPlaceholder = false;
let mockIsOnline = true;
let mockMapPadding: object | undefined;
let mockRegionChange: ((region: object) => void) | undefined;
let mockRegionChangeComplete: ((region: object) => void) | undefined;
let mockParams: { stampId?: string; parkingId?: string; mapRequest?: string } = {};

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual('expo-router/react-navigation'),
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));
jest.mock('@/components/maps/map-primitives', () => {
  const mockReact = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const MockMap = mockReact.forwardRef(({ children, mapPadding, onMapReady, onRegionChange, onRegionChangeComplete }: { children?: React.ReactNode; mapPadding?: object; onMapReady?: () => void; onRegionChange?: (region: object) => void; onRegionChangeComplete?: (region: object) => void }, ref: React.Ref<unknown>) => {
    mockReact.useImperativeHandle(ref, () => ({ animateToRegion: mockAnimateToRegion, fitToCoordinates: mockFitToCoordinates }));
    mockMapPadding = mapPadding;
    mockRegionChange = onRegionChange;
    mockRegionChangeComplete = onRegionChangeComplete;
    const initialOnReady = mockReact.useRef(onMapReady);
    mockReact.useEffect(() => initialOnReady.current?.(), []);
    return <View>{children}</View>;
  });
  MockMap.displayName = 'MockMap';
  return { __esModule: true, default: MockMap, Marker: ({ identifier, children }: { identifier?: string; children?: React.ReactNode }) => <View testID={`marker-${identifier}`}>{children}</View> };
});
jest.mock('@/lib/api', () => ({
  fetchRouteMetrics: jest.fn(() => new Promise(() => undefined)),
  searchPlacesByName: jest.fn(() => Promise.resolve([])),
}));
jest.mock('@/lib/auth', () => {
  const auth = { accessToken: 'token', canPerformWrites: true, isAuthenticated: true, logout: jest.fn() };
  return { useAuth: () => auth, useIdTokenClaims: () => ({ sub: 'user' }) };
});
jest.mock('@/lib/auth-actions', () => ({ useRequireSignInAction: () => jest.fn() }));
jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => ({ data: undefined }) }));
jest.mock('@/lib/map-resume', () => ({ getLastMapRegion: () => null, rememberMapRegion: jest.fn() }));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: (event: string) => mockHaptic(event) }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOnline: mockIsOnline }) }));
jest.mock('@/lib/hiking-group', () => ({ useHikingGroup: () => mockGroup }));
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => ({ isNative: false, canRecord: true, record: mockRecord }) }));
jest.mock('@/lib/queries', () => {
  const result = {
    data: {
      stamps: [
        { ID: 'herzweg', kind: 'open-stamp', number: '149', name: 'Altenauer Herzweg', latitude: 51.803294, longitude: 10.450126 },
      ],
      parkingSpots: [{ ID: 'mill', kind: 'parking', name: 'Parkplatz Mühlenberg', latitude: 51.804, longitude: 10.449 }],
    },
  };
  const placeholder = { isPlaceholderData: true, data: { stamps: [
    ...result.data.stamps, { ...result.data.stamps[0], ID: 'other', number: '1', longitude: 10.1 },
  ], parkingSpots: [] } };
  const query = () => mockPlaceholder ? placeholder : result;
  return { queryKeys: {}, useMapDataQuery: query, useGuestMapDataQuery: query,
    useStampDetailQuery: (id?: string) => mockStampDetailQuery(id) };
});
jest.mock('@/hooks/use-map-location', () => ({
  useMapLocation: () => ({ locationState: 'denied', handleUserLocationChange: jest.fn(), locateMe: jest.fn() }),
}));
jest.mock('@/hooks/use-reduce-motion', () => ({ useReduceMotion: () => true }));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/group-stamp-dialog', () => ({ GroupStampDialog: () => null }));
jest.mock('@/components/stamping-success-toast', () => ({ StampingSuccessToast: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const relocated = { ID: 'oker', number: '149', name: 'Kleine Oker', latitude: 51.79513, longitude: 10.47567 };

describe('Map jump to a requested stamp', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGroup = { groupUserIds: [], selectedFriendIds: [], selectedMembers: [] };
    mockPlaceholder = false;
    mockIsOnline = true;
    mockStampDetailQuery.mockImplementation((id?: string) => ({ data: id === 'oker' ? { stamp: relocated } : undefined }));
  });

  it('shows a relocated stamp that the map data leaves out', async () => {
    mockParams = { stampId: 'oker' };
    await render(<MapScreen />);
    expect(await screen.findByLabelText(/^149 • Kleine Oker\. .*Details öffnen$/)).toBeTruthy();
    expect(mockAnimateToRegion).toHaveBeenLastCalledWith(expect.objectContaining({ longitude: 10.47567 }), 260);

    await fireEvent.press(screen.getByText('Besuch registrieren'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledWith(expect.objectContaining({ ID: 'oker' })));
  });

  it('jumps again when the open map gets the same stamp requested once more', async () => {
    mockParams = { stampId: 'herzweg', mapRequest: '1' };
    const view = await render(<MapScreen />);
    expect(mockAnimateToRegion).toHaveBeenCalledTimes(1);
    await view.rerender(<MapScreen />);
    expect(mockAnimateToRegion).toHaveBeenCalledTimes(1);
    mockParams = { stampId: 'herzweg', mapRequest: '2' };
    await view.rerender(<MapScreen />);
    expect(mockAnimateToRegion).toHaveBeenCalledTimes(2);
  });

  it('opens the collapsed selection again for the same parking spot', async () => {
    mockParams = { parkingId: 'mill', mapRequest: '1' };
    const view = await render(<MapScreen />);
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    await act(async () => mockRegionChangeComplete!({ latitude: 51.8, longitude: 10.4, latitudeDelta: 0.05, longitudeDelta: 0.05 }));
    await act(async () => mockRegionChange!({ latitude: 51.5, longitude: 10.1, latitudeDelta: 0.05, longitudeDelta: 0.05 }));
    later.mockRestore();
    expect(await screen.findByLabelText(/Auswahl erweitern$/)).toBeTruthy();
    mockParams = { parkingId: 'mill', mapRequest: '2' };
    await view.rerender(<MapScreen />);
    expect(screen.queryByLabelText(/Auswahl erweitern$/)).toBeNull();
    expect(screen.getByLabelText(/Details öffnen$/)).toBeTruthy();
  });

  describe('open sheet while the map moves', () => {
    const farOut = { latitude: 51.93, longitude: 10.12, latitudeDelta: 1.46, longitudeDelta: 1.2 };
    let now: jest.SpyInstance;
    const settle = (region: object) => act(async () => mockRegionChangeComplete!(region));
    const move = (region: object) => act(async () => mockRegionChange!(region));
    const isCompact = () => screen.queryByLabelText(/Auswahl erweitern$/) !== null;

    beforeEach(async () => {
      now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      mockParams = { stampId: 'herzweg' };
      await render(<MapScreen />);
    });
    afterEach(() => now.mockRestore());

    it('stays open until a slow camera move has settled, then folds when the map is panned', async () => {
      now.mockReturnValue(1_000_551);
      // The stamp sits at the edge of the old view, so the camera leaves that view.
      await move({ latitude: 51.75, longitude: 10.9, latitudeDelta: 0.95, longitudeDelta: 0.78 });
      expect(isCompact()).toBe(false);
      const target = { latitude: 51.8, longitude: 10.45, latitudeDelta: 0.1, longitudeDelta: 0.08 };
      await settle(target);
      await move({ ...target, longitude: 10.46 });
      expect(isCompact()).toBe(true);
    });

    it('stays open when zooming in beside the center, but folds when the view leaves the old one', async () => {
      await settle(farOut);
      now.mockReturnValue(1_060_000);
      await move({ latitude: 52.35, longitude: 9.75, latitudeDelta: 0.49, longitudeDelta: 0.4 });
      expect(isCompact()).toBe(false);
      await move({ latitude: 52.35, longitude: 9.6, latitudeDelta: 0.49, longitudeDelta: 0.4 });
      expect(isCompact()).toBe(true);
    });
  });

  it('answers zooming and locating with a light vibration', async () => {
    mockParams = {};
    await render(<MapScreen />);
    for (const label of ['Karte vergrößern', 'Karte verkleinern', 'Standort freigeben und anzeigen']) {
      mockHaptic.mockClear();
      await fireEvent.press(screen.getByLabelText(label));
      expect(mockHaptic.mock.calls).toEqual([['mapControl']]);
    }
  });

  it('does not load details for a stamp that is already on the map', async () => {
    mockParams = { stampId: 'herzweg' };
    await render(<MapScreen />);
    expect(await screen.findByLabelText(/^149 • Altenauer Herzweg\. .*Details öffnen$/)).toBeTruthy();
    expect(mockStampDetailQuery).not.toHaveBeenCalledWith('herzweg');
  });

  it.each([
    [{ stampId: 'herzweg' }, 'Parken: 0,1 km Luftlinie • Parkplatz Mühlenberg'],
    [{ parkingId: 'mill' }, 'Stempel: 149 • Altenauer Herzweg • 0,1 km Luftlinie'],
  ])('marks the offline distance as straight line without a walking time', async (params, text) => {
    mockIsOnline = false;
    mockParams = params;
    await render(<MapScreen />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByLabelText(`. ${text}. Details öffnen`, { exact: false })).toBeTruthy();
  });

  it('shows a calculated walking route without the straight-line hint', async () => {
    jest.mocked(fetchRouteMetrics).mockResolvedValueOnce({
      distanceKm: 5.4, durationMinutes: 81, elevationGainMeters: 120, elevationLossMeters: 80,
    });
    mockParams = { stampId: 'herzweg' };
    await render(<MapScreen />);
    expect(await screen.findByText('Parken: 5,4 km • ↑120 m ↓80 m • Parkplatz Mühlenberg')).toBeTruthy();
  });

  it.each([
    ['stamp', { stampId: 'herzweg' }, 10.450126],
    ['relocated stamp', { stampId: 'oker' }, 10.47567],
    ['parking spot', { parkingId: 'mill' }, 10.449],
  ])('jumps to a requested %s without fitting all points first', async (_label, params, longitude) => {
    mockParams = params;
    await render(<MapScreen />);
    expect(mockFitToCoordinates).not.toHaveBeenCalled();
    expect(mockAnimateToRegion).toHaveBeenCalledTimes(1);
    expect(mockAnimateToRegion).toHaveBeenCalledWith(expect.objectContaining({ longitude }), 260);
  });

  it.each([
    ['relocated stamp', { stampId: 'oker' }, 10.47567],
    ['parking spot', { parkingId: 'mill' }, 10.449],
  ])('skips the overview while placeholder data lacks the requested %s', async (_label, params, longitude) => {
    mockParams = params;
    mockPlaceholder = true;
    const view = await render(<MapScreen />);
    expect(mockFitToCoordinates).not.toHaveBeenCalled();
    expect(mockAnimateToRegion).not.toHaveBeenCalled();

    mockPlaceholder = false;
    await view.rerender(<MapScreen />);
    expect(mockFitToCoordinates).not.toHaveBeenCalled();
    expect(mockAnimateToRegion).toHaveBeenCalledWith(expect.objectContaining({ longitude }), 260);
  });

  it('waits for a relocated stamp that is still loading, but fits all points when it cannot be loaded', async () => {
    mockParams = { stampId: 'oker' };
    mockStampDetailQuery.mockReturnValue({ isLoading: true });
    const view = await render(<MapScreen />);
    expect(mockFitToCoordinates).not.toHaveBeenCalled();

    mockStampDetailQuery.mockReturnValue({ isLoading: false });
    await view.rerender(<MapScreen />);
    expect(mockFitToCoordinates).toHaveBeenCalledTimes(1);
    // MapKit adds both paddings, so the overview must keep the same total inset.
    expect(mockMapPadding).toEqual({ top: 0, right: 16, bottom: 0, left: 16 });
    expect(mockFitToCoordinates.mock.calls[0][1].edgePadding).toEqual({ top: 180, right: 64, bottom: 128, left: 32 });
  });

  // Android snapshots the marker before an image child is loaded, which left only the number on the map.
  it('draws the pin of a group stamp on Android without an image that loads later', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    mockParams = {};
    mockGroup = { groupUserIds: ['user', 'friend'], selectedFriendIds: ['friend'], selectedMembers: [] };
    try {
      const view = await render(<MapScreen />);
      const marker = view.getByTestId('marker-stamp:herzweg');
      expect(within(marker).getByText('149')).toBeTruthy();
      expect(marker.queryAll((node) => Boolean(node.props.source))).toHaveLength(0);
      expect(marker.queryAll((node) => node.props.d === geometry.pinPath)).not.toHaveLength(0);
    } finally {
      platform.restore();
    }
  });
});

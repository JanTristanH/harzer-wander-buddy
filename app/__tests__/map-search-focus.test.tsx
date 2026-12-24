import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import MapScreen from '@/app/(tabs)/map';
import { getMapSheetBottomOffset } from '@/lib/tab-bar-layout';

const mockPlace = {
  placeId: 'goslar', name: 'Goslar Markt', formattedAddress: 'Markt, Goslar', latitude: 51.9, longitude: 10.4,
};
const mockAnimateToRegion = jest.fn();
const mockAnimateCamera = jest.fn();
const mockGetCamera = jest.fn();
let mockCompleteRegionChange: (region: object) => void;
const mockAttributionBottomOffset = jest.fn();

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
  const MockMap = mockReact.forwardRef(({ children, attributionBottomOffset, onRegionChangeComplete }: {
    children?: React.ReactNode; attributionBottomOffset?: number; onRegionChangeComplete: typeof mockCompleteRegionChange;
  }, ref: React.Ref<unknown>) => {
    mockAttributionBottomOffset(attributionBottomOffset);
    mockCompleteRegionChange = onRegionChangeComplete;
    mockReact.useImperativeHandle(ref, () => ({
      animateToRegion: mockAnimateToRegion, animateCamera: mockAnimateCamera, getCamera: mockGetCamera,
    }));
    return <View>{children}</View>;
  });
  MockMap.displayName = 'MockMap';
  return { __esModule: true, default: MockMap, Marker: () => null };
});
jest.mock('@/lib/api', () => ({
  fetchRouteMetrics: jest.fn(() => new Promise(() => undefined)),
  searchPlacesByName: jest.fn(() => Promise.resolve([mockPlace])),
}));
jest.mock('@/lib/auth', () => {
  const auth = { accessToken: 'token', canPerformWrites: true, isAuthenticated: true, logout: jest.fn() };
  return { useAuth: () => auth, useIdTokenClaims: () => ({ sub: 'user' }) };
});
jest.mock('@/lib/auth-actions', () => ({ useRequireSignInAction: () => jest.fn() }));
jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => ({ data: undefined }) }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOnline: true }) }));
jest.mock('@/lib/hiking-group', () => {
  const group = { groupUserIds: [], selectedFriendIds: [], selectedMembers: [] };
  return { useHikingGroup: () => group };
});
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => ({ isNative: false, canRecord: true }) }));
jest.mock('@/lib/queries', () => {
  const result = {
    data: {
      stamps: [
        { ID: 'brocken', kind: 'open-stamp', number: '9', name: 'Brockenhaus', latitude: 51.8, longitude: 10.6 },
        { ID: 'moltke', kind: 'open-stamp', number: '209', name: 'Moltkewarte', latitude: 51.5, longitude: 11.3 },
      ],
      parkingSpots: [],
    },
  };
  return { queryKeys: {}, useMapDataQuery: () => result, useGuestMapDataQuery: () => result, useStampDetailQuery: () => ({}) };
});
jest.mock('@/hooks/use-map-location', () => ({
  useMapLocation: () => ({ locationState: 'denied', handleUserLocationChange: jest.fn(), locateMe: jest.fn() }),
}));
jest.mock('@/hooks/use-reduce-motion', () => ({ useReduceMotion: () => true }));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/group-stamp-dialog', () => ({ GroupStampDialog: () => null }));
jest.mock('@/components/stamping-success-toast', () => ({ StampingSuccessToast: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 48, left: 0, right: 0 }),
}));

const searchInput = () => screen.getByLabelText('Stempelstellen und Parkplätze suchen');

async function search(query: string) {
  await fireEvent(searchInput(), 'focus');
  await fireEvent.changeText(searchInput(), query);
}

describe('Map search focus', () => {
  it('closes the open stamp sheet and shows only the newly chosen stamp', async () => {
    await render(<MapScreen />);
    await search('Moltkewarte');
    await fireEvent.press(screen.getByText('209 • Moltkewarte'));
    expect(screen.getByLabelText(/^209 • Moltkewarte\. .*Details öffnen$/)).toBeTruthy();

    await fireEvent(searchInput(), 'focus');
    expect(screen.queryByLabelText(/Moltkewarte\. /)).toBeNull();

    await fireEvent.changeText(searchInput(), 'Brockenhaus');
    await fireEvent.press(screen.getByText('9 • Brockenhaus'));
    expect(screen.getByLabelText(/^9 • Brockenhaus\. .*Details öffnen$/)).toBeTruthy();
    expect(screen.queryByLabelText(/Moltkewarte\. /)).toBeNull();
    expect(mockAnimateToRegion).toHaveBeenLastCalledWith(expect.objectContaining({ longitude: 10.6 }), 260);
  });

  it('closes the sheet of an external place but keeps the query', async () => {
    await render(<MapScreen />);
    await search('Goslar');
    await fireEvent.press(await screen.findByText('Goslar Markt'));
    expect(screen.getByText('In Google Maps öffnen')).toBeTruthy();

    await fireEvent(searchInput(), 'focus');
    expect(screen.queryByText('In Google Maps öffnen')).toBeNull();
    expect(searchInput().props.value).toBe('Goslar Markt');
  });
});

describe('Map filter layout', () => {
  it('ends above the system navigation and keeps the actions outside the scrolling options', async () => {
    await render(<MapScreen />);
    await fireEvent.press(screen.getByLabelText('Kartenfilter öffnen'));

    const area = StyleSheet.flatten(screen.getByTestId('map-filter-area').props.style);
    expect(area.position).toBe('absolute');
    expect(area.bottom).toBeGreaterThan(48);

    const options = within(screen.getByTestId('map-filter-options'));
    expect(options.getByLabelText('Parkplätze anzeigen')).toBeTruthy();
    for (const action of ['Alle Filter entfernen', 'Fertig']) {
      expect(options.queryByText(action)).toBeNull();
      expect(screen.getByText(action)).toBeTruthy();
    }
  });
});

describe('Map search combined with filters', () => {
  const filterHint = /Aktive Filter blenden passende Kartenpunkte aus/;

  async function toggleStamps() {
    await fireEvent.press(screen.getByLabelText(/^Kartenfilter öffnen/));
    await fireEvent.press(screen.getByLabelText('Stempelstellen anzeigen'));
    await fireEvent.press(screen.getByLabelText('Kartenfilter schließen'));
  }

  it('names the filters only when they hide a matching point', async () => {
    await render(<MapScreen />);
    await toggleStamps();
    await search('209');
    expect(screen.getByText(filterHint)).toBeTruthy();
    expect(screen.queryByText(/Keine Treffer/)).toBeNull();

    await fireEvent.changeText(searchInput(), '999');
    expect(screen.queryByText(filterHint)).toBeNull();
    expect(screen.getByText(/Keine Treffer/)).toBeTruthy();

    await toggleStamps();
    await fireEvent.changeText(searchInput(), '209');
    expect(screen.queryByText(filterHint)).toBeNull();
    expect(screen.getByText('209 • Moltkewarte')).toBeTruthy();
  });

  it('keeps external places next to the filter hint', async () => {
    await render(<MapScreen />);
    await toggleStamps();
    await search('Moltkewarte');
    expect(await screen.findByText('Goslar Markt')).toBeTruthy();
    expect(screen.getByText(filterHint)).toBeTruthy();
  });

  it('shows the remaining search in the filter dialog until both are reset', async () => {
    await render(<MapScreen />);
    await search('209');
    await fireEvent.press(screen.getByLabelText('Kartenfilter öffnen'));
    expect(screen.getByText(/Suche „209“ ist noch aktiv/)).toBeTruthy();

    await fireEvent.press(screen.getByText('Alles zurücksetzen'));
    expect(searchInput().props.value).toBe('');
    expect(screen.queryByText(/ist noch aktiv/)).toBeNull();
    expect(screen.getByText('Alle Filter entfernen')).toBeTruthy();
  });
});

describe('Map selection when filters change', () => {
  const sheet = () => screen.queryByLabelText(/^209 • Moltkewarte\. .*Details öffnen$/);

  const filterOption = (name: string) => within(screen.getByTestId('map-filter-options')).getByRole('button', { name });

  async function selectStampAndOpenFilters() {
    await render(<MapScreen />);
    await search('209');
    await fireEvent.press(screen.getByText('209 • Moltkewarte'));
    expect(sheet()).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Kartenfilter öffnen'));
  }

  it('closes the sheet for good when a filter hides the selected stamp', async () => {
    await selectStampAndOpenFilters();
    await fireEvent.press(filterOption('Besucht'));
    expect(sheet()).toBeNull();

    await fireEvent.press(screen.getByText(/^(Alle Filter entfernen|Alles zurücksetzen)$/));
    expect(sheet()).toBeNull();
  });

  it('keeps the sheet while the selected stamp still matches', async () => {
    await selectStampAndOpenFilters();
    await fireEvent.press(filterOption('Unbesucht'));
    await fireEvent.press(screen.getByLabelText('Parkplätze anzeigen'));
    expect(sheet()).toBeTruthy();
  });
});

describe('Map orientation reset', () => {
  const resetButton = () => screen.queryByLabelText('Kartenausrichtung zurücksetzen');
  const moveCamera = async (camera: { heading: number; pitch: number }) => {
    mockGetCamera.mockResolvedValue(camera);
    await act(async () => mockCompleteRegionChange({ latitude: 51.8, longitude: 10.6, latitudeDelta: 0.1, longitudeDelta: 0.1 }));
  };

  it.each([
    ['tilted', { heading: 0, pitch: 35 }],
    ['rotated', { heading: 325, pitch: 0 }],
    ['tilted and rotated', { heading: 40, pitch: 35 }],
  ])('offers the reset on a %s map and keeps center and zoom', async (_name, camera) => {
    await render(<MapScreen />);
    await moveCamera({ heading: 0, pitch: 0 });
    expect(resetButton()).toBeNull();

    await moveCamera(camera);
    await fireEvent.press(resetButton()!);
    expect(mockAnimateCamera).toHaveBeenLastCalledWith({ heading: 0, pitch: 0 }, { duration: 220 });
    expect(resetButton()).toBeNull();
  });

  it('stays below the top controls when they grow', async () => {
    await render(<MapScreen />);
    await moveCamera({ heading: 0, pitch: 35 });
    const controls = screen.getByTestId('map-top-controls');
    const controlsTop = StyleSheet.flatten(controls.props.style).top;
    const resetTop = () => StyleSheet.flatten(screen.getByTestId('map-orientation-reset').props.style).top;
    expect(resetTop()).toBeGreaterThanOrEqual(controlsTop + 48 + 10 + 48);

    await fireEvent(controls, 'layout', { nativeEvent: { layout: { height: 140 } } });
    expect(resetTop()).toBeGreaterThanOrEqual(controlsTop + 140);
  });
});

describe('Map credits', () => {
  it('stay above an open stamp sheet and return to their place when it closes', async () => {
    await render(<MapScreen />);
    expect(mockAttributionBottomOffset).toHaveBeenLastCalledWith(undefined);

    await search('Moltkewarte');
    await fireEvent.press(screen.getByText('209 • Moltkewarte'));
    const sheet = screen.getByLabelText(/^209 • Moltkewarte\. .*Details öffnen$/).parent!;
    await fireEvent(sheet, 'layout', { nativeEvent: { layout: { height: 170 } } });
    expect(mockAttributionBottomOffset.mock.lastCall[0]).toBeGreaterThanOrEqual(getMapSheetBottomOffset(48) + 170);

    await fireEvent(searchInput(), 'focus');
    expect(mockAttributionBottomOffset).toHaveBeenLastCalledWith(undefined);
  });
});

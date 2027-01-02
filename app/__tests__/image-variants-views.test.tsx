import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { Alert, Dimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ParkingDetailScreen from '@/app/parking/[id]';
import ProfileTimelineScreen from '@/app/profile/timeline/[userId]';
import StampDetailScreen from '@/app/stamps/[id]';
import TourDetailScreen from '@/app/tours/[id]/index';

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
};

const mockParams: Record<string, string> = { id: 'item-1', userId: 'self', edit: '1' };

const mockRouter = {
  back: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  setParams: jest.fn(),
};
const mockQueryClient = {
  getQueriesData: () => [],
  setQueryData: jest.fn(),
  invalidateQueries: jest.fn(),
};
const mockStretchyHeader = {
  backgroundStyle: {},
  didPull: { current: false },
  gesture: {},
  onScroll: jest.fn(),
  scrollRef: jest.fn(),
  onScrollBeginDrag: jest.fn(),
  onScrollEndDrag: jest.fn(),
};

jest.mock('@/lib/offline-map-storage', () => ({ listOfflineMaps: async () => [] }));
jest.mock('@/lib/config', () => ({
  appConfig: { backendUrl: 'http://localhost:4004', authMode: 'basic' },
}));
jest.mock('@/lib/static-website', () => ({ isStaticWebsite: false }));
const mockOpenTab = jest.fn();
jest.mock('@/hooks/use-open-tab', () => ({ useOpenTab: () => mockOpenTab }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePreventRemove: () => jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('expo-router/react-navigation', () => ({
  useIsFocused: () => true,
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => mockQueryClient,
}));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock('expo-linking', () => ({
  createURL: (path: string) => `hwb://${path}`,
}));
jest.mock('@react-native-community/datetimepicker', () => function MockDateTimePicker() {
  return null;
});
jest.mock('react-native-markdown-display', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return function MockMarkdown({ children }: { children?: React.ReactNode }) {
    return React.createElement(Text, null, children);
  };
});
jest.mock('react-native-gesture-handler', () => {
  const gesture = new Proxy({}, { get: (_target, _key, receiver) => () => receiver });
  return {
    Gesture: { Pan: () => gesture, Native: () => gesture, Simultaneous: () => gesture },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const mock = require('react-native-reanimated/mock');
  return {
    ...mock,
    useSharedValue: (initial: unknown) => React.useRef(mock.useSharedValue(initial)).current,
    useReducedMotion: () => false,
  };
});
jest.mock('@/hooks/use-stretchy-header', () => ({
  useStretchyHeader: () => mockStretchyHeader,
}));
jest.mock('@/components/maps/map-primitives', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: React.forwardRef(function MockMap(props: object, _ref: unknown) {
      return React.createElement(View, props);
    }),
    Marker: View,
    Polyline: View,
  };
});
jest.mock('@/components/tour-screen', () => ({
  __esModule: true,
  default: ({ Editor }: { Editor: React.ComponentType }) => {
    const React = require('react');
    return React.createElement(Editor);
  },
}));
jest.mock('@/components/tour-gpx-export', () => ({ TourGpxExport: () => null }));
jest.mock('@/components/group-selector', () => ({ GroupSelector: () => null }));
jest.mock('@/components/group-stamp-dialog', () => ({ GroupStampDialog: () => null }));
jest.mock('@/components/detail-overflow-menu', () => ({ DetailOverflowMenu: () => null }));
jest.mock('@/components/friends-list', () => ({ FriendsList: () => null }));
jest.mock('@/components/stamp-notices-section', () => ({ StampNoticesSection: () => null }));
jest.mock('@/components/current-position-distance-section', () => ({
  CurrentPositionDistanceSection: () => null,
}));
jest.mock('@/components/stamp-press-stage', () => ({
  StampPressStage: () => null,
}));
jest.mock('@/components/stamping-success-toast', () => ({ StampingSuccessToast: () => null }));
jest.mock('@/components/badge-ui', () => ({ BadgeButton: () => null }));
jest.mock('@/components/profile-view', () => ({
  ProfileErrorState: () => null,
  ProfileLoadingState: () => null,
}));
const MOCK_AUTH = {
  accessToken: 'test-token',
  canPerformWrites: true,
  currentUserProfile: { id: 'user-1', name: 'Alex' },
  isAuthenticated: true,
  isOffline: false,
  logout: jest.fn(),
};
const MOCK_CLAIMS = { sub: 'user-1' };
const MOCK_ADMIN = { isAdmin: false };
const MOCK_GROUP = {
  groupUserIds: ['user-1'],
  selectedFriendIds: [],
  selectedMembers: [],
  groupMembers: [],
};
const MOCK_OFFLINE_VISITS = {
  pendingVisits: [],
  getPendingStampState: () => null,
  queueCreateVisit: jest.fn(),
};
const MOCK_OFFLINE_NOTES = {
  entries: [],
  pendingNotesByStampId: {},
  queueUpsertNote: jest.fn(),
};
const MOCK_PROFILE_QUERY = {
  data: {
    name: 'Alex',
    stampings: [
      {
        id: 'visit-1',
        stampId: 'stamp-1',
        stampNumber: '12',
        stampName: 'Brocken',
        visitedAt: '2026-04-10T10:00:00Z',
        heroImageUrl: '/odata/v4/api/Attachments(timeline-1)/content',
      },
    ],
  },
  error: null,
  isPending: false,
  isFetching: false,
  refetch: jest.fn(),
};
const MOCK_USER_PROFILE_QUERY = {
  data: null,
  error: null,
  isPending: false,
  isFetching: false,
  refetch: jest.fn(),
};
const MOCK_PARKING_QUERY = {
  data: {
    parking: {
      ID: 'parking-1',
      name: 'Wanderparkplatz Torfhaus',
      description: 'Grosser Parkplatz',
      image: '/odata/v4/api/Attachments(parking-hero)/content',
      latitude: 51.801,
      longitude: 10.538,
    },
    nearbyStamps: [
      {
        ID: 'stamp-2',
        number: '136',
        name: 'Eckersprung',
        distanceKm: 1.4,
        durationMinutes: 18,
        heroImageUrl: '/odata/v4/api/Attachments(parking-neighbor)/content',
      },
    ],
    nearbyParking: [],
  },
  error: null,
  isPending: false,
  isFetching: false,
  refetch: jest.fn(),
};
const MOCK_STAMP_QUERY = {
  data: {
    stamp: {
      ID: 'stamp-1',
      number: '9',
      name: 'Brockenhaus',
      description: 'Auf dem Brocken',
      heroImageUrl: '/odata/v4/api/Attachments(stamp-hero)/content',
      hasVisited: true,
      latitude: 51.799,
      longitude: 10.616,
    },
    nearbyStamps: [
      {
        ID: 'stamp-2',
        number: '10',
        name: 'Heinrichshoehe',
        distanceKm: 1.2,
        durationMinutes: 15,
        heroImageUrl: '/odata/v4/api/Attachments(stamp-neighbor)/content',
      },
    ],
    nearbyParking: [],
    myVisits: [],
    friendVisits: [],
    myNote: null,
  },
  error: null,
  isPending: false,
  isFetching: false,
  refetch: jest.fn(),
};
const MOCK_ROUTE_QUERY = {
  data: null,
  error: null,
  isFetching: false,
  refetch: jest.fn(),
};
const MOCK_TOUR_QUERY = {
  data: {
    tour: {
      ID: 'tour-1',
      name: 'Brockenrunde',
      createdBy: 'user-1',
      distance: 5200,
      duration: 4200,
      stampCount: 1,
      newStampCountForUser: 1,
    },
    path: [
      {
        ID: 'path-1',
        rank: 1,
        travelTime: {
          fromPoi: 'stamp-1',
          toPoi: 'stamp-1',
          distance: 0,
          duration: 0,
          elevationGain: 0,
          elevationLoss: 0,
        },
      },
    ],
  },
  error: null,
  isPending: false,
  isFetching: false,
  refetch: jest.fn(),
};
const MOCK_MAP_QUERY = {
  data: {
    stamps: [
      {
        ID: 'stamp-1',
        number: '9',
        name: 'Brockenhaus',
        latitude: 51.799,
        longitude: 10.616,
        heroImageUrl: '/odata/v4/api/Attachments(tour-waypoint)/content',
        hasVisited: false,
      },
    ],
    parkingSpots: [],
  },
};
const MOCK_MUTATION = { isPending: false, mutateAsync: jest.fn() };

jest.mock('@/lib/connectivity', () => ({
  useConnectivity: () => ({ isOffline: false, isConnected: true }),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => MOCK_AUTH,
  useIdTokenClaims: () => MOCK_CLAIMS,
  useAdminAccess: () => MOCK_ADMIN,
}));
jest.mock('@/lib/auth-actions', () => ({
  useRequireSignInAction: () => () => true,
}));
jest.mock('@/lib/hiking-group', () => ({
  useHikingGroup: () => MOCK_GROUP,
}));
jest.mock('@/lib/offline-visits', () => ({
  useOfflineVisits: () => ({ ...MOCK_OFFLINE_VISITS, entries: [] }),
}));
jest.mock('@/lib/offline-notes', () => ({
  useOfflineNotes: () => MOCK_OFFLINE_NOTES,
}));
jest.mock('@/lib/map-marker-images.generated', () => ({
  getPreGeneratedMapMarkerImageSource: () => 1,
  getPreGeneratedMapMarkerFallbackImageSource: () => 1,
}));

jest.mock('@/lib/queries', () => ({
  queryKeys: {
    stampsOverview: () => ['stamps'],
    profileOverview: () => ['profile'],
    stampDetail: (id: string) => ['stamp', id],
    mapData: () => ['map'],
  },
  useAuthorizedRequest: () => jest.fn(),
  useStampBookletsQuery: () => ({ data: undefined }),
  useStampVisitsByBookletQuery: () => ({ data: undefined }),
  useProfileOverviewQuery: () => MOCK_PROFILE_QUERY,
  useUserProfileOverviewQuery: () => MOCK_USER_PROFILE_QUERY,
  useParkingDetailQuery: () => MOCK_PARKING_QUERY,
  useStampDetailQuery: () => MOCK_STAMP_QUERY,
  useRouteToStampFromPositionQuery: () => MOCK_ROUTE_QUERY,
  useTourDetailQuery: () => MOCK_TOUR_QUERY,
  useMapDataQuery: () => MOCK_MAP_QUERY,
  useDeleteTourMutation: () => MOCK_MUTATION,
  useUpdateTourNameMutation: () => MOCK_MUTATION,
  useUpdateTourByPOIListMutation: () => MOCK_MUTATION,
}));

function renderWithSafeArea(element: React.ReactElement) {
  return render(<SafeAreaProvider initialMetrics={INITIAL_METRICS}>{element}</SafeAreaProvider>);
}

function getAttachmentImageSources(tree: Awaited<ReturnType<typeof render>>) {
  return tree
    .container.queryAll((node) => Boolean(node.props.source))
    .map((node) => node.props.source)
    .filter(
      (source): source is { uri: string; cacheKey: string; headers?: Record<string, string> } =>
        Boolean(source && typeof source === 'object' && typeof source.uri === 'string' && source.uri.includes('/Attachments('))
    );
}

test('ProfileTimelineScreen requests 128px attachment thumbnails with AVIF/WebP Accept header', async () => {
  const tree = await renderWithSafeArea(<ProfileTimelineScreen />);
  const sources = getAttachmentImageSources(tree);

  expect(sources).toEqual([
    {
      uri: 'http://localhost:4004/odata/v4/api/Attachments(timeline-1)/content?w=128',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(timeline-1)/content?w=128',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    },
  ]);
});

test('ParkingDetailScreen requests 1024px hero and 128px neighbor thumbnails', async () => {
  const tree = await renderWithSafeArea(<ParkingDetailScreen />);
  const sources = getAttachmentImageSources(tree);

  expect(sources).toEqual([
    {
      uri: 'http://localhost:4004/odata/v4/api/Attachments(parking-hero)/content?w=1024',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(parking-hero)/content?w=1024',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    },
    {
      uri: 'http://localhost:4004/odata/v4/api/Attachments(parking-neighbor)/content?w=128',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(parking-neighbor)/content?w=128',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    },
  ]);
});

test('StampDetailScreen swipes only own photos and counts nearby photos separately', async () => {
  const stamp: Record<string, unknown> = MOCK_STAMP_QUERY.data.stamp;
  stamp.photos = [{ url: 'https://example.org/own-2.jpg', caption: 'Zweites Foto' }];
  try {
    const tree = await renderWithSafeArea(<StampDetailScreen />);
    expect(tree.getAllByLabelText(/^Foto \d von \d ansehen$/)).toHaveLength(2);
    await fireEvent.press(tree.getByLabelText('Foto 2 von 2 ansehen'));
    expect(tree.getAllByText('2 / 2')).toHaveLength(1);
    await fireEvent.scroll(tree.getByLabelText('Foto der Stempelstelle'), {
      nativeEvent: {
        contentOffset: { x: 2 * Dimensions.get('window').width, y: 0 },
        contentSize: { width: 3 * Dimensions.get('window').width, height: 800 },
        layoutMeasurement: { width: Dimensions.get('window').width, height: 800 },
      },
    });
    expect(tree.getByText('1 / 1')).toBeTruthy();
    expect(tree.queryByText('3 / 3')).toBeNull();
  } finally {
    delete stamp.photos;
  }
});

test('StampDetailScreen requests 1024px hero, full-resolution zoomable carousel, and 128px neighbor thumbnails', async () => {
  const tree = await renderWithSafeArea(<StampDetailScreen />);
  const initialSources = getAttachmentImageSources(tree);

  expect(initialSources).toEqual([
    {
      uri: 'http://localhost:4004/odata/v4/api/Attachments(stamp-hero)/content?w=1024',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(stamp-hero)/content?w=1024',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    },
    {
      uri: 'http://localhost:4004/odata/v4/api/Attachments(stamp-neighbor)/content?w=128',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(stamp-neighbor)/content?w=128',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    },
  ]);

  await fireEvent.press(tree.getByLabelText('Fotos ansehen'));

  const carouselSources = getAttachmentImageSources(tree);
  expect(carouselSources.filter((s) => s.uri.includes('stamp-hero'))).toEqual([
    {
      uri: 'http://localhost:4004/odata/v4/api/Attachments(stamp-hero)/content?w=1024',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(stamp-hero)/content?w=1024',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    },
    {
      uri: 'http://localhost:4004/odata/v4/api/Attachments(stamp-hero)/content',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(stamp-hero)/content',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    },
  ]);
});

test('StampDetailScreen reserves space for previous visits while showing placeholder data', async () => {
  const loaded = await renderWithSafeArea(<StampDetailScreen />);
  expect(loaded.queryByText('Meine bisherigen Besuche', { includeHiddenElements: true })).toBeNull();
  await loaded.unmount();

  Object.assign(MOCK_STAMP_QUERY, { isFetching: true, isPlaceholderData: true });
  try {
    const placeholder = await renderWithSafeArea(<StampDetailScreen />);
    await fireEvent.press(placeholder.getByRole('tab', { name: 'Meine Besuche' }));
    expect(placeholder.getByText('Meine bisherigen Besuche')).toBeTruthy();
    // Hidden sample text sizes the skeletons like the real "Bearbeiten" pill and visit date.
    expect(placeholder.getByText('Bearbeiten', { includeHiddenElements: true })).toBeTruthy();
    expect(placeholder.queryByText('Bearbeiten')).toBeNull();
    // Without a visit count from the list data, reserve one row.
    expect(placeholder.getAllByTestId('visit-skeleton', { includeHiddenElements: true })).toHaveLength(1);
    await placeholder.unmount();

    Object.assign(MOCK_STAMP_QUERY.data.stamp, { myVisitCount: 3 });
    const severalVisits = await renderWithSafeArea(<StampDetailScreen />);
    expect(severalVisits.getAllByTestId('visit-skeleton', { includeHiddenElements: true })).toHaveLength(3);
    await severalVisits.unmount();

    // The detail loads at most 200 visits, so the skeleton never reserves more rows than it shows.
    Object.assign(MOCK_STAMP_QUERY.data.stamp, { myVisitCount: 201 });
    const manyVisits = await renderWithSafeArea(<StampDetailScreen />);
    expect(manyVisits.getAllByTestId('visit-skeleton', { includeHiddenElements: true })).toHaveLength(200);
    await manyVisits.unmount();

    Object.assign(MOCK_STAMP_QUERY.data.stamp, { hasVisited: false });
    const notVisited = await renderWithSafeArea(<StampDetailScreen />);
    await fireEvent.press(notVisited.getByRole('tab', { name: 'Meine Besuche' }));
    expect(notVisited.getByText('Noch kein Besuch gestempelt.')).toBeTruthy();
    expect(notVisited.queryByTestId('visit-skeleton', { includeHiddenElements: true })).toBeNull();
    await notVisited.unmount();
  } finally {
    Object.assign(MOCK_STAMP_QUERY, { isFetching: false, isPlaceholderData: false });
    Object.assign(MOCK_STAMP_QUERY.data.stamp, { hasVisited: true, myVisitCount: undefined });
  }
});

test('StampDetailScreen shows umlaut-correct fallback texts when the stamp has no description', async () => {
  const originalDescription = MOCK_STAMP_QUERY.data.stamp.description;
  try {
    Object.assign(MOCK_STAMP_QUERY.data.stamp, { description: '' });
    const tree = await renderWithSafeArea(<StampDetailScreen />);
    expect(tree.getByText('Keine Beschreibung für diese Stempelstelle verfügbar.')).toBeTruthy();
    await fireEvent.press(tree.getByRole('tab', { name: 'Meine Besuche' }));
    expect(tree.getByText('Noch keine Freundesbesuche für diese Stelle.')).toBeTruthy();
  } finally {
    Object.assign(MOCK_STAMP_QUERY.data.stamp, { description: originalDescription });
  }
});

test('StampDetailScreen keeps an unsaved note draft and visit editing when switching tabs', async () => {
  Object.assign(MOCK_STAMP_QUERY.data, { myVisits: [{ ID: 'visit-1', visitedAt: '2026-04-10T10:00:00Z' }] });
  try {
    const tree = await renderWithSafeArea(<StampDetailScreen />);
    await fireEvent.press(tree.getByRole('tab', { name: 'Meine Besuche' }));
    await fireEvent.press(tree.getByText('Bearbeiten'));
    await fireEvent.changeText(tree.getByPlaceholderText(/Deine persönliche Notiz/), 'Schöner Ausblick');

    await fireEvent.press(tree.getByRole('tab', { name: 'Übersicht' }));
    expect(tree.getByText('Auf dem Brocken')).toBeTruthy();
    expect(tree.queryByDisplayValue('Schöner Ausblick')).toBeNull();

    await fireEvent.press(tree.getByRole('tab', { name: 'Meine Besuche' }));
    expect(tree.getByDisplayValue('Schöner Ausblick')).toBeTruthy();
    expect(tree.getByText('Fertig')).toBeTruthy();
  } finally {
    Object.assign(MOCK_STAMP_QUERY.data, { myVisits: [] });
  }
});

test('discarding a note for the map really drops it, in case a page below keeps the screen open', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    const tree = await renderWithSafeArea(<StampDetailScreen />);
    await fireEvent.press(tree.getByRole('tab', { name: 'Meine Besuche' }));
    await fireEvent.changeText(tree.getByPlaceholderText(/Deine persönliche Notiz/), 'Schöner Ausblick');
    await fireEvent.press(tree.getByText('Auf Karte anzeigen'));
    expect(mockOpenTab).not.toHaveBeenCalled();
    await act(async () => alert.mock.calls[0][2]!.find((button) => button.text === 'Verwerfen')!.onPress!());
    expect(mockOpenTab).toHaveBeenCalledWith({ pathname: '/(tabs)/map', params: { stampId: expect.any(String), mapRequest: expect.any(String) } });
    expect(tree.queryByDisplayValue('Schöner Ausblick')).toBeNull();
  } finally {
    alert.mockRestore();
  }
});

test('guests get one sign-in hint and no tabs or locked sections', async () => {
  Object.assign(MOCK_AUTH, { isAuthenticated: false, accessToken: null });
  try {
    const stamp = await renderWithSafeArea(<StampDetailScreen />);
    expect(stamp.getByText('Auf dem Brocken')).toBeTruthy();
    expect(stamp.getAllByText(/angemeldet|melde dich an/i)).toHaveLength(1);
    expect(stamp.queryByRole('tab')).toBeNull();
    expect(stamp.queryByText('Stempel in der Nähe')).toBeNull();
    // The bottom bar already offers the sign-in action.
    expect(stamp.queryByText('Anmelden')).toBeNull();
    await stamp.unmount();

    const parking = await renderWithSafeArea(<ParkingDetailScreen />);
    expect(parking.getAllByText(/angemeldet|melde dich an/i)).toHaveLength(1);
    expect(parking.getAllByText('Anmelden')).toHaveLength(1);
    expect(parking.queryByText('Stempel in der Nähe')).toBeNull();
  } finally {
    Object.assign(MOCK_AUTH, { isAuthenticated: true, accessToken: 'test-token' });
  }
});

test('TourDetailScreen requests 128px waypoint artwork thumbnails', async () => {
  const tree = await renderWithSafeArea(<TourDetailScreen />);
  await fireEvent.press(await tree.findByLabelText(/ • /));
  const sources = getAttachmentImageSources(tree);

  expect(sources.length).toBeGreaterThanOrEqual(1);
  for (const source of sources) {
    expect(source).toEqual({
      uri: 'http://localhost:4004/odata/v4/api/Attachments(tour-waypoint)/content?w=128',
      cacheKey: 'http://localhost:4004/odata/v4/api/Attachments(tour-waypoint)/content?w=128',
      headers: { Authorization: 'Basic test-token', Accept: 'image/avif,image/webp,*/*' },
    });
  }
});

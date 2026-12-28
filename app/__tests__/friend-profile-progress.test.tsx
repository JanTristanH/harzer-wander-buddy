import React from 'react';
import { render } from '@testing-library/react-native';
import FriendProfileScreen from '@/app/profile/[userId]';
import type { ProfileViewModel } from '@/components/profile-view';

const mockProfile = jest.fn((_props: unknown) => null);
jest.mock('@/components/profile-view', () => ({ ProfileView: (props: unknown) => mockProfile(props) }));
jest.mock('@/components/detail-overflow-menu', () => ({}));
jest.mock('@/components/auth-locked-state', () => ({}));
jest.mock('@/lib/api', () => ({}));
jest.mock('expo-router', () => ({ useRouter: () => ({}), useLocalSearchParams: () => ({ userId: 'friend' }) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
jest.mock('@/lib/hiking-group', () => ({ useHikingGroup: () => ({ selectedFriendIds: [] }) }));
jest.mock('@/lib/auth', () => ({
  useAdminAccess: () => ({}), useAuth: () => ({ isAuthenticated: true }), useIdTokenClaims: () => ({ sub: 'self' }),
}));
jest.mock('@/lib/queries', () => ({
  useStampBookletsQuery: () => ({}),
  useUserProfileOverviewQuery: () => ({ data: {
    userId: 'friend', name: 'Alex', relationship: 'friend', friends: [], latestVisits: [],
    visitedCount: 1, completionPercent: 50, sharedVisitedCount: 0,
    stampBuckets: { shared: 1, friendOnly: 1, meOnly: 0, neither: 1 },
    stampComparisons: [
      { stamp: { ID: 'a', number: '1' }, userVisited: true, meVisited: false },
      { stamp: { ID: 'b', number: '2' }, userVisited: false, meVisited: false },
      { stamp: { ID: 'c', number: 'S', stampType: 'special' }, userVisited: true, meVisited: true },
    ],
  } }),
}));

test('a shared special stamp belongs in the comparison but not in regular progress', async () => {
  await render(<FriendProfileScreen />);
  const { data } = mockProfile.mock.calls[0][0] as { data: ProfileViewModel };
  expect(data.stats.map(stat => stat.value)).toEqual(['1', '50%', '0']);
  expect(data.stampItems).toHaveLength(2);
  expect(data.stampChips.map(chip => chip.label)).toEqual(expect.arrayContaining(['Besucht 2', 'Gemeinsam 1']));
});

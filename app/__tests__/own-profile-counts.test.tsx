import React from 'react';
import { render } from '@testing-library/react-native';
import OwnProfileScreen from '@/components/profile/own-profile-screen';
import type { ProfileViewModel } from '@/components/profile-view';

const mockProfile = jest.fn((_props: unknown) => null);
jest.mock('@/components/profile-view', () => ({ ProfileView: (props: unknown) => mockProfile(props) }));
jest.mock('@/components/booklet-scanner', () => ({}));
jest.mock('@/components/auth-locked-state', () => ({}));
jest.mock('@/components/legal-links', () => ({}));
jest.mock('@/components/page-shell', () => ({ useBuddyBack: () => jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({}) }));
jest.mock('expo-router/react-navigation', () => ({ useIsFocused: () => true, useScrollToTop: jest.fn() }));
jest.mock('@/lib/auth', () => ({
  useAdminAccess: () => ({}), useAuth: () => ({ isAuthenticated: true }), useIdTokenClaims: () => ({ sub: 'self' }),
}));
jest.mock('@/lib/queries', () => ({
  useStampBookletsQuery: () => ({}), usePendingNoticeBadge: () => null,
  useProfileOverviewQuery: () => ({ data: {
    name: 'Alex', friends: [], latestVisits: [], friendCount: 0,
    visitedCount: 0, completionPercent: 0, openCount: 1, totalCount: 1,
    stamps: [
      { ID: 'a', number: '1', hasVisited: false },
      { ID: 'b', number: 'S', stampType: 'special', hasVisited: true },
      { ID: 'c', number: 'S', stampType: 'special', hasVisited: false },
    ],
  } }),
}));

test('profile filters count the listed special stamps even when regular progress is zero', async () => {
  await render(<OwnProfileScreen />);
  const { data } = mockProfile.mock.calls[0][0] as { data: ProfileViewModel };
  expect(data.stats[0].value).toBe('0');
  expect(data.stampItems).toHaveLength(1);
  expect(data.stampChips.map(chip => chip.label)).toEqual(['Besucht: 1', 'Unbesucht: 2', 'Alle: 3']);
});

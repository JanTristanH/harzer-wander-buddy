import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import BadgeDetailScreen from '@/app/profile/badges/[id]';
import { BadgeProfileSection } from '@/components/badge-profile-section';
import type { BadgeAlbum } from '@/lib/badge-types';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: { id: string; userId?: string };
let mockAlbums: Record<string, BadgeAlbum>;
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, canGoBack: () => true, back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/components/auth-guard', () => ({ AuthGuard: ({ children }: React.PropsWithChildren) => children }));
jest.mock('@/components/reward-preview', () => ({ RewardPreview: () => null }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isOffline: false }), useIdTokenClaims: () => ({ sub: 'me' }) }));
jest.mock('@/lib/queries', () => ({
  useAuthorizedRequest: () => jest.fn(),
  useUserProfileOverviewQuery: () => ({ data: { name: 'Anna Berg' } }),
}));
jest.mock('@/lib/badges', () => ({
  useBadgeAlbum: (userId = 'me') => ({ data: mockAlbums[userId], error: null, refetch: jest.fn() }),
}));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }));

const badge = (id: string, name: string, own?: { unlocked: boolean; current: number }) => ({
  id, name, category: 'Leistung', frame: id, icon: 'feather' as const, condition: `Bedingung ${name}`,
  unlocked: own?.unlocked ?? true, acquiredAt: null, titles: [], required: [],
  progress: own ? [{ label: 'Gesamtstempel', current: own.current, total: 16 }] : [],
});
const selection = (featured: string[]) => ({ featured, title: '', frame: '' });

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: 'silver', userId: 'anna' };
  mockAlbums = {
    me: { entries: [badge('silver', 'Silber', { unlocked: false, current: 9 })], selection: selection([]), selectionChanged: false },
    anna: { entries: [badge('silver', 'Silber'), badge('bronze', 'Bronze')], selection: selection(['silver', 'bronze']), selectionChanged: false },
  };
});

test('explains what the other person achieved and keeps the own progress apart', async () => {
  await render(<BadgeDetailScreen />);
  expect(screen.getByText('Abzeichen von Anna')).toBeTruthy();
  expect(screen.getByText('✓ Anna hat es erreicht')).toBeTruthy();
  expect(screen.getByText('Dafür hat Anna gesammelt')).toBeTruthy();
  expect(screen.getByText('Du hast dieses Abzeichen noch nicht erreicht.')).toBeTruthy();
  expect(screen.getByText('Gesamtstempel · 9 / 16')).toBeTruthy();

  await fireEvent.press(screen.getByText('Mein Fortschritt im Detail'));
  expect(mockPush).toHaveBeenCalledWith('/profile/badges/silver');
  await fireEvent.press(screen.getByLabelText('Bronze von Anna ansehen'));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/profile/badges/[id]', params: { id: 'bronze', userId: 'anna' } });
});

test('claims nothing about a badge the server does not share, for example after a block', async () => {
  mockAlbums.anna = { entries: [], selection: selection([]), selectionChanged: false };
  await render(<BadgeDetailScreen />);
  expect(screen.getByText('Anna zeigt dieses Abzeichen nicht im Profil.')).toBeTruthy();
  expect(screen.queryByText(/hat es erreicht/)).toBeNull();
});

test('a profile opens its badges for its owner', async () => {
  const other = await render(<BadgeProfileSection album={mockAlbums.anna} own={false} userId="anna" />);
  await fireEvent.press(screen.getByLabelText('Silber ansehen'));
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/profile/badges/[id]', params: { id: 'silver', userId: 'anna' } });
  await other.unmount();
  await render(<BadgeProfileSection album={mockAlbums.anna} own userId="me" />);
  await fireEvent.press(screen.getByLabelText('Silber ansehen'));
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/profile/badges/[id]', params: { id: 'silver' } });
});

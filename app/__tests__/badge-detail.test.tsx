import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import BadgeDetailScreen from '@/app/profile/badges/[id]';

const mockPush = jest.fn();
let mockAlbum: unknown;
jest.mock('@/hooks/use-open-tab', () => ({ useOpenTab: () => jest.fn() }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, canGoBack: () => true, back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'bronze' }),
}));
jest.mock('@/components/auth-guard', () => ({ AuthGuard: ({ children }: React.PropsWithChildren) => children }));
jest.mock('@/components/reward-preview', () => ({ RewardPreview: () => null }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isOffline: false }), useIdTokenClaims: () => ({ sub: 'me' }) }));
jest.mock('@/lib/queries', () => ({ useAuthorizedRequest: () => jest.fn() }));
jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => ({ data: mockAlbum, error: null, refetch: jest.fn() }) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }));

const album = (unlocked: boolean, featured: string[] = []) => ({
  entries: [{
    id: 'bronze', name: 'Bronze', category: 'Leistung', frame: 'bronze', icon: 'feather',
    condition: '8 unterschiedliche reguläre Stempelstellen.', unlocked, acquiredAt: null, titles: [],
    progress: [{ label: 'Gesamtstempel', current: unlocked ? 8 : 7, total: 8 }], required: [],
  }],
  selection: { featured, title: '', frame: '' },
  selectionChanged: false,
});

beforeEach(() => mockPush.mockClear());

test('offers an unlocked badge for the profile once, right below its date', async () => {
  mockAlbum = album(true);
  await render(<BadgeDetailScreen />);
  const texts = screen.getAllByText(/./).map((node) => node.props.children);
  expect(texts.indexOf('Abzeichen im Profil anzeigen')).toBeLessThan(texts.indexOf('Voraussetzung'));
  await fireEvent.press(screen.getByText('Abzeichen im Profil anzeigen'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/profile/badges/customize', params: { badge: 'bronze' } });
});

test('says when the badge is already in the profile, and offers nothing while it is locked', async () => {
  mockAlbum = album(true, ['bronze']);
  const view = await render(<BadgeDetailScreen />);
  expect(screen.getByText('Dieses Abzeichen ist in deinem Profil zu sehen.')).toBeTruthy();
  expect(screen.queryByText('Abzeichen im Profil anzeigen')).toBeNull();
  await view.unmount();

  mockAlbum = album(false);
  await render(<BadgeDetailScreen />);
  expect(screen.queryByText('Abzeichen im Profil anzeigen')).toBeNull();
  expect(screen.queryByText('Profil bearbeiten')).toBeNull();
});

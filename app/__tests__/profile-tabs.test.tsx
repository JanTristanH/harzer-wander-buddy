import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ProfileView, type ProfileViewModel } from '@/components/profile-view';

jest.mock('@/lib/auth', () => ({ useAuth: () => ({}) }));
jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => ({}) }));
jest.mock('@/components/badge-profile-section', () => ({ BadgeProfileSection: () => null }));
jest.mock('@/components/badge-artwork', () => ({ badgeCrownSpace: () => 0, ProfileAvatar: () => null }));
jest.mock('@/components/profile/advanced-settings', () => ({ AdvancedSettings: () => null }));
jest.mock('@/components/profile/technical-details', () => ({ TechnicalDetails: () => null }));
jest.mock('@/components/profile/install-app-banner', () => ({ InstallAppBanner: () => null }));
jest.mock('@/components/profile-image-viewer', () => ({ ProfileImageViewer: () => null }));

const data: ProfileViewModel = {
  mode: 'user', name: 'Jörg', subtitle: 'Befreundet', stats: [],
  latestVisits: [], latestVisitsEmptyText: 'Keine Besuche',
  stampChips: [], activeStampChip: 'visited', onSelectStampChip: jest.fn(),
  stampItems: [], onStampPress: jest.fn(), emptyStampText: 'Keine Stempel',
};

test('foreign profiles separate visits and comparison and keep the search across switches', () => {
  render(<ProfileView data={data} />);
  expect(screen.getByText('Keine Besuche')).toBeTruthy();
  expect(screen.queryByText('Keine Stempel')).toBeNull();
  fireEvent.press(screen.getByText('Stempelvergleich'));
  expect(screen.queryByText('Keine Besuche')).toBeNull();
  fireEvent.changeText(screen.getByPlaceholderText('Stempelstelle suchen'), 'Höhe');
  fireEvent.press(screen.getByText('Übersicht'));
  fireEvent.press(screen.getByText('Stempelvergleich'));
  expect(screen.getByDisplayValue('Höhe')).toBeTruthy();
});

test('own profile still shows both sections together', () => {
  render(<ProfileView data={{ ...data, mode: 'self' }} />);
  expect(screen.queryByText('Stempelvergleich')).toBeNull();
  expect(screen.getByText('Keine Besuche')).toBeTruthy();
  expect(screen.getByText('Keine Stempel')).toBeTruthy();
});

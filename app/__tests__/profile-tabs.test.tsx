import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ProfileView, type ProfileViewModel } from '@/components/profile-view';

jest.mock('@/lib/auth', () => ({ useAuth: () => ({}) }));
jest.mock('@/lib/badges', () => ({ useBadgeAlbum: () => ({}) }));
jest.mock('@/components/badge-profile-section', () => ({ BadgeProfileSection: () => null }));
jest.mock('@/components/badge-artwork', () => ({ ProfileAvatar: () => null }));
jest.mock('@/components/newsletter-consent-card', () => ({ NewsletterConsentCard: () => null }));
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

test('foreign profiles separate visits and comparison and keep the search across switches', async () => {
  await render(<ProfileView data={data} />);
  expect(screen.getByText('Keine Besuche')).toBeTruthy();
  expect(screen.queryByText('Keine Stempel')).toBeNull();
  await fireEvent.press(screen.getByText('Stempelvergleich'));
  expect(screen.queryByText('Keine Besuche')).toBeNull();
  await fireEvent.changeText(screen.getByPlaceholderText('Stempelstelle suchen'), 'Höhe');
  await fireEvent.press(screen.getByText('Übersicht'));
  await fireEvent.press(screen.getByText('Stempelvergleich'));
  expect(screen.getByDisplayValue('Höhe')).toBeTruthy();
});

test('own profile keeps its actions in the matching tab and admin notices on the first one', async () => {
  await render(<ProfileView data={{ ...data, mode: 'self', footerButtons: [
    { key: 'admin', tab: 'overview', label: 'Admin', badge: '2 offene Meldungen', onPress: jest.fn() },
    { key: 'logout', tab: 'settings', tone: 'danger', label: 'Ausloggen', onPress: jest.fn() },
  ] }} />);
  expect(screen.getByText('Keine Besuche')).toBeTruthy();
  expect(screen.getByText('2 offene Meldungen')).toBeTruthy();
  expect(screen.queryByText('Keine Stempel')).toBeNull();
  expect(screen.queryByText('Ausloggen')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: 'Stempel' }));
  expect(screen.getByText('Keine Stempel')).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Einstellungen' }));
  expect(screen.getByText('Ausloggen')).toBeTruthy();
  expect(screen.queryByText('Keine Stempel')).toBeNull();
});

test('hidden visits show one hint instead of stats, visits and comparison, even after the comparison was open', async () => {
  const stats = [{ label: 'Besucht', value: '0' }];
  const { rerender } = await render(<ProfileView data={{ ...data, stats }} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Stempelvergleich' }));
  await rerender(<ProfileView data={{ ...data, stats, visitsHiddenText: 'Nur für Freunde' }} />);
  expect(screen.getAllByText('Nur für Freunde')).toHaveLength(1);
  expect(screen.queryByRole('tab')).toBeNull();
  for (const text of ['Besucht', 'Keine Besuche', 'Keine Stempel']) expect(screen.queryByText(text)).toBeNull();
});

test('comparison keeps long names and visit states accessible', async () => {
  const name = 'Maximiliane von der Eckertalsperre-Harzgebirge';
  await render(<ProfileView data={{
    ...data,
    name,
    stampChips: [{ key: 'visited', label: 'Besucht 1' }],
    stampItems: [{
      kind: 'compare', stamp: { ID: '1', number: '1', name: 'Eckertalsperre' },
      meVisited: false, otherVisited: true,
    }],
  }} />);

  await fireEvent.press(screen.getByRole('tab', { name: 'Stempelvergleich' }));

  expect(screen.getByRole('tab', { name: 'Stempelvergleich', selected: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Besucht 1', selected: true })).toBeTruthy();
  expect(screen.getByLabelText('Du: nicht besucht')).toBeTruthy();
  expect(screen.getByLabelText(`${name}: besucht`)).toBeTruthy();
});

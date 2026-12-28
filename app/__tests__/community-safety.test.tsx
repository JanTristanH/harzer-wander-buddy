import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import CommunitySafetyScreen from '@/app/community-safety';
import { blockUser, fetchMyBlocks, reportUser } from '@/lib/api';

const mockAuth = { isAuthenticated: true, getValidAccessToken: async () => 'token' };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-router', () => ({ useRouter: () => ({}), useLocalSearchParams: () => ({ userId: 'target-id' }) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ cancelQueries: jest.fn(), clear: jest.fn() }) }));
jest.mock('@/lib/query-persistence', () => ({ clearPersistedQueryCache: jest.fn() }));
jest.mock('@/lib/api', () => ({
  fetchMyBlocks: jest.fn(async () => [{ toUser: 'blocked-id', name: 'Max' }]),
  fetchSafetyProfiles: async () => [{ ID: 'target-id', name: 'Lina', picture: 'https://example.test/fox.png' }],
  reportUser: jest.fn(),
  blockUser: jest.fn(),
}));

it.each(['Melden', 'Blockieren'])('%s behält das Profil nur bei einem Fehler', async mode => {
  const report = mode === 'Melden';
  const action = report ? reportUser : blockUser;
  jest.mocked(action).mockRejectedValueOnce(new Error('Fehler')).mockResolvedValueOnce('Erfolg');
  await render(<CommunitySafetyScreen />);
  await screen.findByText('Lina');
  expect(screen.getByText('Max')).toBeTruthy();
  expect(screen.queryByText(/target-id|blocked-id/)).toBeNull();
  if (report) {
    expect(screen.getByLabelText('Profilbild von Lina')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Grund der Meldung'), 'Grund');
  } else {
    await fireEvent.press(screen.getByLabelText('Blockieren'));
    expect(screen.queryByLabelText('Profilbild von Lina')).toBeNull();
  }
  const submit = async () => await fireEvent.press(screen.getByText(report ? 'Inhalt melden' : 'Profil blockieren'));
  await submit();
  await screen.findByText('Fehler');
  expect(screen.getByText('Lina')).toBeTruthy();
  if (report) expect(screen.getByDisplayValue('Grund')).toBeTruthy();
  await submit();
  await screen.findByText('Erfolg');
  expect(action).toHaveBeenCalledWith('token', 'target-id', ...(report ? ['Grund'] : []));
  expect(screen.getByLabelText('Profil suchen').props.value).toBe('');
  expect(screen.queryByDisplayValue('Grund')).toBeNull();
  expect(screen.queryByText('Profil wechseln')).toBeNull();
});

it('zeigt einen Ladefehler der Blockierungen statt „keine“', async () => {
  jest.mocked(fetchMyBlocks).mockRejectedValueOnce(new Error('503'));
  await render(<CommunitySafetyScreen />);
  await screen.findByText('Blockierungen konnten nicht geladen werden.');
  expect(screen.queryByText('Keine Blockierungen.')).toBeNull();
});

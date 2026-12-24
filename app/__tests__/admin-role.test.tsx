import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { AdminRoleControl } from '@/components/admin-role';
import { getAdminRole, setAdminRole } from '@/lib/api';

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ accessToken: 'token', canPerformWrites: true, isOffline: false }),
}));
jest.mock('@/lib/api', () => ({ getAdminRole: jest.fn(), setAdminRole: jest.fn() }));

test('role changes require confirmation and use the previously displayed account', async () => {
  const role = { subject: 'subject', email: 'tom@example.org', enabled: false };
  jest.mocked(getAdminRole).mockResolvedValue(role);
  jest.mocked(setAdminRole).mockResolvedValueOnce({ ...role, enabled: true }).mockResolvedValueOnce(role);
  const view = await render(<AdminRoleControl userId="tom" />);
  await fireEvent.press(await view.findByText('Zum Admin ernennen'));
  await fireEvent.press(view.getByText('Abbrechen'));
  expect(setAdminRole).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText('Zum Admin ernennen'));
  await fireEvent.press(view.getByText('Ja, zum Admin ernennen'));
  await fireEvent.press(await view.findByText('Adminrechte entziehen'));
  expect(setAdminRole).toHaveBeenCalledWith('token', 'tom', 'subject', true);
  await fireEvent.press(view.getByText('Ja, Rechte entziehen'));
  expect(await view.findByText('Mitglied · tom@example.org')).toBeTruthy();
  expect(setAdminRole).toHaveBeenLastCalledWith('token', 'tom', 'subject', false);
});

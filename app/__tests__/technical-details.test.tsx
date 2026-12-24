import { fireEvent, render, screen } from '@testing-library/react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import React from 'react';
import { Platform } from 'react-native';

import { TechnicalDetails } from '@/components/profile/technical-details';
import { useServerInfoQuery } from '@/lib/queries';

jest.mock('@/lib/queries', () => ({ useServerInfoQuery: jest.fn() }));
const mockServerInfoQuery = useServerInfoQuery as jest.Mock;

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    nativeAppVersion: '1.5.2',
    expoConfig: { version: '1.5.3' },
  },
}));
jest.mock('expo-application', () => ({ nativeBuildVersion: '42' }));
jest.mock('expo-updates', () => ({
  channel: 'preview',
  runtimeVersion: '1.5.2',
  updateId: '67c9f34e-e701-45dc-a29e-5a686409d204',
  isEnabled: true,
  isEmbeddedLaunch: false,
}));

const originalPlatform = Platform.OS;
beforeEach(() => {
  mockServerInfoQuery.mockReturnValue({
    data: { version: '2.8.0', serverTime: '2026-10-15T10:30:45Z' },
    isFetching: false,
    isError: false,
  });
  Object.assign(Platform, { OS: 'ios' });
  Object.assign(Constants, {
    nativeAppVersion: '1.5.2',
  });
  Object.assign(Updates, {
    channel: 'preview',
    runtimeVersion: '1.5.2',
    updateId: '67c9f34e-e701-45dc-a29e-5a686409d204',
    isEnabled: true,
    isEmbeddedLaunch: false,
  });
});
afterAll(() => {
  Object.assign(Platform, { OS: originalPlatform });
});

async function expand() {
  await fireEvent.press(screen.getByRole('button', { name: /Technische Details/ }));
}

it('does not present native Expo metadata as web update information', async () => {
  Object.assign(Platform, { OS: 'web' });
  await render(<TechnicalDetails />);
  await expand();
  expect(screen.queryByText('42')).toBeNull();
  expect(screen.getByText('1.5.3')).toBeTruthy();
  expect(screen.queryByText('preview')).toBeNull();
  expect(screen.queryByText('Expo Update')).toBeNull();
  expect(screen.getByText('Web-App')).toBeTruthy();
  expect(screen.getAllByText('In der Web-App nicht verfügbar').length).toBeGreaterThan(0);
});

it('loads server metadata only while expanded and formats the server timestamp', async () => {
  await render(<TechnicalDetails />);
  expect(mockServerInfoQuery).toHaveBeenLastCalledWith(false);
  await expand();
  expect(mockServerInfoQuery).toHaveBeenLastCalledWith(true);
  expect(screen.getByText('2.8.0')).toBeTruthy();
  expect(screen.getByText(new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium', timeStyle: 'long',
  }).format(new Date('2026-10-15T10:30:45Z')))).toBeTruthy();
});

it('handles loading and failed server requests without hiding the app metadata', async () => {
  Object.assign(Platform, { OS: 'android' });
  mockServerInfoQuery.mockReturnValue({ isFetching: true });
  const { rerender } = await render(<TechnicalDetails />);
  await expand();
  expect(screen.getAllByText('Wird geladen…')).toHaveLength(2);
  mockServerInfoQuery.mockReturnValue({ isFetching: false, isError: true });
  await rerender(<TechnicalDetails />);
  expect(screen.getAllByText('Nicht verfügbar')).toHaveLength(2);
  expect(screen.getByText('42')).toBeTruthy();
});

import React from 'react';
import { Alert, StyleSheet } from 'react-native';
import ProfileEdit from '@/app/profile/edit';
import ProfileCustomize from '@/app/profile/customize';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import Customize from '@/app/profile/badges/customize';
import { saveBadgeProfile, updateCurrentUserProfile, uploadProfileImage } from '@/lib/api';
let mockLeaveGuard: { active: boolean; onPrevented: (event: { repeat: () => void }) => void };
const mockDisableLeaveGuard = jest.fn();
const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockClient = {
  invalidateQueries: jest.fn().mockResolvedValue(undefined),
};
const mockProfile = {
  id: 'user-1',
  name: 'Alex',
  picture: '/avatar.jpg',
  roles: ['User'],
};
let mockAuth: any;
let mockParams: Record<string, string> = {};
const mockSetProfile = jest.fn();
const entry = (id: string, name: string, unlocked = true) => ({
  id,
  name,
  frame: id,
  unlocked,
  category: 'Leistungsabzeichen',
  icon: 'feather',
  condition: 'Stempel sammeln',
  acquiredAt: null,
  progress: [{ label: 'Gesamtstempel', current: 32, total: 222 }],
  required: [],
  titles: [],
});
const mockAlbum = {
  entries: [
    entry('gold', 'Gold'),
    entry('silver', 'Silber'),
    entry('king', 'Wanderkönig', false),
    entry('emperor', 'Wanderkaiser', false),
  ],
  selection: { featured: ['gold'], title: 'wanderer', frame: 'gold' },
  selectionChanged: false,
};
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-router', () => ({
  usePreventRemove: (active: boolean, onPrevented: typeof mockLeaveGuard.onPrevented) => { mockLeaveGuard = { active, onPrevented }; return mockDisableLeaveGuard; },
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (callback: any) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => mockClient,
}));
jest.mock('@/lib/badges', () => ({
  useBadgeAlbum: () => ({ data: mockAlbum, error: null, refetch: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => mockAuth,
  useIdTokenClaims: () => ({ sub: 'user-1' }),
}));
jest.mock('@/lib/queries', () => ({
  useAuthorizedRequest: () => (fn: any) => fn('token'),
  queryKeys: { profileOverview: (id: string) => ['profile', id] },
}));
jest.mock('@/lib/api', () => ({
  saveBadgeProfile: jest.fn(),
  uploadProfileImage: jest.fn(),
  updateCurrentUserProfile: jest.fn(),
}));
jest.mock('@/components/auth-guard', () => ({
  AuthGuard: ({ children }: any) => children,
}));
const mockNoInsets = { top: 0, right: 0, bottom: 0, left: 0 };
let mockWindowInsets = mockNoInsets;
jest.mock('react-native-safe-area-context', () => {
  const ReactLib = require('react');
  // Like a nested provider below the offline banner: the screen itself sees no top inset.
  const Insets = ReactLib.createContext(mockNoInsets);
  return {
    SafeAreaProvider: ({ children, initialMetrics }: any) =>
      ReactLib.createElement(Insets.Provider, { value: initialMetrics?.insets ?? mockNoInsets }, children),
    get initialWindowMetrics() {
      return { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: mockWindowInsets };
    },
    useSafeAreaInsets: () => ReactLib.useContext(Insets),
  };
});
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }));
jest.mock('@/components/badge-artwork', () => ({ BadgeArtwork: () => null, badgeCrownSpace: () => 0, ProfileAvatar: () => null }));
jest.mock('@/components/badge-ui', () => {
  const React = require('react');
  const { View, Text, Pressable } = require('react-native');
  return {
    useBadgeStyles: () => ({}),
    BadgePage: ({ children, footer }: any) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    BadgeButton: ({ children, onPress, disabled }: any) => (
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        accessibilityState={{ disabled: !!disabled }}
        onPress={onPress}
      >
        <Text>{children}</Text>
      </Pressable>
    ),
    BadgeLoadState: () => null,
  };
});
beforeEach(() => {
  mockWindowInsets = mockNoInsets;
  mockParams = {};
  jest.clearAllMocks();
  mockAuth = {
    currentUserProfile: mockProfile,
    setCurrentUserProfile: mockSetProfile,
    canPerformWrites: true,
    isOffline: false,
  };
  (saveBadgeProfile as jest.Mock).mockResolvedValue(mockAlbum);
  (updateCurrentUserProfile as jest.Mock).mockResolvedValue({
    name: 'Bergfreundin',
  });
});
test('selects and uploads a photo on the same screen as the name and badge controls', async () => {
  jest
    .mocked(ImagePicker.launchImageLibraryAsync)
    .mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:/photo.jpg', fileName: 'photo.jpg', mimeType: 'image/jpeg' }],
    } as any);
  jest.mocked(uploadProfileImage).mockResolvedValue({ url: '/new-photo.jpg' } as any);
  await render(<Customize />);
  await fireEvent.press(screen.getByLabelText('Profilbild ändern'));
  await waitFor(() => expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByText('Profilbild groß ansehen')).toBeTruthy());
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  await waitFor(() =>
    expect(uploadProfileImage).toHaveBeenCalledWith('token', {
      uri: 'file:/photo.jpg',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
    })
  );
  await waitFor(() =>
    expect(updateCurrentUserProfile).toHaveBeenCalledWith(
      'token',
      { name: 'Alex', picture: '/new-photo.jpg' },
      'user-1'
    )
  );
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({ allowsEditing: true, aspect: [1, 1] }));
});
test('selects a badge through a plus slot and saves inline name with real profile and badge APIs', async () => {
  await render(<Customize />);
  await fireEvent.changeText(await screen.findByLabelText('Anzeigename'), 'Bergfreundin');
  await fireEvent.press(screen.getByLabelText('Profilabzeichen 2 hinzufügen'));
  await fireEvent.press(screen.getByLabelText('Silber'));
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  await waitFor(() =>
    expect(saveBadgeProfile).toHaveBeenCalledWith('token', {
      featured: ['gold', 'silver'],
      title: 'wanderer',
      frame: 'gold',
    })
  );
  expect(updateCurrentUserProfile).toHaveBeenCalledWith(
    'token',
    { name: 'Bergfreundin' },
    'user-1'
  );
  expect(mockSetProfile).toHaveBeenCalledWith({
    ...mockProfile,
    name: 'Bergfreundin',
  }, false);
  expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/profile');
});
test('keeps the badge picker inside the window safe area even when the screen sees no inset', async () => {
  mockWindowInsets = { top: 48, right: 0, bottom: 24, left: 0 };
  await render(<Customize />);
  await fireEvent.press(await screen.findByLabelText('Profilabzeichen 2 hinzufügen'));
  expect(screen.getByText('Abzeichen aussuchen')).toBeTruthy();
  const style = StyleSheet.flatten(screen.getByTestId('badge-picker-backdrop').props.style);
  expect(style.paddingTop).toBe(62);
  expect(style.paddingBottom).toBe(38);
});
test('disables offline saving and slot edits', async () => {
  mockAuth = { ...mockAuth, isOffline: true, canPerformWrites: false };
  await render(<Customize />);
  await screen.findByLabelText('Anzeigename');
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  expect(saveBadgeProfile).not.toHaveBeenCalled();
  expect(updateCurrentUserProfile).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Profilabzeichen 2 hinzufügen')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Rahmen ändern' })).toBeDisabled();
});
test('preserves an unsaved inline name during background profile refresh', async () => {
  const { rerender } = await render(<Customize />);
  await fireEvent.changeText(await screen.findByLabelText('Anzeigename'), 'Unsaved');
  mockAuth = {
    ...mockAuth,
    currentUserProfile: { ...mockProfile, name: 'Background' },
  };
  await rerender(<Customize />);
  expect(screen.getByLabelText('Anzeigename').props.value).toBe('Unsaved');
});
test('reports a partial save instead of pretending both requests succeeded', async () => {
  (saveBadgeProfile as jest.Mock).mockRejectedValue(new Error('Server nicht erreichbar'));
  await render(<Customize />);
  await fireEvent.changeText(await screen.findByLabelText('Anzeigename'), 'Bergfreundin');
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  await screen.findByText(/Name und Profilbild gespeichert.*noch nicht gespeichert/);
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

test('cancelling the system picker keeps the current picture without requesting library access', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: true, assets: null });
  await render(<Customize />);
  await screen.findByText('Profilbild groß ansehen');
  await fireEvent.press(screen.getByLabelText('Profilbild ändern'));
  await waitFor(() => expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled());
  expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  expect(screen.getByText('Profilbild groß ansehen')).toBeTruthy();
  expect(uploadProfileImage).not.toHaveBeenCalled();
});

test('failed uploads keep the draft and allow retry without saving badges prematurely', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/retry.jpg' }] } as any);
  jest.mocked(uploadProfileImage).mockRejectedValueOnce(new Error('Upload fehlgeschlagen')).mockResolvedValue({ url: '/retry.jpg' } as any);
  await render(<Customize />);
  await fireEvent.press(screen.getByLabelText('Profilbild ändern'));
  await waitFor(() => expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled());
  await fireEvent.changeText(screen.getByLabelText('Anzeigename'), 'Neuer Name');
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  await screen.findByText('Upload fehlgeschlagen');
  expect(screen.getByLabelText('Anzeigename').props.value).toBe('Neuer Name');
  expect(saveBadgeProfile).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  await waitFor(() => expect(saveBadgeProfile).toHaveBeenCalled());
  expect(uploadProfileImage).toHaveBeenCalledTimes(2);
});

test('all profile editing entry points use the same screen', () => {
  expect(ProfileEdit).toBe(Customize);
  expect(ProfileCustomize).toBe(Customize);
});


test('warns before discarding changes from the unified editor', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<Customize />);
  await fireEvent.changeText(await screen.findByLabelText('Anzeigename'), 'Ungespeichert');
  expect(mockLeaveGuard.active).toBe(true);
  const repeat = jest.fn();
  mockLeaveGuard.onPrevented({ repeat });
  expect(repeat).not.toHaveBeenCalled();
  const buttons = alert.mock.calls[0][2]!;
  buttons.find(button => button.text === 'Verwerfen')!.onPress!();
  expect(repeat).toHaveBeenCalledTimes(1);
  alert.mockRestore();
});

test('uses one photo action and marks the selected title explicitly', async () => {
  await render(<Customize />);
  await screen.findByLabelText('Anzeigename');
  expect(screen.queryByText('Profilbild auswählen')).toBeNull();
  expect(screen.getAllByLabelText('Profilbild ändern')).toHaveLength(1);
  expect(screen.getByRole('radio', { name: 'Wanderer' })).toBeChecked();
  expect(screen.getByText('✓ Wanderer')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'Kein Titel' }));
  expect(screen.getByRole('radio', { name: 'Kein Titel' })).toBeChecked();
  expect(screen.getByText('✓ Kein Titel')).toBeTruthy();
});

test('keeps frame and swapped badges together when retrying a failed save', async () => {
  (saveBadgeProfile as jest.Mock).mockRejectedValueOnce(new Error('Speichern fehlgeschlagen'));
  await render(<Customize />);
  await fireEvent.press(await screen.findByText('Rahmen ändern'));
  expect(screen.getByLabelText('Rahmen Wanderkönig')).toBeDisabled();
  await fireEvent.press(screen.getByLabelText('Rahmen Silber'));
  await fireEvent.press(screen.getByLabelText('Profilabzeichen 2 hinzufügen'));
  await fireEvent.press(screen.getByLabelText('Silber'));
  await fireEvent.press(screen.getByLabelText('Gold bearbeiten'));
  await fireEvent.press(screen.getByLabelText('Silber, Mit Platz 2 tauschen'));
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  await screen.findByText('Speichern fehlgeschlagen');
  expect(mockRouter.replace).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Änderungen speichern'));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  expect(mockDisableLeaveGuard).toHaveBeenCalledTimes(1);
  for (const attempt of [1, 2]) {
    expect(saveBadgeProfile).toHaveBeenNthCalledWith(attempt, 'token', {
      featured: ['silver', 'gold'], title: 'wanderer', frame: 'silver',
    });
  }
});

test('the profile shortcut opens the frame picker directly, but not offline', async () => {
  mockParams = { picker: 'frame' };
  const view = await render(<Customize />);
  await fireEvent.press(await screen.findByLabelText('Rahmen Silber'));
  expect(screen.queryByLabelText('Rahmen Silber')).toBeNull();
  await view.unmount();

  mockAuth = { ...mockAuth, isOffline: true };
  await render(<Customize />);
  await screen.findByLabelText('Anzeigename');
  expect(screen.queryByLabelText('Rahmen Silber')).toBeNull();
});

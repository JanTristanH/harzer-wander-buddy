import React from 'react';
import { act, fireEvent, renderAsync, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import OnboardingScreen from '@/app/onboarding';
import { clearOnboardingPlanDraft, readOnboardingPlanDraft, saveOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';
import { adoptGuestTourSuggestions, clearGuestTourSuggestions } from '@/lib/guest-tour-suggestions';
import { createFriendRequest, removeFriendship, searchUsers, type FriendsOverviewData, updateCurrentUserProfile, uploadProfileImage } from '@/lib/api';

const mockOverview: FriendsOverviewData = { currentUserId: 'test-user', friends: [], incomingRequests: [], outgoingRequests: [], friendCount: 0, incomingRequestCount: 0, outgoingRequestCount: 0 };
const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockRequestedVariant: string | undefined;
const mockComplete = jest.fn();
const mockSetProfile = jest.fn();
const mockQueryClient = { prefetchQuery: jest.fn().mockResolvedValue(undefined), setQueryData: jest.fn(), invalidateQueries: jest.fn() };
const mockClaims = { sub: 'test-user', name: 'Alex', picture: 'https://example.com/old.png' };
const mockProfile = { id: 'test-user', name: 'Alex', picture: mockClaims.picture };
const mockAuth = { accessToken: 'token', isAuthenticated: true, canPerformWrites: true,
  authError: null as string | null, configError: null as string | null,
  hasCompletedOnboarding: false, currentUserProfile: mockProfile, completeOnboarding: mockComplete, setCurrentUserProfile: mockSetProfile, logout: jest.fn() };

// jest-expo otherwise maps every bundled WebP to the same module ID.
jest.mock('@/assets/images/avatars/lynx.webp', () => 101);
jest.mock('@/assets/images/avatars/fox.webp', () => 102);

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace, push: mockPush }), useLocalSearchParams: () => ({ variant: mockRequestedVariant }), Redirect: () => null, Link: ({ children }: { children: React.ReactNode }) => { const { Text } = jest.requireActual('react-native'); return <Text>{children}</Text>; } }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@/components/onboarding-buddy', () => ({ OnboardingBuddy: () => null }));
jest.mock('@/lib/onboarding-plan-draft', () => ({
  clearOnboardingPlanDraft: jest.fn().mockResolvedValue(undefined),
  readOnboardingPlanDraft: jest.fn(),
  saveOnboardingPlanDraft: jest.fn(),
}));
jest.mock('@/lib/guest-tour-suggestions', () => ({
  adoptGuestTourSuggestions: jest.fn(),
  clearGuestTourSuggestions: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }));
// Like the real Asset on Android release builds: `uri` is not readable, only `localUri` is, and only after downloadAsync().
jest.mock('expo-asset', () => ({
  Asset: Object.assign(class Asset {}, {
    fromModule: () => {
      const asset = {
        uri: 'asset:/avatar.png',
        localUri: null as string | null,
        downloadAsync: async () => { asset.localUri = 'file:///cache/avatar.png'; return asset; },
      };
      return asset;
    },
  }),
}));
jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn(), launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-location', () => ({ getForegroundPermissionsAsync: jest.fn(), requestForegroundPermissionsAsync: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => mockQueryClient }));
jest.mock('@/lib/auth', () => ({ useIdTokenClaims: () => mockClaims, useAuth: () => mockAuth }));
jest.mock('@/lib/api', () => ({ updateCurrentUserProfile: jest.fn(), uploadProfileImage: jest.fn(), searchUsers: jest.fn(), createFriendRequest: jest.fn(), removeFriendship: jest.fn() }));
jest.mock('@/lib/queries', () => ({ useFriendsOverviewQuery: () => ({ data: mockOverview }), queryKeys: { stampsOverview: () => ['stamps'], profileOverview: () => ['profile'], friendsOverview: (id: string) => ['friends', id] }, fetchStampsOverviewData: jest.fn() }));
const mockBuildAuthenticatedImageSource = jest.fn(
  (uri: string, _token?: string | null, _options?: { width?: number }) => ({ uri })
);
jest.mock('@/lib/images', () => ({
  buildAuthenticatedImageSource: (uri: string, token?: string | null, options?: { width?: number }) =>
    mockBuildAuthenticatedImageSource(uri, token, options),
}));
jest.mock('@/components/booklet-scanner', () => {
  const { Pressable, Text, View } = jest.requireActual('react-native');
  return {
    BookletScanner: ({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) => (
      <View>
        <Pressable accessibilityRole="button" onPress={onClose}><Text>Scanner schließen</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={onSaved}><Text>Stempel importieren</Text></Pressable>
      </View>
    ),
  };
});
jest.mock('@/lib/config', () => ({ appConfig: { authMode: 'basic' } }));

beforeEach(() => {
  jest.clearAllMocks();
  mockRequestedVariant = undefined;
  mockAuth.authError = null;
  mockAuth.configError = null;
  mockAuth.canPerformWrites = true;
  mockAuth.isAuthenticated = true;
  mockAuth.hasCompletedOnboarding = false;
  mockAuth.currentUserProfile = mockProfile;
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue(null);
  jest.mocked(adoptGuestTourSuggestions).mockResolvedValue(false);
  mockOverview.outgoingRequests = [];
  (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false, status: 'undetermined' });
  (updateCurrentUserProfile as jest.Mock).mockImplementation(async (_token, updates) => updates);
  (uploadProfileImage as jest.Mock).mockResolvedValue({ url: 'https://example.com/new.png' });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

async function renderOnboarding() {
  return renderAsync(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
}

async function advance(label = 'Weiter') {
  const button = await screen.findByRole('button', { name: label });
  await act(async () => { fireEvent.press(button); });
}
function chooseStyle(name: RegExp) {
  fireEvent.press(screen.getByRole('radio', { name }));
}

async function reachStyles() {
  await advance('Beispielrunde ansehen');
  await advance('Meine Runde vorbereiten');
}

async function openProfileSetup() {
  await reachStyles();
  chooseStyle(/Ohne Vorgaben starten/);
  await advance('Weiter zum Profil');
}

async function openAvatarStep() {
  await renderOnboarding();
  await openProfileSetup();
  await advance();
}

test('guides through separate steps, validates the name and retains edits when going back', async () => {
  await renderOnboarding();
  expect(screen.queryByLabelText('Dein Anzeigename')).toBeNull();
  await openProfileSetup();
  fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), '');
  expect(screen.getByRole('button', { name: 'Weiter' })).toBeDisabled();
  fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), 'Wanderalex');
  await advance();
  expect(updateCurrentUserProfile).toHaveBeenCalledWith('token', { name: 'Wanderalex', picture: mockClaims.picture });
  fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByLabelText('Dein Anzeigename').props.value).toBe('Wanderalex');
});

test('none explicitly removes a provider picture without uploading', async () => {
  await openAvatarStep();
  expect(mockBuildAuthenticatedImageSource).toHaveBeenCalledWith(mockClaims.picture, 'token', { width: 256 });
  expect(screen.getAllByRole('radio')).toHaveLength(5);
  fireEvent.press(screen.getByRole('radio', { name: 'Kein Avatar' }));
  expect(screen.getByRole('radio', { name: 'Kein Avatar' })).toBeChecked();
  await advance();
  expect(updateCurrentUserProfile).toHaveBeenCalledWith('token', { name: 'Alex', picture: '' });
  expect(uploadProfileImage).not.toHaveBeenCalled();
});

test('uploads the chosen default avatar and preserves the selection on back navigation', async () => {
  await openAvatarStep();
  fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  await advance();
  expect(uploadProfileImage).toHaveBeenCalledWith('token', { uri: 'file:///cache/avatar.png', fileName: 'avatar-fox.webp', mimeType: 'image/webp' });
  expect(updateCurrentUserProfile).toHaveBeenCalledWith('token', { name: 'Alex', picture: 'https://example.com/new.png' });
  fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByRole('radio', { name: 'Fuchs' })).toBeChecked();
});

test('uploads the bundled default avatar from its downloaded local file, not the unreadable resource URI', async () => {
  await openAvatarStep();
  fireEvent.press(screen.getByRole('radio', { name: 'Luchs' }));
  await advance();
  const uploaded = (uploadProfileImage as jest.Mock).mock.calls[0][1];
  expect(uploaded.uri).toBe('file:///cache/avatar.png');
  expect(uploaded).not.toHaveProperty('bundledAsset');
});

test('shows the bundled image in the preview instead of the Android resource uri', async () => {
  await openAvatarStep();
  fireEvent.press(screen.getByRole('radio', { name: 'Luchs' }));
  const preview = screen.getByTestId('avatar-preview-image');
  expect(preview.props.source).toBe(require('@/assets/images/avatars/lynx.webp'));
  fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  expect(screen.getByTestId('avatar-preview-image').props.source).toBe(require('@/assets/images/avatars/fox.webp'));
});

test('failed upload retains the draft and prevents advancing, then allows retry', async () => {
  await openAvatarStep();
  (uploadProfileImage as jest.Mock).mockRejectedValueOnce(new Error('Upload fehlgeschlagen'));
  fireEvent.press(screen.getByRole('radio', { name: 'Luchs' }));
  await advance();
  expect(screen.getByRole('header', { name: 'Welcher Buddy bist du?' })).toBeTruthy();
  expect(screen.getByText('Upload fehlgeschlagen')).toBeTruthy();
  expect(mockComplete).not.toHaveBeenCalled();
  await advance();
  expect(screen.getByRole('header', { name: 'Das nächste Ziel ist ganz nah.' })).toBeTruthy();
});

test('optional steps can be skipped and completion only happens at the end', async () => {
  await openAvatarStep();
  await advance();
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  expect(mockComplete).not.toHaveBeenCalled();
  await advance('Zu den Stempelstellen');
  expect(mockComplete).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('denied location permission still allows completing onboarding', async () => {
  (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false, status: 'denied' });
  await openAvatarStep();
  await advance();
  await advance('Standort aktivieren');
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance('Zu den Stempelstellen');
  expect(mockComplete).toHaveBeenCalledTimes(1);
});


test('selects a personal photo and shows it in its tile before and after saving', async () => {
  (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/personal.jpg', fileName: 'personal.jpg', mimeType: 'image/jpeg' }] });
  await openAvatarStep();
  await act(async () => { fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' })); });
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Kein Avatar' })).not.toBeChecked();
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'file:/personal.jpg' });
  await advance();
  fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'https://example.com/new.png' });
});

test('reselects the existing provider photo after switching to another option without picking or uploading again', async () => {
  await openAvatarStep();
  fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: mockClaims.picture });
  fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  fireEvent.press(screen.getByRole('radio', { name: 'Kein Avatar' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  await advance();
  expect(uploadProfileImage).not.toHaveBeenCalled();
  expect(updateCurrentUserProfile).not.toHaveBeenCalled();
  expect(screen.getByRole('header', { name: 'Das nächste Ziel ist ganz nah.' })).toBeTruthy();
});

test('reselects a picked photo after saving without uploading it again', async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/personal.jpg', fileName: 'personal.jpg', mimeType: 'image/jpeg' }] });
  await openAvatarStep();
  await act(async () => { fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' })); });
  await advance();
  fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Luchs' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'https://example.com/new.png' });
  await advance();
  expect(uploadProfileImage).toHaveBeenCalledTimes(1);
  expect(updateCurrentUserProfile).toHaveBeenLastCalledWith('token', { name: 'Alex', picture: 'https://example.com/new.png' });
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
});

test('offers a profile picture that loads late as the existing photo', async () => {
  mockAuth.currentUserProfile = { ...mockProfile, picture: '' };
  const view = await renderOnboarding();
  await openProfileSetup();
  mockAuth.currentUserProfile = { ...mockProfile, picture: 'https://example.com/late.png' };
  await view.rerenderAsync(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
  await advance();
  fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'https://example.com/late.png' });
  fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
});

test('canceling the photo picker preserves the selected photo', async () => {
  (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: true });
  await openAvatarStep();
  fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  await act(async () => { fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' })); });
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Fuchs' })).not.toBeChecked();
});

test('refreshes inactive friends and profile caches after sending an onboarding request', async () => {
  (searchUsers as jest.Mock).mockResolvedValue([{ id: 'buddy', name: 'Wanderbuddy', visitedCount: 0, completionPercent: 0 }]);
  (createFriendRequest as jest.Mock).mockResolvedValue(undefined);
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance('Wanderbuddies finden');
  fireEvent.changeText(screen.getByPlaceholderText('Name oder Nutzername suchen'), 'buddy');
  await screen.findByText('Wanderbuddy');
  await act(async () => { fireEvent.press(screen.getByText('Anfrage')); });
  expect(createFriendRequest).toHaveBeenCalledWith('token', 'buddy');
  expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['friends', 'test-user'], refetchType: 'all' });
  expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['profile'], refetchType: 'all' });
});


test('onboarding marks the current user as Du and prevents self requests', async () => {
  (searchUsers as jest.Mock).mockResolvedValue([{ id: 'test-user', name: 'Alex', visitedCount: 0, completionPercent: 0 }]);
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance('Wanderbuddies finden');
  fireEvent.changeText(screen.getByPlaceholderText('Name oder Nutzername suchen'), 'Alex');
  await screen.findByText('Du');
  fireEvent.press(screen.getByText('Du'));
  expect(createFriendRequest).not.toHaveBeenCalled();
});

test('onboarding shows persisted requests with the shared recall action', async () => {
  mockOverview.outgoingRequests = [{ id: 'request', userId: 'buddy', friendshipId: 'friendship', name: 'Wanderbuddy' }];
  (removeFriendship as jest.Mock).mockResolvedValue(undefined);
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  expect(screen.getByText('Wanderbuddy')).toBeTruthy();
  fireEvent.press(screen.getByText('Zurueckrufen'));
  const confirmation = jest.mocked(Alert.alert).mock.calls.find((call) => call[0] === 'Anfrage zurueckrufen?');
  await act(async () => { confirmation![2]!.find((button) => button.text === 'Zurueckrufen')!.onPress!(); });
  expect(removeFriendship).toHaveBeenCalledWith('token', 'friendship');
});

function progressMax() {
  return screen.getByLabelText('Onboarding-Fortschritt').props.accessibilityValue.max;
}

test('A shows the chosen settings inline and continues into the profile within one progress bar', async () => {
  await renderOnboarding();
  expect(progressMax()).toBe(8);
  await reachStyles();
  expect(screen.getByRole('button', { name: 'Weiter zum Profil' })).toBeDisabled();
  chooseStyle(/Stempeljagd/);
  expect(screen.getByText('Bis zu 2 Std. Wanderzeit · mind. 2 Stempelstellen')).toBeTruthy();
  await advance('Weiter zum Profil');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
  expect(progressMax()).toBe(8);
  expect(mockComplete).not.toHaveBeenCalled();
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance('Zur Tourenplanung');
  expect(mockComplete).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { hikingStyle: 'collect' } });
});

test('the sample tour can be skipped and the profile steps still follow', async () => {
  await renderOnboarding();
  await advance('Beispielrunde überspringen');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
  expect(progressMax()).toBe(6);
  fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(progressMax()).toBe(8);
  await advance('Beispielrunde ansehen');
  await advance('Beispielrunde überspringen');
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance('Zu den Stempelstellen');
  expect(mockComplete).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('skipping and going back does not preselect a hiking style', async () => {
  await renderOnboarding();
  await advance('Beispielrunde überspringen');
  fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  await reachStyles();
  expect(screen.getByRole('radio', { name: /Ohne Vorgaben starten/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Weiter zum Profil' })).toBeDisabled();
});

test('a lost session during a profile step returns to the start instead of stranding the user', async () => {
  const unauthorized = Object.assign(new Error('expired'), { name: 'UnauthorizedError' });
  (updateCurrentUserProfile as jest.Mock).mockRejectedValueOnce(unauthorized);
  mockAuth.logout.mockImplementationOnce(async () => { mockAuth.isAuthenticated = false; mockAuth.canPerformWrites = false; });
  await renderOnboarding();
  await advance('Beispielrunde überspringen');
  fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), 'Neu');
  await advance();
  expect(mockAuth.logout).toHaveBeenCalled();
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Ohne Konto stöbern' })).toBeTruthy();
});

test('offline new accounts see why the name cannot be changed', async () => {
  mockAuth.canPerformWrites = false;
  await renderOnboarding();
  await advance('Beispielrunde überspringen');
  expect(screen.getByText('Deinen Namen kannst du nur mit einer Verbindung ändern.')).toBeTruthy();
});

test('returning accounts can still opt into profile setup from the plan step', async () => {
  mockAuth.hasCompletedOnboarding = true;
  await renderOnboarding();
  await reachStyles();
  chooseStyle(/Stempeljagd/);
  expect(progressMax()).toBe(3);
  await advance('Profil zuerst einrichten');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
  expect(progressMax()).toBe(8);
  fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(progressMax()).toBe(3);
});

test('a new account resuming a variant B draft walks through the profile and keeps its style', async () => {
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'b', style: 'explore' });
  await renderOnboarding();
  expect(await screen.findByText(/Bis zu 3 Std./)).toBeTruthy();
  expect(progressMax()).toBe(9);
  expect(saveOnboardingPlanDraft).toHaveBeenCalledWith({ variant: 'b', style: 'explore' }, 'test-user');
  jest.mocked(saveOnboardingPlanDraft).mockClear();
  await advance('Weiter zum Profil');
  expect(clearOnboardingPlanDraft).not.toHaveBeenCalled();
  expect(saveOnboardingPlanDraft).toHaveBeenCalledWith({ variant: 'b', style: 'explore' }, 'test-user');
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  expect(mockComplete).not.toHaveBeenCalled();
  await advance('Zur Tourenplanung');
  expect(mockComplete).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { hikingStyle: 'explore' } });
  expect(clearOnboardingPlanDraft).toHaveBeenCalled();
});

test('friend search closes when the session is lost', async () => {
  const unauthorized = Object.assign(new Error('expired'), { name: 'UnauthorizedError' });
  (searchUsers as jest.Mock).mockRejectedValue(unauthorized);
  mockAuth.logout.mockImplementation(async () => { mockAuth.isAuthenticated = false; mockAuth.canPerformWrites = false; });
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance('Wanderbuddies finden');
  await act(async () => { fireEvent.changeText(screen.getByPlaceholderText('Name oder Nutzername suchen'), 'buddy'); });
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
  expect(screen.queryByPlaceholderText('Name oder Nutzername suchen')).toBeNull();
  mockAuth.logout.mockReset();
});

test('the stamp booklet import is its own skippable step with a hint to do it later', async () => {
  await renderOnboarding();
  expect(screen.getByText('Eine Runde planen kannst du jederzeit später unter Touren.')).toBeTruthy();
  await advance('Beispielrunde überspringen');
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  expect(screen.getByRole('header', { name: 'Schon Stempel gesammelt?' })).toBeTruthy();
  expect(screen.getByText(/jederzeit später im Profil oder in der Stempelliste nachholen/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Stempelheft per Kamera erfassen' })).toBeEnabled();
  await advance('Später erfassen');
  expect(screen.getByRole('header', { name: 'Zusammen macht’s mehr Spaß.' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Stempelheft per Kamera erfassen' })).toBeNull();
});

async function reachBookletStep() {
  await advance('Beispielrunde überspringen');
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
}

test('closing the scanner without importing keeps the skip label', async () => {
  await renderOnboarding();
  await reachBookletStep();
  await advance('Stempelheft per Kamera erfassen');
  await advance('Scanner schließen');
  expect(screen.getByRole('button', { name: 'Später erfassen' })).toBeTruthy();
  await advance('Stempelheft per Kamera erfassen');
  await advance('Stempel importieren');
  await advance('Scanner schließen');
  expect(screen.getByRole('button', { name: 'Weiter' })).toBeTruthy();
});

test('the scanner closes when the session is lost', async () => {
  const view = await renderOnboarding();
  await reachBookletStep();
  await advance('Stempelheft per Kamera erfassen');
  mockAuth.isAuthenticated = false;
  mockAuth.canPerformWrites = false;
  await view.rerenderAsync(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Scanner schließen' })).toBeNull();
});

test('an explicit variant B resumes its own draft after a reload', async () => {
  mockRequestedVariant = 'b';
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'b', style: 'break' });
  await renderOnboarding();
  expect(await screen.findByText(/Bis zu 1 Std./)).toBeTruthy();
});

test('an explicit variant ignores drafts from the other variant', async () => {
  mockRequestedVariant = 'b';
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'a', style: 'break' });
  await renderOnboarding();
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
});

test('opting into the profile as a returning account saves the current tour', async () => {
  mockAuth.hasCompletedOnboarding = true;
  await renderOnboarding();
  await reachStyles();
  chooseStyle(/Lange Runde/);
  await advance('Profil zuerst einrichten');
  expect(saveOnboardingPlanDraft).toHaveBeenCalledWith({ variant: 'a', style: 'explore' }, 'test-user');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
});

test('without a known account id the confirmed tour is not stored', async () => {
  const sub = mockClaims.sub;
  const profile = mockAuth.currentUserProfile;
  Object.assign(mockClaims, { sub: undefined });
  Object.assign(mockAuth, { currentUserProfile: null });
  try {
    await renderOnboarding();
    await reachStyles();
    chooseStyle(/Stempeljagd/);
    await advance('Weiter zum Profil');
    expect(saveOnboardingPlanDraft).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
  } finally {
    Object.assign(mockClaims, { sub });
    Object.assign(mockAuth, { currentUserProfile: profile });
  }
});

test('guests are not offered to skip into the profile', async () => {
  mockAuth.isAuthenticated = false;
  mockAuth.canPerformWrites = false;
  await renderOnboarding();
  expect(screen.queryByRole('button', { name: 'Beispielrunde überspringen' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Ohne Konto stöbern' })).toBeTruthy();
});

test('a failed login does not follow guests into the hiking style step or block another attempt', async () => {
  mockAuth.isAuthenticated = false;
  mockAuth.authError = 'Anmeldung fehlgeschlagen.';
  await renderOnboarding();
  await reachStyles();
  expect(screen.queryByRole('alert')).toBeNull();
  chooseStyle(/Stempeljagd/);
  expect(screen.queryByRole('alert')).toBeNull();
  await advance('Tour planen');
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { hikingStyle: 'collect' } });
});

test('a sign-in configuration error does not block planning a first tour as a guest', async () => {
  mockAuth.isAuthenticated = false;
  mockAuth.configError = 'Anmeldung konfigurieren';
  await renderOnboarding();
  await reachStyles();
  chooseStyle(/Stempeljagd/);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Tour planen' })).toBeEnabled();
  chooseStyle(/Ohne Vorgaben starten/);
  expect(screen.getByRole('button', { name: 'Zu den Stempelstellen' })).toBeEnabled();
});

test('local profile storage errors remain visible during profile setup', async () => {
  mockAuth.authError = 'Profil konnte nicht lokal gespeichert werden.';
  await renderOnboarding();
  await openProfileSetup();
  expect(screen.getByRole('alert')).toHaveTextContent('Profil konnte nicht lokal gespeichert werden.');
  await advance('Vorheriger Schritt');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('B shows the settings on a separate step, preserves selection on back and lets users clear it', async () => {
  mockRequestedVariant = 'b';
  await renderOnboarding();
  await reachStyles();
  chooseStyle(/Lange Runde/);
  expect(screen.queryByText(/Bis zu 3 Std./)).toBeNull();
  await advance('Meine Vorgaben ansehen');
  expect(screen.getByText('Bis zu 3 Std. Wanderzeit · mind. 1 Stempelstelle')).toBeTruthy();
  await advance('Vorheriger Schritt');
  expect(screen.getByRole('radio', { name: /Lange Runde/ })).toBeChecked();
  chooseStyle(/Ohne Vorgaben starten/);
  await advance('Meine Vorgaben ansehen');
  await advance('Weiter zum Profil');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
});

test('guests see their payoff before sign-in and the selection is saved for continuation', async () => {
  mockAuth.isAuthenticated = false;
  mockAuth.canPerformWrites = false;
  mockRequestedVariant = 'b';
  await renderOnboarding();
  await reachStyles();
  chooseStyle(/Kurze Auszeit/);
  await advance('Meine Vorgaben ansehen');
  expect(screen.getByText('Bis zu 1 Std. Wanderzeit · mind. 1 Stempelstelle')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  expect(screen.getByText(/Planen geht ohne Konto/)).toBeTruthy();
  await advance('Tour planen');
  expect(saveOnboardingPlanDraft).toHaveBeenCalledWith({ variant: 'b', style: 'break' });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { hikingStyle: 'break' } });
  expect(mockComplete).not.toHaveBeenCalled();
});

test('after sign-in a returning account goes straight back to the round planned as a guest', async () => {
  mockAuth.hasCompletedOnboarding = true;
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'a', style: 'collect' });
  jest.mocked(adoptGuestTourSuggestions).mockResolvedValue(true);
  await renderOnboarding();
  await act(async () => {});
  expect(adoptGuestTourSuggestions).toHaveBeenCalledWith(mockQueryClient, 'test-user');
  expect(clearOnboardingPlanDraft).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { hikingStyle: 'collect', resume: '1' } });
  expect(mockComplete).not.toHaveBeenCalled();
});

test('a guest round is not adopted without a draft to continue, and browsing discards it', async () => {
  await renderOnboarding();
  await act(async () => {});
  expect(adoptGuestTourSuggestions).not.toHaveBeenCalled();
  expect(clearGuestTourSuggestions).toHaveBeenCalled();
  jest.clearAllMocks();
  mockAuth.isAuthenticated = false;
  await renderOnboarding();
  await advance('Ohne Konto stöbern');
  expect(clearGuestTourSuggestions).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('after sign-in a new account sets up its profile and then returns to its guest round', async () => {
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'a', style: 'collect' });
  jest.mocked(adoptGuestTourSuggestions).mockResolvedValue(true);
  await renderOnboarding();
  await advance('Weiter zum Profil');
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance('Zu deiner Tour');
  expect(mockComplete).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { hikingStyle: 'collect', resume: '1' } });
});

test('after sign-in a returning account resumes its plan without rewriting onboarding completion', async () => {
  mockAuth.hasCompletedOnboarding = true;
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'b', style: 'explore' });
  await renderOnboarding();
  expect(await screen.findByText(/Bis zu 3 Std./)).toBeTruthy();
  await advance('Zur Tourenplanung');
  expect(mockComplete).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { hikingStyle: 'explore' } });
});

test('legal links only appear on the welcome step and are not repeated on later steps', async () => {
  await renderOnboarding();
  expect(screen.getByText('Impressum')).toBeTruthy();
  expect(screen.getByText('Datenschutz')).toBeTruthy();
  await advance('Beispielrunde ansehen');
  expect(screen.queryByText('Impressum')).toBeNull();
  await advance('Meine Runde vorbereiten');
  expect(screen.queryByText('Datenschutz')).toBeNull();
  chooseStyle(/Ohne Vorgaben starten/);
  await advance('Weiter zum Profil');
  expect(screen.queryByText('Nutzungshinweise')).toBeNull();
  expect(screen.queryByText('Konto und Datenschutz')).toBeNull();
});

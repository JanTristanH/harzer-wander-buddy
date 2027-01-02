import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Alert, Image, BackHandler, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { manipulateAsync } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import OnboardingScreen from '@/app/onboarding';
import { DEFAULT_AVATAR_PICTURES } from '@/lib/default-avatars';
import { clearOnboardingPlanDraft, readOnboardingPlanDraft, saveOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';
import { adoptGuestTourSuggestions, clearGuestTourSuggestions } from '@/lib/guest-tour-suggestions';
import { createFriendRequest, removeFriendship, searchUsers, type FriendsOverviewData, updateCurrentUserProfile, uploadProfileImage } from '@/lib/api';

const mockOverview: FriendsOverviewData = { currentUserId: 'test-user', friends: [], incomingRequests: [], outgoingRequests: [], friendCount: 0, incomingRequestCount: 0, outgoingRequestCount: 0 };
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockDismissAll = jest.fn();
let mockTours: { ID: string; createdBy: string }[] | undefined;
let mockRequestedVariant: string | undefined;
let mockProfileParam: string | undefined;
const mockComplete = jest.fn();
const mockSetProfile = jest.fn();
const mockSaveForLater = jest.fn().mockResolvedValue(undefined);
const mockQueryClient = { prefetchQuery: jest.fn().mockResolvedValue(undefined), setQueryData: jest.fn(), invalidateQueries: jest.fn() };
const mockClaims = { sub: 'test-user', name: 'Alex', picture: 'https://example.com/old.png' };
const mockProfile = { id: 'test-user', name: 'Alex', picture: mockClaims.picture };
let mockOffline = false;
jest.mock('@/lib/connectivity', () => ({
  useSteadyConnectivity: () => ({ confirmedOffline: mockOffline }),
}));
const mockAuth = { accessToken: 'token', isAuthenticated: true, canPerformWrites: true,
  authError: null as string | null, configError: null as string | null,
  hasCompletedOnboarding: false, currentUserProfile: mockProfile, completeOnboarding: mockComplete, setCurrentUserProfile: mockSetProfile, saveProfileForLater: mockSaveForLater, logout: jest.fn() };

// jest-expo otherwise maps every bundled WebP to the same module ID.
jest.mock('@/assets/images/avatars/lynx.webp', () => 101);
jest.mock('@/assets/images/avatars/fox.webp', () => 102);

jest.mock('expo-router', () => ({ usePreventRemove: () => jest.fn(), useRouter: () => ({ replace: mockReplace, push: mockPush, canDismiss: () => true, dismissAll: mockDismissAll }), useLocalSearchParams: () => ({ variant: mockRequestedVariant, profile: mockProfileParam }), Redirect: () => null, Link: ({ children }: { children: React.ReactNode }) => { const { Text } = jest.requireActual('react-native'); return <Text>{children}</Text>; } }));
const mockWording = 'Ja, ihr dürft mir an a@example.com schreiben.';
const mockOpenConsent = { granted: false, grantedAt: null, email: 'a@example.com', textVersion: 'v1', text: mockWording };
const mockChange = jest.fn();
const openNewsletter = { consent: mockOpenConsent as typeof mockOpenConsent | null, text: mockWording as string | null, isOffline: false,
  loadFailed: false, reload: jest.fn(), isSaving: false, change: mockChange, saveError: null as string | null, justWithdrawn: false };
let mockNewsletter = openNewsletter;
jest.mock('@/lib/newsletter-consent', () => ({ useNewsletterConsent: () => mockNewsletter }));
jest.mock('expo-router/react-navigation', () => ({ useIsFocused: () => true }));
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
jest.mock('expo-image-manipulator', () => ({ manipulateAsync: jest.fn(), SaveFormat: { WEBP: 'webp', JPEG: 'jpeg' } }));
jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn(), launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-location', () => ({ getForegroundPermissionsAsync: jest.fn(), requestForegroundPermissionsAsync: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => mockQueryClient }));
jest.mock('@/lib/auth', () => ({ useIdTokenClaims: () => mockClaims, useAuth: () => mockAuth }));
jest.mock('@/lib/api', () => ({ updateCurrentUserProfile: jest.fn(), uploadProfileImage: jest.fn(), searchUsers: jest.fn(), createFriendRequest: jest.fn(), removeFriendship: jest.fn() }));
jest.mock('@/lib/queries', () => ({ useFriendsOverviewQuery: () => ({ data: mockOverview }), useToursOverviewQuery: () => ({ data: mockTours }), queryKeys: { stampsOverview: () => ['stamps'], profileOverview: () => ['profile'], friendsOverview: (id: string) => ['friends', id] }, fetchStampsOverviewData: jest.fn() }));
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
  mockProfileParam = undefined;
  mockTours = [];
  mockNewsletter = openNewsletter;
  mockChange.mockResolvedValue(true);
  mockAuth.authError = null;
  mockAuth.configError = null;
  mockOffline = false;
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
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
}

async function advance(label = 'Weiter') {
  const button = await screen.findByRole('button', { name: label });
  await fireEvent.press(button);
}
async function reachPlanStep() {
  await advance('Beispielrunde ansehen');
}

async function openProfileSetup() {
  await reachPlanStep();
  await advance('Weiter zum Profil');
}

async function openAvatarStep() {
  const view = await renderOnboarding();
  await openProfileSetup();
  await advance();
  return view;
}

test('guides through separate steps, validates the name and retains edits when going back', async () => {
  await renderOnboarding();
  expect(screen.queryByLabelText('Dein Anzeigename')).toBeNull();
  await openProfileSetup();
  await fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), '');
  expect(screen.getByRole('button', { name: 'Weiter' })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), 'Wanderalex');
  await advance();
  expect(updateCurrentUserProfile).toHaveBeenCalledWith('token', { name: 'Wanderalex' });
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByLabelText('Dein Anzeigename').props.value).toBe('Wanderalex');
});

test('shows the greeting, sign-in confirmation and legal links on the welcome step', async () => {
  await renderOnboarding();
  expect(await screen.findByRole('header', { name: 'Willkommen, Alex!' })).toBeTruthy();
  expect(screen.getByText('Deine Anmeldung hat geklappt.')).toBeTruthy();
  expect(screen.getByText('Impressum')).toBeTruthy();
  expect(screen.getAllByText(/Datenschutz/)).toHaveLength(1);
  expect(screen.getByText('Nutzungshinweise')).toBeTruthy();
  await reachPlanStep();
  expect(screen.queryByText('Deine Anmeldung hat geklappt.')).toBeNull();
  expect(screen.queryByText('Impressum')).toBeNull();
  await advance('Weiter zum Profil');
  expect(screen.queryByText('Nutzungshinweise')).toBeNull();
  expect(screen.queryByText('Konto und Datenschutz')).toBeNull();
});

test('never greets a new account with its internal id', async () => {
  const name = mockClaims.name;
  mockClaims.name = mockClaims.sub;
  mockAuth.currentUserProfile = { ...mockProfile, name: mockProfile.id };
  try {
    await renderOnboarding();
    expect(await screen.findByRole('header', { name: 'Willkommen!' })).toBeTruthy();
  } finally {
    mockClaims.name = name;
  }
});

test.each([
  ['guests', false, false],
  ['returning accounts', true, true],
])('keeps the general intro for %s', async (_label, isAuthenticated, hasCompletedOnboarding) => {
  mockAuth.isAuthenticated = isAuthenticated;
  mockAuth.hasCompletedOnboarding = hasCompletedOnboarding;
  await renderOnboarding();
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
  expect(screen.queryByText('Deine Anmeldung hat geklappt.')).toBeNull();
});

test.each([
  ['guests', false, false],
  ['new accounts', true, false],
  ['returning accounts', true, true],
])('offers the design on the first step to %s and keeps the default when skipped', async (_label, isAuthenticated, hasCompletedOnboarding) => {
  mockAuth.isAuthenticated = isAuthenticated;
  mockAuth.hasCompletedOnboarding = hasCompletedOnboarding;
  await renderOnboarding();
  expect(await screen.findByRole('radio', { name: 'Wie das Gerät' })).toBeChecked();
  expect(screen.getAllByRole('radio')).toHaveLength(3);
  await reachPlanStep();
  expect(screen.queryAllByRole('radio')).toHaveLength(0);
  expect(await AsyncStorage.getItem('@hwb:appearance')).toBeNull();
});

test('none explicitly removes a provider picture without uploading', async () => {
  await openAvatarStep();
  expect(mockBuildAuthenticatedImageSource).toHaveBeenCalledWith(mockClaims.picture, 'token', { width: 256 });
  expect(screen.getAllByRole('radio')).toHaveLength(5);
  await fireEvent.press(screen.getByRole('radio', { name: 'Kein Avatar' }));
  expect(screen.getByRole('radio', { name: 'Kein Avatar' })).toBeChecked();
  await advance();
  expect(updateCurrentUserProfile).toHaveBeenCalledWith('token', { name: 'Alex', picture: '' });
  expect(uploadProfileImage).not.toHaveBeenCalled();
});

test('selects the shared default avatar without an upload and preserves the selection on back navigation', async () => {
  await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  expect(screen.getByTestId('avatar-preview-image').props.source).toBe(require('@/assets/images/avatars/fox.webp'));
  await advance();
  expect(uploadProfileImage).not.toHaveBeenCalled();
  expect(updateCurrentUserProfile).toHaveBeenCalledWith('token', { name: 'Alex', picture: DEFAULT_AVATAR_PICTURES.fox });
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByRole('radio', { name: 'Fuchs' })).toBeChecked();
});

test('failed upload retains the draft and prevents advancing, then allows retry', async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/personal.jpg', fileName: 'personal.jpg', mimeType: 'image/jpeg' }] });
  await openAvatarStep();
  (uploadProfileImage as jest.Mock).mockRejectedValueOnce(new Error('Upload fehlgeschlagen'));
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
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
  expect(screen.getByRole('header', { name: 'Schon Stempel gesammelt?' })).toBeTruthy();
  await advance('Später erfassen');
  expect(screen.getByRole('header', { name: 'Falscher Stempel?' })).toBeTruthy();
  expect(screen.getByText(/tippe oben im Bild auf „Besucht“/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByRole('header', { name: 'Schon Stempel gesammelt?' })).toBeTruthy();
  await advance('Später erfassen');
  await advance();
  expect(screen.getByRole('header', { name: 'Zusammen macht’s mehr Spaß.' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Stempelheft per Kamera erfassen' })).toBeNull();
  await advance();
  expect(mockComplete).not.toHaveBeenCalled();
  await advance('Nein, danke');
  await advance('Zur Tourenplanung');
  expect(mockComplete).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)/tours');
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { onboarding: '1' } });
});

test('denied location permission still allows completing onboarding', async () => {
  (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false, status: 'denied' });
  await openAvatarStep();
  await advance();
  await advance('Standort aktivieren');
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance();
  await advance('Nein, danke');
  await advance('Zur Tourenplanung');
  expect(mockComplete).toHaveBeenCalled();
});


test('selects a personal photo and shows it in its tile before and after saving', async () => {
  (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/personal.jpg', fileName: 'personal.jpg', mimeType: 'image/jpeg' }] });
  await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Kein Avatar' })).not.toBeChecked();
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'file:/personal.jpg' });
  await advance();
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'https://example.com/new.png' });
});

test('reselects the existing provider photo after switching to another option without picking or uploading again', async () => {
  await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: mockClaims.picture });
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  await fireEvent.press(screen.getByRole('radio', { name: 'Kein Avatar' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  await advance();
  expect(uploadProfileImage).not.toHaveBeenCalled();
  expect(updateCurrentUserProfile).not.toHaveBeenCalled();
  expect(screen.getByRole('header', { name: 'Das nächste Ziel ist ganz nah.' })).toBeTruthy();
});

test('reselects a picked photo after saving without uploading it again', async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/personal.jpg', fileName: 'personal.jpg', mimeType: 'image/jpeg' }] });
  await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  await advance();
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Luchs' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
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
  await view.rerender(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
  await advance();
  await fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'https://example.com/late.png' });
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
});

test('canceling the photo picker preserves the selected photo', async () => {
  (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: true });
  await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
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
  await advance();
  await advance('Wanderbuddies finden');
  await fireEvent.changeText(screen.getByPlaceholderText('Name oder Nutzername suchen'), 'buddy');
  await screen.findByText('Wanderbuddy');
  await fireEvent.press(screen.getByText('Anfrage'));
  expect(createFriendRequest).toHaveBeenCalledWith('token', 'buddy');
  expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['friends', 'test-user'], refetchType: 'all' });
  expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['profile'], refetchType: 'all' });
});

test('continues from the open friend search without losing a request that is still being sent', async () => {
  let finishRequest!: () => void;
  (searchUsers as jest.Mock).mockResolvedValue([{ id: 'buddy', name: 'Wanderbuddy', visitedCount: 0, completionPercent: 0 }]);
  (createFriendRequest as jest.Mock).mockReturnValue(new Promise<void>((resolve) => { finishRequest = resolve; }));
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance('Wanderbuddies finden');
  await fireEvent.press(screen.getByLabelText('Suche schließen'));
  expect(screen.queryByPlaceholderText('Name oder Nutzername suchen')).toBeNull();
  expect(screen.getByText('Wanderbuddies finden')).toBeTruthy();

  await advance('Wanderbuddies finden');
  await fireEvent.changeText(screen.getByPlaceholderText('Name oder Nutzername suchen'), 'buddy');
  await fireEvent.press(await screen.findByText('Anfrage'));
  mockQueryClient.invalidateQueries.mockClear();
  await fireEvent.press(within(screen.getByLabelText('Freunde finden')).getByText('Weiter'));
  expect(screen.queryByPlaceholderText('Name oder Nutzername suchen')).toBeNull();
  expect(screen.getByText('Nein, danke')).toBeTruthy();

  await act(async () => { finishRequest(); });
  expect(createFriendRequest).toHaveBeenCalledTimes(1);
  expect(mockQueryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['friends', 'test-user'], refetchType: 'all' });
});

test('onboarding marks the current user as Du and prevents self requests', async () => {
  (searchUsers as jest.Mock).mockResolvedValue([{ id: 'test-user', name: 'Alex', visitedCount: 0, completionPercent: 0 }]);
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance('Wanderbuddies finden');
  await fireEvent.changeText(screen.getByPlaceholderText('Name oder Nutzername suchen'), 'Alex');
  await screen.findByText('Du');
  await fireEvent.press(screen.getByText('Du'));
  expect(createFriendRequest).not.toHaveBeenCalled();
});

test('onboarding shows persisted requests with the shared recall action', async () => {
  mockOverview.outgoingRequests = [{ id: 'request', userId: 'buddy', friendshipId: 'friendship', name: 'Wanderbuddy' }];
  (removeFriendship as jest.Mock).mockResolvedValue(undefined);
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  expect(screen.getByText('Wanderbuddy')).toBeTruthy();
  await fireEvent.press(screen.getByText('Zurückrufen'));
  const confirmation = jest.mocked(Alert.alert).mock.calls.find((call) => call[0] === 'Anfrage zurückrufen?');
  await act(async () => { confirmation![2]!.find((button) => button.text === 'Zurückrufen')!.onPress!(); });
  expect(removeFriendship).toHaveBeenCalledWith('token', 'friendship');
});

function progressMax() {
  return screen.getByLabelText('Onboarding-Fortschritt').props.accessibilityValue.max;
}

test('new accounts go from the sample round through the profile into the onboarding planner', async () => {
  await renderOnboarding();
  expect(progressMax()).toBe(10);
  await reachPlanStep();
  expect(screen.queryByRole('radio')).toBeNull();
  await advance('Weiter zum Profil');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
  expect(mockComplete).not.toHaveBeenCalled();
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance();
  await advance('Nein, danke');
  expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
  await advance('Zur Tourenplanung');
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { onboarding: '1' } });
});

test('the planner after the friends step can be skipped, also after a failed completion', async () => {
  // Entering the last page already tries to complete; its button tries again and shows the error.
  mockComplete.mockRejectedValueOnce(new Error('')).mockRejectedValueOnce(new Error('Server nicht erreichbar'));
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance();
  await advance('Nein, danke');
  await advance('Tour überspringen');
  expect(screen.getByText('Server nicht erreichbar')).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
  await advance('Tour überspringen');
  expect(mockComplete).toHaveBeenCalledTimes(3);
  expect(clearOnboardingPlanDraft).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('the sample tour can be skipped and the profile steps still follow', async () => {
  await renderOnboarding();
  await advance('Beispielrunde überspringen');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
  expect(progressMax()).toBe(9);
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(progressMax()).toBe(10);
  await advance('Beispielrunde ansehen');
  await advance('Beispielrunde überspringen');
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance();
  await advance('Nein, danke');
  expect(screen.queryByRole('button', { name: 'Tour überspringen' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Runde planen' })).toBeTruthy();
  await advance('Zu den Stempelstellen');
  expect(mockComplete).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('a lost session during a profile step returns to the start instead of stranding the user', async () => {
  const unauthorized = Object.assign(new Error('expired'), { name: 'UnauthorizedError' });
  (updateCurrentUserProfile as jest.Mock).mockRejectedValueOnce(unauthorized);
  mockAuth.logout.mockImplementationOnce(async () => { mockAuth.isAuthenticated = false; mockAuth.canPerformWrites = false; });
  const view = await renderOnboarding();
  await advance('Beispielrunde überspringen');
  await fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), 'Neu');
  await advance();
  expect(mockAuth.logout).toHaveBeenCalled();
  // The real auth context re-renders its consumers after logout.
  await view.rerender(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Ohne Konto stöbern' })).toBeTruthy();
});

test('without a connection the name and a figure are kept for later', async () => {
  mockAuth.canPerformWrites = false;
  await renderOnboarding();
  await advance('Beispielrunde überspringen');
  expect(screen.getByText('Du bist offline. Wir merken uns deine Angaben und übertragen sie später.')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), 'Fuchs');
  await advance();
  expect(mockSaveForLater).toHaveBeenLastCalledWith({ name: 'Fuchs' });
  await fireEvent.press(screen.getByRole('radio', { name: 'Kein Avatar' }));
  await advance();
  expect(mockSaveForLater).toHaveBeenLastCalledWith(expect.objectContaining({ picture: '' }));
  expect(screen.getByRole('button', { name: 'Ohne Standort weiter' })).toBeTruthy();
  expect(updateCurrentUserProfile).not.toHaveBeenCalled();
});

test('without a connection an own photo is kept for later and stays selected', async () => {
  jest.spyOn(Image, 'getSize').mockImplementation(((_uri: string, done: (width: number, height: number) => void) => done(1, 1)) as never);
  jest.mocked(manipulateAsync).mockResolvedValue({ uri: 'file:/small.webp', width: 1, height: 1, base64: 'AAAA' });
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/personal.jpg', fileName: 'personal.jpg', mimeType: 'image/jpeg' }] });
  mockAuth.canPerformWrites = false;
  await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  await advance();
  expect(await screen.findByRole('button', { name: 'Ohne Standort weiter' })).toBeTruthy();
  expect(mockSaveForLater).toHaveBeenLastCalledWith(expect.objectContaining({ picture: 'data:image/webp;base64,AAAA' }));
  expect(uploadProfileImage).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(screen.getByRole('radio', { name: 'Eigenes Foto' })).toBeChecked();
  expect(screen.getByLabelText('Dein eigenes Foto').props.source).toEqual({ uri: 'data:image/webp;base64,AAAA' });
});

const withProvider = () => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
    <OnboardingScreen />
  </SafeAreaProvider>
);
const storedPhoto = 'data:image/webp;base64,AAAA';
async function photoUploadedInBackground(view: Awaited<ReturnType<typeof renderOnboarding>>) {
  mockAuth.canPerformWrites = true;
  mockAuth.currentUserProfile = { ...mockProfile, picture: 'https://example.com/uploaded.png' };
  await view.rerender(withProvider());
}

test('the photo being uploaded in the background keeps the name being typed', async () => {
  mockAuth.currentUserProfile = { ...mockProfile, picture: storedPhoto };
  const view = await renderOnboarding();
  await openProfileSetup();
  await fireEvent.changeText(screen.getByLabelText('Dein Anzeigename'), 'Halb getippt');
  await photoUploadedInBackground(view);
  expect(screen.getByLabelText('Dein Anzeigename').props.value).toBe('Halb getippt');
});

test('the photo being uploaded in the background keeps the figure chosen meanwhile', async () => {
  mockAuth.currentUserProfile = { ...mockProfile, picture: storedPhoto };
  const view = await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  await photoUploadedInBackground(view);
  await advance();
  expect(updateCurrentUserProfile).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ picture: DEFAULT_AVATAR_PICTURES.fox }));
});

test('a photo uploaded in the background is not uploaded again when chosen once more', async () => {
  mockAuth.currentUserProfile = { ...mockProfile, picture: storedPhoto };
  const view = await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Fuchs' }));
  await photoUploadedInBackground(view);
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  await advance();
  expect(await screen.findByRole('button', { name: 'Ohne Standort weiter' })).toBeTruthy();
  expect(uploadProfileImage).not.toHaveBeenCalled();
});

test('losing the connection after the upload keeps its address instead of the photo', async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:/personal.jpg', fileName: 'personal.jpg', mimeType: 'image/jpeg' }] });
  await openAvatarStep();
  await fireEvent.press(screen.getByRole('radio', { name: 'Eigenes Foto' }));
  jest.mocked(updateCurrentUserProfile).mockRejectedValueOnce(new TypeError('Network request failed'));
  await advance();
  expect(await screen.findByRole('button', { name: 'Ohne Standort weiter' })).toBeTruthy();
  expect(mockSaveForLater).toHaveBeenLastCalledWith(expect.objectContaining({ picture: 'https://example.com/new.png' }));
});

test('returning accounts can still opt into profile setup from the plan step and keep the draft', async () => {
  mockAuth.hasCompletedOnboarding = true;
  await renderOnboarding();
  await reachPlanStep();
  expect(progressMax()).toBe(2);
  await advance('Profil zuerst einrichten');
  expect(saveOnboardingPlanDraft).toHaveBeenCalledWith({ variant: 'a', style: null }, 'test-user');
  expect(screen.getByLabelText('Dein Anzeigename')).toBeTruthy();
  expect(progressMax()).toBe(10);
  await fireEvent.press(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  expect(progressMax()).toBe(2);
});

test('returning accounts go from the plan step straight to the planner', async () => {
  mockAuth.hasCompletedOnboarding = true;
  await renderOnboarding();
  await reachPlanStep();
  await advance('Zur Tourenplanung');
  expect(mockComplete).not.toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { onboarding: '1' } });
});

test('friend search closes when the session is lost', async () => {
  const unauthorized = Object.assign(new Error('expired'), { name: 'UnauthorizedError' });
  (searchUsers as jest.Mock).mockRejectedValue(unauthorized);
  mockAuth.logout.mockImplementation(async () => { mockAuth.isAuthenticated = false; mockAuth.canPerformWrites = false; });
  await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance('Wanderbuddies finden');
  await fireEvent.changeText(screen.getByPlaceholderText('Name oder Nutzername suchen'), 'buddy');
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
  expect(screen.queryByPlaceholderText('Name oder Nutzername suchen')).toBeNull();
  mockAuth.logout.mockReset();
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
  await view.rerender(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
  expect(await screen.findByRole('header', { name: 'Deine erste Stempelrunde im Harz' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Scanner schließen' })).toBeNull();
});

test('without a known account id the draft is not stored', async () => {
  const sub = mockClaims.sub;
  const profile = mockAuth.currentUserProfile;
  Object.assign(mockClaims, { sub: undefined });
  Object.assign(mockAuth, { currentUserProfile: null });
  try {
    await renderOnboarding();
    await openProfileSetup();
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

test('offline guests can browse but cannot start planning', async () => {
  mockOffline = true;
  mockAuth.isAuthenticated = false;
  mockAuth.canPerformWrites = false;
  await renderOnboarding();
  await reachPlanStep();
  expect(screen.getByRole('button', { name: 'Tour planen' })).toBeDisabled();
  expect(screen.getByText('Nur mit Internetverbindung')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Ohne Konto stöbern' })).toHaveLength(1);
  await advance('Ohne Konto stöbern');
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('guests open the planner right after the sample round and the draft is saved for continuation', async () => {
  mockAuth.isAuthenticated = false;
  mockAuth.canPerformWrites = false;
  mockAuth.authError = 'Anmeldung fehlgeschlagen.';
  mockAuth.configError = 'Anmeldung konfigurieren';
  await renderOnboarding();
  await reachPlanStep();
  // Login and configuration errors belong to /login and do not block planning.
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText(/Planen geht ohne Konto/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Ohne Konto stöbern' })).toBeTruthy();
  await advance('Tour planen');
  expect(saveOnboardingPlanDraft).toHaveBeenCalledWith({ variant: 'a', style: null });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { onboarding: '1' } });
  expect(mockComplete).not.toHaveBeenCalled();
});

test('local profile storage errors remain visible during profile setup', async () => {
  mockAuth.authError = 'Profil konnte nicht lokal gespeichert werden.';
  await renderOnboarding();
  await openProfileSetup();
  expect(screen.getByRole('alert')).toHaveTextContent('Profil konnte nicht lokal gespeichert werden.');
  await advance('Vorheriger Schritt');
  expect(screen.queryByRole('alert')).toBeNull();
});

test.each([true, false])('after sign-in the round planned as a guest is saved right away (onboarding done: %s)', async (completed) => {
  mockAuth.hasCompletedOnboarding = completed;
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'a', style: null });
  jest.mocked(adoptGuestTourSuggestions).mockResolvedValue(true);
  await renderOnboarding();
  await act(async () => {});
  expect(adoptGuestTourSuggestions).toHaveBeenCalledWith(mockQueryClient, 'test-user');
  expect(clearOnboardingPlanDraft).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/tours/automatic', params: { onboarding: '1', resume: '1', autosave: '1' } });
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

test('after saving its guest round a new account continues with the profile and ends at its tours', async () => {
  mockProfileParam = 'saved';
  await renderOnboarding();
  expect(await screen.findByText(/Deine Runde ist in „Meine Touren“ gespeichert/)).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Wie dürfen wir dich nennen?' })).toBeTruthy();
  await advance();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance();
  await advance('Nein, danke');
  expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
  expect(screen.getByText(/deine Runde wartet in „Meine Touren“/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Zur Tourenplanung' })).toBeNull();
  await advance('Zu deinen Touren');
  expect(mockComplete).toHaveBeenCalled();
  // The guest's screens underneath are gone, so going back cannot reopen the onboarding.
  expect(mockDismissAll).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)/tours');
  expect(mockPush).not.toHaveBeenCalled();
});

async function reachNewsletter() {
  const view = await openAvatarStep();
  await advance();
  await advance('Ohne Standort weiter');
  await advance('Später erfassen');
  await advance();
  await advance();
  return view;
}

async function layoutScroll(height: number, content: number) {
  const scroll = screen.getByTestId('onboarding-scroll');
  await fireEvent(scroll, 'layout', { nativeEvent: { layout: { height } } });
  await fireEvent(scroll, 'contentSizeChange', 390, content);
}

test('agreeing needs the whole wording on screen once, declining does not', async () => {
  const view = await reachNewsletter();
  await layoutScroll(400, 900);
  expect(screen.getByRole('button', { name: 'Ja, zustimmen' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Nein, danke' })).toBeEnabled();
  expect(screen.getByText('Zum Zustimmen lies bitte den Text bis zum Ende.')).toBeTruthy();
  await fireEvent.scroll(screen.getByTestId('onboarding-scroll'), { nativeEvent: { contentOffset: { y: 480 } } });
  expect(screen.getByRole('button', { name: 'Ja, zustimmen' })).toBeEnabled();
  expect(screen.queryByText('Zum Zustimmen lies bitte den Text bis zum Ende.')).toBeNull();
  // The server answered "Ja" with a changed wording: it has to be read again.
  mockNewsletter = { ...openNewsletter, text: 'Neue Fassung' };
  await view.rerender(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
      <OnboardingScreen />
    </SafeAreaProvider>
  );
  expect(await screen.findByText('Zum Zustimmen lies bitte den Text bis zum Ende.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Ja, zustimmen' })).toBeDisabled();
});

test('a finished onboarding can be left offline while the way into the planner is locked', async () => {
  mockAuth.hasCompletedOnboarding = false;
  mockComplete.mockImplementation(async () => { mockAuth.hasCompletedOnboarding = true; });
  try {
    const view = await reachNewsletter();
    await advance('Nein, danke');
    mockOffline = true;
    mockAuth.canPerformWrites = false;
    await view.rerender(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
        <OnboardingScreen />
      </SafeAreaProvider>
    );
    expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
    const planner = screen.getByRole('button', { name: 'Zur Tourenplanung' });
    expect(planner).toBeDisabled();
    expect(planner.props.accessibilityHint).toBe('Nur mit Internetverbindung');
    expect(screen.getAllByText('Nur mit Internetverbindung')).toHaveLength(1);
    await advance('Zu den Stempelstellen');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  } finally {
    mockComplete.mockReset();
  }
});

test('with a saved tour only the second round is locked offline', async () => {
  mockProfileParam = 'saved';
  mockComplete.mockImplementation(async () => { mockAuth.hasCompletedOnboarding = true; });
  try {
    const view = await renderOnboarding();
    await screen.findByText(/Deine Runde ist in „Meine Touren“ gespeichert/);
    await advance();
    await advance();
    await advance('Ohne Standort weiter');
    await advance('Später erfassen');
    await advance();
    await advance();
    await advance('Nein, danke');
    mockOffline = true;
    mockAuth.canPerformWrites = false;
    await view.rerender(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
        <OnboardingScreen />
      </SafeAreaProvider>
    );
    expect(screen.getByRole('button', { name: 'Weitere Runde planen' })).toBeDisabled();
    expect(screen.getByText('Nur mit Internetverbindung')).toBeTruthy();
    await advance('Zu deinen Touren');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/tours');
  } finally {
    mockComplete.mockReset();
  }
});

test('a saved tour counts even when the note about it got lost', async () => {
  mockTours = [{ ID: 'round', createdBy: 'TEST-USER' }];
  await reachNewsletter();
  await advance('Nein, danke');
  expect(screen.getByRole('button', { name: 'Zu deinen Touren' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Zur Tourenplanung' })).toBeNull();
});

test('the newsletter is asked on its own page and only "Ja" stores a consent', async () => {
  await reachNewsletter();
  expect(screen.getByText(mockWording)).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
  await advance('Nein, danke');
  expect(mockChange).not.toHaveBeenCalled();
  expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
});

test('"Ja" continues only after the server confirmed it', async () => {
  mockChange.mockResolvedValueOnce(false);
  await reachNewsletter();
  await layoutScroll(700, 700);
  await advance('Ja, zustimmen');
  expect(screen.getByRole('header', { name: 'Dürfen wir dir schreiben?' })).toBeTruthy();
  await advance('Ja, zustimmen');
  expect(mockChange).toHaveBeenCalledTimes(2);
  expect(mockChange).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
});

test.each([
  ['offline', { consent: null, text: null, isOffline: true }],
  ['after a load error', { consent: null, text: null, loadFailed: true }],
  ['once agreed', { consent: { ...mockOpenConsent, granted: true } }],
  ['without an e-mail address', { consent: { ...mockOpenConsent, text: null as never }, text: null }],
])('the newsletter is not asked %s', async (_label, state) => {
  mockNewsletter = { ...openNewsletter, ...state };
  await reachNewsletter();
  expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
});

test('a wording that is still loading does not hold anyone up', async () => {
  mockNewsletter = { ...openNewsletter, consent: null, text: null };
  await reachNewsletter();
  expect(screen.getByRole('button', { name: 'Ja, zustimmen' })).toBeDisabled();
  await advance('Nein, danke');
  expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
});

test('an unconfirmed "Ja" offers no "Nein" that would promise too much', async () => {
  mockNewsletter = { ...openNewsletter, consent: null, saveError: 'Deine Änderung wurde nicht bestätigt.' };
  await reachNewsletter();
  expect(screen.getByRole('alert')).toHaveTextContent('Deine Änderung wurde nicht bestätigt.');
  expect(screen.queryByRole('button', { name: 'Nein, danke' })).toBeNull();
  await advance();
  expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
});

test('the Android back button goes one step back and leaves the finished onboarding for good', async () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'android');
  let pressBack: (() => unknown) | undefined;
  const listener = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    const press = () => handler({} as never);
    pressBack = press;
    return { remove: () => { if (pressBack === press) pressBack = undefined; } };
  });
  mockComplete.mockImplementation(async () => { mockAuth.hasCompletedOnboarding = true; });
  try {
    await renderOnboarding();
    await screen.findByRole('button', { name: 'Beispielrunde ansehen' });
    // The first page leaves the button to the system.
    expect(pressBack).toBeUndefined();
    await openProfileSetup();
    await advance();
    await act(async () => { expect(pressBack!()).toBe(true); });
    expect(screen.getByRole('header', { name: 'Wie dürfen wir dich nennen?' })).toBeTruthy();
    await advance();
    await advance();
    await advance('Ohne Standort weiter');
    await advance('Später erfassen');
    await advance();
    await advance();
    await advance('Nein, danke');
    expect(screen.getByRole('header', { name: 'Geschafft!' })).toBeTruthy();
    await act(async () => { pressBack!(); });
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  } finally {
    mockComplete.mockReset();
    listener.mockRestore();
    platform.restore();
  }
});

test('an explicit variant ignores drafts from the other variant', async () => {
  mockRequestedVariant = 'b';
  jest.mocked(readOnboardingPlanDraft).mockResolvedValue({ variant: 'a', style: null });
  await renderOnboarding();
  expect(await screen.findByRole('header', { name: 'Willkommen, Alex!' })).toBeTruthy();
});

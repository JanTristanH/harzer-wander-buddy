import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Alert, Pressable, Text } from 'react-native';

import { fetchCurrentUserProfile, HttpStatusError, updateCurrentUserOnboardingCompleted, updateCurrentUserProfile, uploadProfileImage } from '@/lib/api';
import { AuthProvider, useAuth } from '@/lib/auth';

let mockOffline = false;
let mockSession: string | null = null;
jest.mock('expo-auth-session', () => ({}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => mockSession),
  setItemAsync: jest.fn(async (_key: string, value: string) => { mockSession = value; }),
  deleteItemAsync: jest.fn(async () => { mockSession = null; }),
}));
jest.mock('expo-web-browser', () => ({}));
jest.mock('@/lib/config', () => ({ appConfig: { authMode: 'basic', backendUrl: 'http://backend' } }));
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOffline: mockOffline }) }));
jest.mock('@/lib/api', () => {
  class HttpStatusError extends Error {
    status: number;
    constructor(status: number, message: string) { super(message); this.status = status; }
  }
  return { HttpStatusError, fetchCurrentUserProfile: jest.fn(), updateCurrentUserOnboardingCompleted: jest.fn(), updateCurrentUserProfile: jest.fn(), uploadProfileImage: jest.fn() };
});
jest.mock('@/lib/query-client', () => ({ queryClient: { clear: jest.fn() } }));
jest.mock('@/lib/query-persistence', () => ({ clearPersistedQueryCache: async () => {} }));

const server = { id: 'user', name: 'Server', picture: '', onboardingCompleted: false };
let seen: string[] = [];
let savers: Record<string, ReturnType<typeof useAuth>['saveProfileForLater']> = {};
function Probe() {
  const auth = useAuth();
  const state = auth.isLoading ? 'loading' : `${auth.currentUserProfile?.name}/${auth.hasCompletedOnboarding}/${auth.pendingProfile ? 'pending' : 'sent'}`;
  seen.push(state);
  if (state.endsWith('/sent') && auth.currentUserProfile) savers[auth.currentUserProfile.id] ??= auth.saveProfileForLater;
  const later = (work?: Promise<unknown>) => { void work?.catch(() => {}); };
  return <>
    <Text testID="state">{state}</Text>
    <Pressable onPress={() => later(auth.login('user', 'pw'))}><Text>Login</Text></Pressable>
    <Pressable onPress={() => later(auth.login('other', 'pw'))}><Text>Login other</Text></Pressable>
    <Pressable onPress={() => later(auth.saveProfileForLater?.({ picture: '/fox' }))}><Text>Picture</Text></Pressable>
    <Pressable onPress={() => later(auth.saveProfileForLater?.({ picture: 'data:image/webp;base64,AAAA' }))}><Text>Photo</Text></Pressable>
    <Pressable onPress={() => auth.setCurrentUserProfile({ ...auth.currentUserProfile!, name: 'Dachs' })}><Text>Saved name online</Text></Pressable>
    <Pressable onPress={() => later(auth.sendPendingProfile?.())}><Text>Send</Text></Pressable>
    <Pressable onPress={() => later(auth.logoutEverywhere())}><Text>Logout</Text></Pressable>
    <Pressable onPress={() => later(auth.logout())}><Text>Session expired</Text></Pressable>
    <Pressable onPress={() => later(auth.saveProfileForLater?.({ name: 'Fuchs' }))}><Text>Name</Text></Pressable>
    <Pressable onPress={() => later(auth.completeOnboarding())}><Text>Complete</Text></Pressable>
  </>;
}
const app = () => <AuthProvider><Probe /></AuthProvider>;
const press = (label: string) => fireEvent.press(screen.getByText(label));
const expectState = (state: string) => waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent(state));
const pendingKeys = async () => (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith('hwb-pending-profile'));

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockOffline = false;
  mockSession = null;
  seen = [];
  savers = {};
  Object.assign(server, { name: 'Server', picture: '', onboardingCompleted: false });
  jest.mocked(fetchCurrentUserProfile).mockImplementation(async () => ({ ...server, roles: [] }));
  jest.mocked(updateCurrentUserOnboardingCompleted).mockImplementation(async () => { server.onboardingCompleted = true; return null as never; });
  jest.mocked(updateCurrentUserProfile).mockImplementation(async (_token, changes) => { Object.assign(server, changes); return null as never; });
});

async function finishOffline() {
  const view = await render(app());
  await press('Login');
  await expectState('Server/false/sent');
  mockOffline = true;
  await view.rerender(app());
  await press('Name');
  await press('Complete');
  await expectState('Fuchs/true/pending');
  expect(updateCurrentUserOnboardingCompleted).not.toHaveBeenCalled();
  return view;
}

test('an onboarding finished offline survives a restart and is sent once the connection is back', async () => {
  const first = await finishOffline();
  await first.unmount();
  const view = await render(app());
  await expectState('Fuchs/true/pending');
  seen = [];
  mockOffline = false;
  await view.rerender(app());
  await expectState('Fuchs/true/sent');
  expect(server).toMatchObject({ name: 'Fuchs', onboardingCompleted: true });
  expect(await pendingKeys()).toEqual([]);
  // The unfinished profile of the server must not show up while everything is being sent.
  expect(seen.filter((state) => !state.startsWith('Fuchs/true'))).toEqual([]);
});

test('a failed transfer keeps everything for the next attempt', async () => {
  const view = await finishOffline();
  jest.mocked(updateCurrentUserProfile).mockRejectedValueOnce(new TypeError('Network request failed'));
  mockOffline = false;
  await view.rerender(app());
  await waitFor(() => expect(updateCurrentUserProfile).toHaveBeenCalledTimes(1));
  await expectState('Fuchs/true/pending');
  expect(await pendingKeys()).toHaveLength(1);
});

test('a name the server refuses is dropped with a note, the onboarding stays finished', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const view = await finishOffline();
  await press('Picture');
  jest.mocked(updateCurrentUserProfile).mockRejectedValueOnce(new HttpStatusError(400, 'refused'));
  mockOffline = false;
  await view.rerender(app());
  await expectState('Server/true/sent');
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalledWith('Bitte Profil anpassen', expect.stringContaining('Der Name „Fuchs“ wurde nicht angenommen.'));
  // The figure was fine and is kept, the refused name is not sent again.
  expect(server.picture).toBe('/fox');
  expect(await pendingKeys()).toEqual([]);
  alert.mockRestore();
});

test('losing the connection while finishing counts as finished', async () => {
  await render(app());
  await press('Login');
  await expectState('Server/false/sent');
  jest.mocked(updateCurrentUserOnboardingCompleted).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await press('Complete');
  await expectState('Server/true/sent');
});

test('signing out removes what was not sent', async () => {
  await finishOffline();
  await press('Logout');
  await act(async () => {});
  expect(await pendingKeys()).toEqual([]);
});

test('an expired session keeps what was not sent and the same account sends it after signing in again', async () => {
  const view = await finishOffline();
  await press('Session expired');
  await act(async () => {});
  expect(await pendingKeys()).toHaveLength(1);
  mockOffline = false;
  await view.rerender(app());
  await press('Login');
  await expectState('Fuchs/true/sent');
  expect(server).toMatchObject({ name: 'Fuchs', onboardingCompleted: true });
});

test('changes of one account are neither shown nor sent for another one', async () => {
  const view = await finishOffline();
  mockOffline = false;
  jest.mocked(updateCurrentUserOnboardingCompleted).mockRejectedValue(new TypeError('Network request failed'));
  await view.rerender(app());
  await waitFor(() => expect(updateCurrentUserOnboardingCompleted).toHaveBeenCalled());
  jest.mocked(updateCurrentUserOnboardingCompleted).mockClear();
  // Switching without signing out, as after an expired session.
  jest.mocked(fetchCurrentUserProfile).mockImplementation(async () => ({ id: 'other', name: 'Other', picture: '', onboardingCompleted: false, roles: [] }));
  await press('Login other');
  await expectState('Other/false/sent');
  await press('Send');
  expect(updateCurrentUserOnboardingCompleted).not.toHaveBeenCalled();
  expect(updateCurrentUserProfile).not.toHaveBeenCalled();
  // The first account finds its entries again.
  expect(await pendingKeys()).toHaveLength(1);
});

test('a request of the previous account that fails late stores nothing for the next one', async () => {
  await render(app());
  await press('Login');
  await expectState('Server/false/sent');
  await press('Session expired');
  Object.assign(server, { id: 'other', name: 'Other' });
  try {
    await press('Login other');
    await expectState('Other/false/sent');
    await expect(savers.user!({ name: 'Fuchs' })).rejects.toThrow();
    expect(await pendingKeys()).toEqual([]);
  } finally { server.id = 'user'; }
});

test('a name saved online meanwhile wins, the figure chosen offline is still sent', async () => {
  const view = await finishOffline();
  await press('Picture');
  let release!: () => void;
  jest.mocked(updateCurrentUserOnboardingCompleted).mockImplementation(() => new Promise((resolve) => {
    release = () => { server.onboardingCompleted = true; resolve(null as never); };
  }));
  mockOffline = false;
  await view.rerender(app());
  await waitFor(() => expect(release).toBeDefined());
  server.name = 'Dachs';
  await press('Saved name online');
  await act(async () => { release(); });
  await expectState('Dachs/true/sent');
  expect(updateCurrentUserProfile).toHaveBeenCalledTimes(1);
  expect(updateCurrentUserProfile).toHaveBeenCalledWith(expect.any(String), { picture: '/fox' }, 'user');
  expect(server).toMatchObject({ name: 'Dachs', picture: '/fox' });
});

test('signing out during a transfer sends nothing more and leaves nothing behind for the next sign-in', async () => {
  const view = await finishOffline();
  let release!: () => void;
  jest.mocked(updateCurrentUserOnboardingCompleted).mockImplementation(() => new Promise((resolve) => { release = () => resolve(null as never); }));
  mockOffline = false;
  await view.rerender(app());
  await waitFor(() => expect(release).toBeDefined());
  await press('Logout');
  await act(async () => { release(); });
  expect(updateCurrentUserProfile).not.toHaveBeenCalled();
  expect(await pendingKeys()).toEqual([]);
  seen = [];
  await press('Login');
  await expectState('Server/false/sent');
  expect(seen.some((state) => state.includes('/true/') || state.endsWith('pending'))).toBe(false);
});

test('several triggers at once transfer every change only once', async () => {
  const view = await finishOffline();
  mockOffline = false;
  await view.rerender(app());
  await press('Send');
  await press('Send');
  await expectState('Fuchs/true/sent');
  await press('Send');
  expect(updateCurrentUserOnboardingCompleted).toHaveBeenCalledTimes(1);
  expect(updateCurrentUserProfile).toHaveBeenCalledTimes(1);
});

test('an own photo survives a restart and is uploaded only once, even if linking it fails first', async () => {
  const first = await finishOffline();
  await press('Photo');
  await first.unmount();
  const view = await render(app());
  await expectState('Fuchs/true/pending');
  expect(uploadProfileImage).not.toHaveBeenCalled();
  jest.mocked(uploadProfileImage).mockResolvedValue({ id: 'photo', url: 'http://backend/photo' });
  jest.mocked(updateCurrentUserProfile)
    .mockImplementationOnce(async (_token, changes) => { Object.assign(server, changes); return null as never; })
    .mockRejectedValueOnce(new TypeError('Network request failed'));
  mockOffline = false;
  await view.rerender(app());
  await waitFor(() => expect(updateCurrentUserProfile).toHaveBeenCalledTimes(2));
  await expectState('Fuchs/true/pending');
  await press('Send');
  await expectState('Fuchs/true/sent');
  expect(uploadProfileImage).toHaveBeenCalledTimes(1);
  expect(uploadProfileImage).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ uri: 'data:image/webp;base64,AAAA', mimeType: 'image/webp' }));
  expect(server.picture).toBe('http://backend/photo');
  expect(await pendingKeys()).toEqual([]);
});

test('a figure chosen while the photo is uploading wins', async () => {
  const view = await finishOffline();
  await press('Photo');
  let release!: () => void;
  jest.mocked(uploadProfileImage).mockImplementation(() => new Promise((resolve) => { release = () => resolve({ id: 'photo', url: 'http://backend/photo' }); }));
  mockOffline = false;
  await view.rerender(app());
  await waitFor(() => expect(release).toBeDefined());
  await press('Picture');
  await act(async () => { release(); });
  await press('Send');
  await expectState('Fuchs/true/sent');
  expect(server.picture).toBe('/fox');
  expect(updateCurrentUserProfile).not.toHaveBeenCalledWith(expect.any(String), { picture: 'http://backend/photo' }, 'user');
});

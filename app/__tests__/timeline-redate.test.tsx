import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { BackHandler } from 'react-native';

import ProfileTimelineScreen from '@/app/profile/timeline/[userId]';
import { HttpStatusError, type ProfileVisitEntry } from '@/lib/api';

const mockParams = { userId: 'self' };
const mockAuth = { accessToken: 'token', canPerformWrites: true, isOffline: false };
const mockOffline: { entries: { id: string }[]; uploaded?: { id: string }[] } = { entries: [] };
let mockFocused = true;
const mockUpdateDates = jest.fn();
const mockMessage = jest.fn();
const mockPush = jest.fn();
let mockServer: ProfileVisitEntry[] = [];

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }), useLocalSearchParams: () => mockParams,
}));
jest.mock('expo-router/react-navigation', () => ({ useIsFocused: () => mockFocused }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth, useIdTokenClaims: () => ({ sub: 'alice' }) }));
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => mockOffline }));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: () => Promise.resolve() }));
jest.mock('@/lib/confirm-action', () => ({ showMessage: (...args: unknown[]) => mockMessage(...args) }));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  updateStampingDates: (...args: unknown[]) => mockUpdateDates(...args),
}));
jest.mock('@/lib/queries', () => {
  const { useQuery } = jest.requireActual('@tanstack/react-query');
  const queryKeys = { profileOverview: (id: string) => ['profile-overview', id] };
  const useVisits = (key: string[], enabled: boolean) =>
    useQuery({ queryKey: key, enabled, queryFn: async () => ({ name: 'Alice', stampings: mockServer, latestVisits: [] }) });
  return {
    queryKeys,
    useAuthorizedRequest: () => (request: (token: string) => unknown) => request('token'),
    useProfileOverviewQuery: () => useVisits(queryKeys.profileOverview('alice'), true),
    useUserProfileOverviewQuery: (id?: string) => useVisits(['user-profile-overview', 'alice', id ?? ''], Boolean(id)),
  };
});
jest.mock('@/components/visit-day-field', () => ({
  VisitDayField: ({ onChange }: { onChange: (day: Date) => void }) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return <Pressable onPress={() => onChange(new Date(2024, 4, 3))}><Text>3. Mai wählen</Text></Pressable>;
  },
}));

const local = (day: number, hour: number, minute = 0) => new Date(2025, 5, day, hour, minute).toISOString();
const visit = (id: string, visitedAt: string) => ({ id, stampId: `stamp-${id}`, stampNumber: '1', stampName: `Stelle ${id}`, visitedAt });
const flush = () => act(async () => { await jest.advanceTimersByTimeAsync(20); });
const row = (id: string) => screen.getByTestId(`timeline-visit-${id}`);

let client: QueryClient;
async function open() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = await render(<QueryClientProvider client={client}><ProfileTimelineScreen /></QueryClientProvider>);
  await flush();
  return view;
}
async function moveFirstDay() {
  await fireEvent.press(screen.getByText('Auswählen'));
  await fireEvent.press(screen.getByTestId('timeline-day-2025-06-10'));
  expect(screen.getByText('2 ausgewählt')).toBeTruthy();
  await fireEvent.press(screen.getByText('Datum ändern'));
  await fireEvent.press(screen.getByText('3. Mai wählen'));
  await fireEvent.press(screen.getByText('Übernehmen'));
  await flush();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
  mockParams.userId = 'self';
  mockAuth.canPerformWrites = true;
  mockOffline.entries = [];
  mockOffline.uploaded = undefined;
  mockFocused = true;
  mockServer = [visit('late', local(10, 23, 50)), visit('early', local(10, 0, 10)), visit('other', local(8, 12))];
});
afterEach(() => { client.clear(); jest.useRealTimers(); });

it('moves a whole day at once, keeps the times and shows the new day before the server answers', async () => {
  let confirm!: () => void;
  mockUpdateDates.mockReturnValue(new Promise<void>((resolve) => { confirm = resolve; }));
  await open();
  await moveFirstDay();

  // Times close to midnight stay on the chosen local day.
  const moved = [
    { id: 'late', visitedAt: new Date(2024, 4, 3, 23, 50).toISOString() },
    { id: 'early', visitedAt: new Date(2024, 4, 3, 0, 10).toISOString() },
  ];
  expect(mockUpdateDates.mock.calls).toEqual([['token', moved]]);
  expect(screen.getByText('2 Besuche auf den 3. Mai 2024 umdatiert.')).toBeTruthy();
  expect(screen.getByText(/03\.05\.2024 • 2 Besuche/)).toBeTruthy();
  expect(screen.queryByText(/10\.06\.2025/)).toBeNull();
  expect(screen.queryByTestId('timeline-selection-bar')).toBeNull();

  const invalidate = jest.spyOn(client, 'invalidateQueries');
  mockServer = mockServer.map((entry) => ({ ...entry, ...moved.find(({ id }) => id === entry.id) }));
  await act(async () => { confirm(); });
  await flush();
  expect(invalidate).toHaveBeenCalled();
  expect(screen.getByText(/03\.05\.2024 • 2 Besuche/)).toBeTruthy();
});

it.each([
  [new HttpStatusError(500, ''), /behalten ihr bisheriges Datum/],
  [new HttpStatusError(404, ''), /inzwischen gelöscht. Deshalb wurde kein Datum geändert/],
  [new HttpStatusError(502, ''), /keine Bestätigung/],
  [new TypeError('Network request failed'), /keine Bestätigung/],
])('takes the dates back and keeps the selection after %s', async (error, message) => {
  mockUpdateDates.mockRejectedValue(error);
  await open();
  await moveFirstDay();
  expect(screen.getByText(message)).toBeTruthy();
  expect(screen.queryByText(/umdatiert/)).toBeNull();
  expect(screen.getByText(/10\.06\.2025 • 2 Besuche/)).toBeTruthy();
  expect(screen.getByText('2 ausgewählt')).toBeTruthy();
});

it('takes the dates back and reports the failure after the history was left', async () => {
  let refuse!: (error: Error) => void;
  mockUpdateDates.mockReturnValue(new Promise<void>((_, reject) => { refuse = reject; }));
  const view = await open();
  await moveFirstDay();
  await view.unmount();
  await act(async () => { refuse(new HttpStatusError(500, '')); });
  expect(mockMessage).toHaveBeenCalledWith('Besuchsdatum ändern', expect.stringContaining('bisheriges Datum'));
  const data = client.getQueryData<{ stampings: ProfileVisitEntry[] }>(['profile-overview', 'alice']);
  expect(data?.stampings.map((entry) => entry.visitedAt)).toEqual(mockServer.map((entry) => entry.visitedAt));
});

it('keeps the new dates when a reload brings the old ones back before the server confirms', async () => {
  let confirm!: () => void;
  mockUpdateDates.mockReturnValue(new Promise<void>((resolve) => { confirm = resolve; }));
  await open();
  await moveFirstDay();
  await act(async () => { await client.refetchQueries(); });
  await flush();
  expect(screen.getByText(/03\.05\.2024 • 2 Besuche/)).toBeTruthy();
  expect(screen.queryByText(/10\.06\.2025/)).toBeNull();
  await act(async () => { confirm(); });
});

it('uses the times loaded while the dialog was open', async () => {
  mockUpdateDates.mockResolvedValue(undefined);
  await open();
  await fireEvent(row('late'), 'longPress');
  await fireEvent.press(screen.getByText('Datum ändern'));
  mockServer = [visit('late', local(10, 7, 30)), ...mockServer.slice(1)];
  await act(async () => { await client.refetchQueries(); });
  await flush();
  await fireEvent.press(screen.getByText('3. Mai wählen'));
  await fireEvent.press(screen.getByText('Übernehmen'));
  await flush();
  expect(mockUpdateDates).toHaveBeenCalledWith('token', [{ id: 'late', visitedAt: new Date(2024, 4, 3, 7, 30).toISOString() }]);
});

it('allows a day the visit only left while the dialog was open', async () => {
  mockUpdateDates.mockResolvedValue(undefined);
  mockServer = [visit('late', new Date(2024, 4, 3, 9).toISOString())];
  await open();
  await fireEvent(row('late'), 'longPress');
  await fireEvent.press(screen.getByText('Datum ändern'));
  await fireEvent.press(screen.getByText('3. Mai wählen'));
  await fireEvent.press(screen.getByText('Übernehmen'));
  expect(mockUpdateDates).not.toHaveBeenCalled();
  mockServer = [visit('late', local(11, 9))];
  await act(async () => { await client.refetchQueries(); });
  await flush();
  expect(screen.getByText('Bisher: 11. Juni 2025')).toBeTruthy();
  await fireEvent.press(screen.getByText('Übernehmen'));
  await flush();
  expect(mockUpdateDates).toHaveBeenCalledWith('token', [{ id: 'late', visitedAt: new Date(2024, 4, 3, 9).toISOString() }]);
});

it('closes the dialog for good when the selected visit disappears', async () => {
  await open();
  await fireEvent(row('late'), 'longPress');
  await fireEvent.press(screen.getByText('Datum ändern'));
  mockServer = mockServer.slice(1);
  await act(async () => { await client.refetchQueries(); });
  await flush();
  expect(screen.queryByText('Übernehmen')).toBeNull();
  await fireEvent.press(row('early'));
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(screen.queryByText('Übernehmen')).toBeNull();
});

it('reports a failure on top of the page that covers the history', async () => {
  let refuse!: (error: Error) => void;
  mockUpdateDates.mockReturnValue(new Promise<void>((_, reject) => { refuse = reject; }));
  const view = await open();
  await moveFirstDay();
  mockFocused = false;
  const onBack = jest.spyOn(BackHandler, 'addEventListener');
  await view.rerender(<QueryClientProvider client={client}><ProfileTimelineScreen /></QueryClientProvider>);
  await act(async () => { refuse(new HttpStatusError(500, '')); });
  expect(mockMessage).toHaveBeenCalledWith('Besuchsdatum ändern', expect.stringContaining('bisheriges Datum'));
  // "Back" belongs to the covering page, not to the selection below it.
  expect(onBack).not.toHaveBeenCalled();
  onBack.mockRestore();
});

it('starts with a long press, has one main action and leaves out visits waiting for their upload', async () => {
  mockOffline.entries = [{ id: 'early' }];
  mockOffline.uploaded = [{ id: 'other' }];
  await open();
  expect(screen.getByText('Alle Abzeichen entdecken')).toBeTruthy();
  await fireEvent(row('late'), 'longPress');
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(screen.queryByText('Alle Abzeichen entdecken')).toBeNull();
  expect(row('late').props.accessibilityState).toMatchObject({ checked: true });
  expect(row('early').props.accessibilityState).toMatchObject({ disabled: true });
  expect(row('other').props.accessibilityState).toMatchObject({ disabled: true });
  await fireEvent.press(row('late'));
  expect(screen.getByText('0 ausgewählt')).toBeTruthy();
  await fireEvent.press(screen.getByText('Alle auswählen'));
  expect(screen.getByText('1 ausgewählt')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Abbrechen'));
  expect(screen.getByText('Alle Abzeichen entdecken')).toBeTruthy();
});

it('explains offline why the date cannot be changed', async () => {
  mockAuth.canPerformWrites = false;
  await open();
  await fireEvent(row('late'), 'longPress');
  expect(screen.getByText('Das Datum lässt sich nur mit Internetverbindung ändern.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Datum ändern'));
  expect(screen.queryByText('Übernehmen')).toBeNull();
});

it('shows the history of a friend without any selection', async () => {
  mockParams.userId = 'bob';
  await open();
  expect(screen.queryByText('Auswählen')).toBeNull();
  await fireEvent(row('late'), 'longPress');
  expect(screen.queryByTestId('timeline-selection-bar')).toBeNull();
});

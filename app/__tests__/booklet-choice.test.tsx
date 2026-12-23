import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Pressable, Text } from 'react-native';

import { BookletChoiceProvider } from '@/components/booklet-choice-provider';
import type { StampBooklet, Stampbox } from '@/lib/api';
import { useBookletChoice } from '@/lib/booklet-choice';

const booklet = (ID: string, name: string, isPrimary = false): StampBooklet => ({ ID, name, isPrimary, visitedCount: 1, totalCount: 222 });
const stamp = { ID: 'stamp', name: 'Brocken', number: '9' } as Stampbox;
let mockBooklets: StampBooklet[] = [];
let mockCanRecord = false;
const mockRecord = jest.fn();
const mockCreate = jest.fn();
const mockResult = jest.fn();

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'visit' }));
jest.mock('@/lib/api', () => ({ createStampings: (...args: unknown[]) => mockCreate(...args) }));
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => ({ canRecord: mockCanRecord, record: mockRecord }) }));
jest.mock('@/lib/queries', () => ({
  useStampBookletsQuery: () => ({ data: mockBooklets }),
  useStampVisitsByBookletQuery: () => ({ data: { second: '2019-08-03T10:00:00Z' } }),
  useAuthorizedRequest: () => (request: (token: string) => unknown) => request('token'),
}));

function Stamping() {
  const { chooseBooklets } = useBookletChoice();
  return <Pressable onPress={() => { void chooseBooklets([stamp]).then(mockResult); }}><Text>Besuch stempeln</Text></Pressable>;
}
async function open() {
  render(<BookletChoiceProvider><Stamping /></BookletChoiceProvider>);
  await act(async () => { fireEvent.press(screen.getByText('Besuch stempeln')); });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCreate.mockResolvedValue(undefined);
  mockCanRecord = false;
  mockBooklets = [booklet('first', 'Heft 2024', true), booklet('second', 'Heft mit Mia')];
});

test('asks nothing with a single booklet', async () => {
  mockBooklets = [booklet('first', 'Mein Stempelheft', true)];
  await open();
  expect(screen.queryByText('In welche Hefte?')).toBeNull();
  expect(mockResult).toHaveBeenCalledWith('primary');
});

test('stamps several booklets at once and leaves the primary one to the caller', async () => {
  await open();
  expect(screen.getByRole('checkbox', { name: /Heft 2024/ })).toBeChecked();
  fireEvent.press(screen.getByLabelText('Heft mit Mia, zuletzt gestempelt am 3.8.2019'));
  await act(async () => { fireEvent.press(screen.getByText('In 2 Hefte stempeln')); });
  expect(mockResult).toHaveBeenCalledWith('primary');
  expect(mockCreate).toHaveBeenCalledWith('token', [expect.objectContaining({ id: 'visit', stampId: 'stamp', bookletId: 'second' })]);
});

test('stamps only another booklet and corrects the message when saving fails', async () => {
  mockCreate.mockRejectedValue(new Error('offline'));
  await open();
  fireEvent.press(screen.getByLabelText(/Heft 2024/));
  expect(screen.getByRole('button', { name: 'Stempeln' })).toBeDisabled();
  fireEvent.press(screen.getByLabelText(/Heft mit Mia/));
  await act(async () => { fireEvent.press(screen.getByText('Stempeln')); });
  expect(mockResult).toHaveBeenCalledWith('others');
  await waitFor(() => expect(screen.getByText(/konnte nicht gestempelt werden/)).toBeTruthy());
});

test('records other booklets in the offline queue and cancels without stamping', async () => {
  mockCanRecord = true;
  await open();
  fireEvent.press(screen.getByLabelText(/Heft mit Mia/));
  await act(async () => { fireEvent.press(screen.getByText('In 2 Hefte stempeln')); });
  expect(mockRecord).toHaveBeenCalledWith(stamp, 'second');
  expect(mockCreate).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(screen.getByText('Besuch stempeln')); });
  await act(async () => { fireEvent.press(screen.getByText('Abbrechen')); });
  expect(mockResult).toHaveBeenLastCalledWith('cancelled');
  expect(mockRecord).toHaveBeenCalledTimes(1);
});

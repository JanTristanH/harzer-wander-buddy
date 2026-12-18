import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BookletScanner } from '@/components/booklet-scanner';

const mockStamps = ['1', '2'].map(number => ({ ID: number, number, name: 'Test' }));
const mockRefetch = jest.fn();
const mockCreate = jest.fn();

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ canPerformWrites: true }) }));
jest.mock('@/lib/queries', () => ({
  useStampsOverviewQuery: () => ({ data: { stamps: mockStamps }, refetch: mockRefetch }),
  useAuthorizedRequest: () => (callback: (token: string) => unknown) => callback('test'),
}));
jest.mock('@/lib/api', () => ({ createStamping: (...args: unknown[]) => mockCreate(...args) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('@/components/zoomable-photo', () => ({ ZoomablePhoto: () => null }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'View' }));
jest.mock('@/lib/booklet-photo', () => ({
  loadImagePicker: async () => ({
    launchImageLibraryAsync: async () => ({ assets: [{ uri: 'photo', width: 3, height: 4 }] }),
  }),
  readPhoto: async () => ({ uri: 'photo', pixels: { width: 3, height: 4, data: new Uint8Array(48) } }),
}));

async function review() {
  const close = jest.fn();
  render(<BookletScanner onClose={close} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  fireEvent.press(await screen.findByText('1 Foto auswerten'));
  fireEvent.press(await screen.findByText('Alle'));
  fireEvent.press(screen.getByText('Zur Übersicht'));
  return close;
}

beforeEach(() => {
  mockRefetch.mockReset().mockResolvedValue({ data: { stamps: mockStamps } });
  mockCreate.mockReset().mockResolvedValue({});
});

test('counts confirmed stamps across retries and closes only on request', async () => {
  mockCreate.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error());
  const close = await review();
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText(/1 gespeichert\. Bitte/)).toBeTruthy();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
  fireEvent.press(screen.getByText('1 mit heutigem Datum speichern'));
  expect(await screen.findByText(/1 gespeichert\. Bitte/)).toBeTruthy();
  fireEvent.press(screen.getByText('1 mit heutigem Datum speichern'));
  expect(await screen.findByText('2 neue Stempel wurden gespeichert.')).toBeTruthy();
  expect(mockCreate.mock.calls.map(call => call[1])).toEqual(['1', '2', '2', '2']);
  expect(screen.queryByText('Foto aufnehmen')).toBeNull();
  expect(close).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Zur Stempelliste'));
  expect(close).toHaveBeenCalledTimes(1);
});

test('closing the review exits without saving or reporting success', async () => {
  const close = await review();
  fireEvent.press(screen.getByText('Schließen'));
  expect(close).toHaveBeenCalledTimes(1);
  expect(mockCreate).not.toHaveBeenCalled();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
});

test('reports already collected stamps without claiming new writes', async () => {
  mockRefetch.mockResolvedValue({ data: { stamps: mockStamps.map(s => ({ ...s, hasVisited: true })) } });
  await review();
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText('Schon gesammelt')).toBeTruthy();
  expect(mockCreate).not.toHaveBeenCalled();
});

test('waits for confirmation and counts only newly saved stamps', async () => {
  mockRefetch.mockResolvedValue({ data: { stamps: [mockStamps[0], { ...mockStamps[1], hasVisited: true }] } });
  let confirm!: () => void;
  mockCreate.mockReturnValueOnce(new Promise<void>(resolve => { confirm = resolve; }));
  await review();
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText('Stempel 1 von 1 speichern …')).toBeTruthy();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
  await act(async () => { confirm(); });
  expect(await screen.findByText('1 neuer Stempel wurde gespeichert.')).toBeTruthy();
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

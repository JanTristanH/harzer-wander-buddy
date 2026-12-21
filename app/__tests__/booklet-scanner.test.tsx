import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { BookletScanner } from '@/components/booklet-scanner';

const mockStamps = ['1', '2'].map(number => ({ ID: number, number, name: `Stempel ${number}` }));
const mockRefetch = jest.fn();
const mockCreate = jest.fn();

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ canPerformWrites: true }) }));
jest.mock('@/lib/queries', () => ({
  useStampsOverviewQuery: () => ({ data: { stamps: mockStamps }, refetch: mockRefetch }),
  useAuthorizedRequest: () => (callback: (token: string) => unknown) => callback('test'),
}));
jest.mock('@/lib/api', () => ({ createStampings: (...args: unknown[]) => mockCreate(...args) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `visit-${++mockUuid}` }));
jest.mock('@/components/zoomable-photo', () => ({ ZoomablePhoto: () => null }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'View' }));
let mockTurns = 0;
jest.mock('@/lib/booklet-photo', () => {
  const readPhoto = async () => ({ uri: 'photo', pixels: { width: 3, height: 4, data: new Uint8Array(48) } });
  return {
    loadImagePicker: async () => ({
      launchImageLibraryAsync: async () => ({ assets: [{ uri: 'photo', width: 3, height: 4 }] }),
    }),
    readPhoto,
    readUprightPhoto: async () => ({ ...await readPhoto(), turns: mockTurns }),
  };
});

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
  mockUuid = 0;
  mockTurns = 0;
});

test('reads a sideways spread in a portrait photo as two pages', async () => {
  mockTurns = 1;
  render(<BookletScanner onClose={jest.fn()} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  expect(await screen.findByText('Einzelseite')).toBeTruthy();
  fireEvent.press(screen.getByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 2')).toBeTruthy();
  fireEvent.press(screen.getByText('Nächste Seite'));
  expect(await screen.findByText('Nr. 13–24')).toBeTruthy();
});

test('keeps a page count chosen by hand for sideways photos', async () => {
  mockTurns = 1;
  render(<BookletScanner onClose={jest.fn()} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  fireEvent.press(await screen.findByText('Einzelseite'));
  fireEvent.press(screen.getByText('Doppelseite'));
  fireEvent.press(screen.getByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 1')).toBeTruthy();
});

test('lists each selected stamp on its own row in the review', async () => {
  await review();
  for (const number of ['1', '2']) {
    const row = within(screen.getByTestId(`stamp-row-${number}`));
    expect(row.getByText(number)).toBeTruthy();
    expect(row.getByText(`Stempel ${number}`)).toBeTruthy();
  }
});

test('saves the selection in one batch and keeps it after a failed attempt', async () => {
  mockCreate.mockRejectedValueOnce(new Error());
  const close = await review();
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText(/Es wurde nichts gespeichert/)).toBeTruthy();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText('2 neue Stempel wurden gespeichert.')).toBeTruthy();
  // The retry reuses the visit IDs, so a lost success cannot create duplicates.
  const attempt = [{ id: 'visit-1', stampId: '1' }, { id: 'visit-2', stampId: '2' }];
  expect(mockCreate.mock.calls.map(call => call[1])).toEqual([attempt, attempt]);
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

test('rejects the entire batch if a selected number has a different ID after refetch', async () => {
  mockRefetch.mockResolvedValue({ data: { stamps: [mockStamps[0], { ...mockStamps[1], ID: 'new' }] } });
  await review();
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText(/Es wurde nichts gespeichert/)).toBeTruthy();
  expect(mockCreate).not.toHaveBeenCalled();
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
  expect(await screen.findByText('1 Stempel speichern …')).toBeTruthy();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
  await act(async () => { confirm(); });
  expect(await screen.findByText('1 neuer Stempel wurde gespeichert.')).toBeTruthy();
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(mockCreate.mock.calls[0][1]).toEqual([{ id: 'visit-1', stampId: '1' }]);
});

test('reports success when the batch committed but its response was lost', async () => {
  const onSaved = jest.fn();
  mockCreate.mockRejectedValueOnce(new Error('network'));
  mockRefetch.mockResolvedValueOnce({ data: { stamps: mockStamps } })
    .mockResolvedValueOnce({ data: { stamps: mockStamps.map(s => ({ ...s, hasVisited: true })) } });
  render(<BookletScanner onClose={jest.fn()} onSaved={onSaved} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  fireEvent.press(await screen.findByText('1 Foto auswerten'));
  fireEvent.press(await screen.findByText('Alle'));
  fireEvent.press(screen.getByText('Zur Übersicht'));
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText('2 neue Stempel wurden gespeichert.')).toBeTruthy();
  expect(screen.queryByText(/nichts gespeichert/)).toBeNull();
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test('says the result is unknown when the server cannot be checked after a failure', async () => {
  mockCreate.mockRejectedValueOnce(new Error('network'));
  mockRefetch.mockResolvedValueOnce({ data: { stamps: mockStamps } }).mockRejectedValueOnce(new Error('offline'));
  await review();
  fireEvent.press(screen.getByText('2 mit heutigem Datum speichern'));
  expect(await screen.findByText(/ist unklar/)).toBeTruthy();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
});

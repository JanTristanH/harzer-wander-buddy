import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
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
let mockMarked: unknown[] = [];
let mockCropGate: Promise<void> = Promise.resolve();
jest.mock('@/lib/booklet-photo', () => {
  const readPhoto = async () => ({ uri: 'photo', pixels: { width: 3, height: 4, data: new Uint8Array(48) } });
  return {
    loadImagePicker: async () => ({
      launchImageLibraryAsync: async () => ({ assets: [{ uri: 'photo', width: 3, height: 4 }] }),
    }),
    readPhoto,
    rotatePhoto: async () => ({ uri: 'turned', width: 4, height: 3 }),
    cropPass: async (uri: string) => {
      await mockCropGate;
      return { uri: `crop-of-${uri}`, width: 2, height: 1 };
    },
    readUprightPhoto: async () => ({ ...await readPhoto(), turns: mockTurns }),
    readMarkedPhoto: async (uri: string, corners: unknown) => {
      mockMarked.push(corners);
      return { ...await readPhoto(), turns: 0, corners };
    },
  };
});

// Touches on the corner canvas: a touch adds or grabs a corner, a move drags it.
function touch(canvas: ReturnType<typeof screen.getByLabelText>, x: number, y: number, to?: [number, number]) {
  fireEvent(canvas, 'responderGrant', { nativeEvent: { locationX: x, locationY: y } });
  if (to) fireEvent(canvas, 'responderMove', { nativeEvent: { locationX: to[0], locationY: to[1] } });
  fireEvent(canvas, 'responderRelease', {});
}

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
  mockMarked = [];
  mockCropGate = Promise.resolve();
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

test('marks the four pass corners of a photo and reads its fields from them', async () => {
  render(<BookletScanner onClose={jest.fn()} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  expect(await screen.findByText('Ecken automatisch')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Ecken von Foto 1 setzen'));
  const canvas = screen.getByLabelText('Ecke des Passes markieren');
  fireEvent(canvas, 'layout', { nativeEvent: { layout: { width: 300, height: 400 } } });
  // Counterclockwise corners are rejected but kept for correction.
  [[30, 40], [30, 360], [270, 360], [270, 40]].forEach(([x, y]) => touch(canvas, x, y));
  fireEvent.press(screen.getByText('Ecken übernehmen'));
  expect(screen.getByText(/nicht im Uhrzeigersinn/)).toBeTruthy();
  // Dragging two corners puts them in clockwise order.
  touch(canvas, 30, 360, [270, 40]);
  touch(canvas, 270, 40.5, [30, 360]);
  // A further touch away from the corners adds nothing.
  touch(canvas, 150, 200);
  fireEvent.press(screen.getByText('Ecken übernehmen'));
  expect(await screen.findByText('Ecken gesetzt')).toBeTruthy();
  // The list shows the pass cropped upright instead of the whole photo.
  await waitFor(() => expect(screen.getByLabelText('Foto 1 vergrößern').findAll((node: { props: { source?: { uri?: string } } }) => node.props.source?.uri === 'crop-of-photo').length).toBeGreaterThan(0));
  fireEvent.press(screen.getByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 1')).toBeTruthy();
  expect(mockMarked).toEqual([[{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]]);
});

test('finishes the page review with the button at the top', async () => {
  const close = jest.fn();
  render(<BookletScanner onClose={close} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  fireEvent.press(await screen.findByText('1 Foto auswerten'));
  fireEvent.press(await screen.findByText('Alle'));
  fireEvent.press(screen.getByText('Fertig'));
  expect(await screen.findByText('Auswahl prüfen')).toBeTruthy();
  expect(screen.getByText('2 mit heutigem Datum speichern')).toBeTruthy();
  expect(close).not.toHaveBeenCalled();
});

test('turns marked corners with the photo and sets the page count from them', async () => {
  render(<BookletScanner onClose={jest.fn()} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  fireEvent.press(await screen.findByLabelText('Ecken von Foto 1 setzen'));
  const canvas = screen.getByLabelText('Ecke des Passes markieren');
  fireEvent(canvas, 'layout', { nativeEvent: { layout: { width: 300, height: 400 } } });
  // A wide spread across the portrait photo.
  [[30, 100], [270, 100], [270, 220], [30, 220]].forEach(([x, y]) => touch(canvas, x, y));
  fireEvent.press(screen.getByText('Ecken übernehmen'));
  expect(await screen.findByText('Doppelseite')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Foto 1 drehen'));
  await act(async () => {});
  expect(screen.queryByText(/nicht gedreht/)).toBeNull();
  expect(screen.getByText('Ecken gesetzt')).toBeTruthy();
  expect(screen.getByText('Doppelseite')).toBeTruthy();
  fireEvent.press(screen.getByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 2')).toBeTruthy();
  const [corners] = mockMarked as { x: number; y: number }[][];
  [[0.75, 0.1], [0.75, 0.9], [0.45, 0.9], [0.45, 0.1]].forEach(([x, y], i) => {
    expect(corners[i].x).toBeCloseTo(x);
    expect(corners[i].y).toBeCloseTo(y);
  });
});

test('keeps corrections on scanned pages when the crop of the pass arrives late', async () => {
  let finishCrop!: () => void;
  mockCropGate = new Promise(resolve => { finishCrop = resolve; });
  render(<BookletScanner onClose={jest.fn()} />);
  fireEvent.press(screen.getByText('Fotos auswählen'));
  fireEvent.press(await screen.findByLabelText('Ecken von Foto 1 setzen'));
  const canvas = screen.getByLabelText('Ecke des Passes markieren');
  fireEvent(canvas, 'layout', { nativeEvent: { layout: { width: 300, height: 400 } } });
  [[30, 40], [270, 40], [270, 360], [30, 360]].forEach(([x, y]) => touch(canvas, x, y));
  fireEvent.press(screen.getByText('Ecken übernehmen'));
  fireEvent.press(await screen.findByText('1 Foto auswerten'));
  fireEvent.press(await screen.findByText('Alle'));
  expect(screen.getByText('2 neue Stempel im Stapel')).toBeTruthy();
  await act(async () => { finishCrop(); });
  fireEvent.press(screen.getByText('Fotos'));
  fireEvent.press(await screen.findByText('1 Foto auswerten'));
  expect(await screen.findByText('2 neue Stempel im Stapel')).toBeTruthy();
});

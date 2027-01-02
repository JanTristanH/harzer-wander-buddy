import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BookletScanner } from '@/components/booklet-scanner';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { subscribeStampingSuccess } from '@/lib/stamping-feedback';

const mockStamps: { ID: string; number: string; name: string; hasVisited?: boolean }[] = ['1', '2'].map(number => ({ ID: number, number, name: `Stempel ${number}` }));
const mockSpecials = ['Jungborn', 'Aholzwarte'].map(name => ({ ID: name, number: 'S', name }));
const mockBookletVisits = [{ ID: 'visit', stamp_ID: '1' }];
const mockRefetch = jest.fn();
const mockCreate = jest.fn();
const mockFeedback = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn() }));
let mockOnboarded = true;
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ canPerformWrites: true, hasCompletedOnboarding: mockOnboarded }),
  useIdTokenClaims: () => ({ sub: 'alice' }),
}));
jest.mock('@/components/visit-day-field', () => {
  const { Text } = jest.requireActual('react-native');
  return { VisitDayField: ({ onChange }: { onChange: (day: Date) => void }) => <>
    <Text onPress={() => onChange(new Date(2026, 2, 29))}>29. März wählen</Text>
    <Text onPress={() => onChange(new Date())}>Heute wählen</Text>
  </> };
});
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/queries', () => ({
  useStampsOverviewQuery: () => ({ data: { stamps: mockStamps }, refetch: mockRefetch }),
  useBookletVisitsQuery: () => ({ data: mockBookletVisits, refetch: async () => ({ data: mockBookletVisits }) }),
  useAuthorizedRequest: () => (callback: (token: string) => unknown) => callback('test'),
}));
jest.mock('@/lib/api', () => ({
  createStampings: (...args: unknown[]) => mockCreate(...args),
  fetchStampingFeedback: (...args: unknown[]) => mockFeedback(...args),
}));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `visit-${++mockUuid}` }));
jest.mock('@/components/zoomable-photo', () => ({ ZoomablePhoto: () => null }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'View' }));
let mockTurns = 0;
let mockNumbers: (number | null)[] = [];
let mockMarked: unknown[] = [];
// Holds a photo while its numbers are read, by the count of numbers read before.
let mockNumberGates: Promise<void>[] = [];
let mockUnreadable: number[] = [];
let mockPhotoCount = 0;
let mockCropGate: Promise<void> = Promise.resolve();
let mockLines: unknown[] = [];
jest.mock('@/lib/booklet-dates', () => ({ ...jest.requireActual('@/lib/booklet-dates'), readTextLines: async () => mockLines }));
jest.mock('@/lib/booklet-photo', () => {
  const readPhoto = async () => ({ uri: 'photo', pixels: { width: 3, height: 4, data: new Uint8Array(48) } });
  return {
    loadImagePicker: async () => ({
      launchImageLibraryAsync: async () => ({ assets: [{ uri: 'photo', width: 3, height: 4 }] }),
    }),
    readPhoto,
    readPageNumber: async (_uri: string, _turns: number, _sides: unknown, onField: (count: number) => void) => {
      onField(1);
      await mockNumberGates.shift();
      onField(2);
      return mockNumbers.shift() ?? null;
    },
    rotatePhoto: async () => ({ uri: 'turned', width: 4, height: 3 }),
    cropPass: async (uri: string) => {
      await mockCropGate;
      return { uri: `crop-of-${uri}`, width: 2, height: 1 };
    },
    readUprightPhoto: async () => {
      if (mockUnreadable.includes(++mockPhotoCount)) throw new Error();
      return { ...await readPhoto(), turns: mockTurns };
    },
    readMarkedPhoto: async (uri: string, corners: unknown) => {
      mockMarked.push(corners);
      return { ...await readPhoto(), turns: 0, corners };
    },
  };
});

// Touches on the corner canvas: a touch adds or grabs a corner, a move drags it.
async function touch(canvas: ReturnType<typeof screen.getByLabelText>, x: number, y: number, to?: [number, number]) {
  await fireEvent(canvas, 'responderGrant', { nativeEvent: { locationX: x, locationY: y } });
  if (to) await fireEvent(canvas, 'responderMove', { nativeEvent: { locationX: to[0], locationY: to[1] } });
  await fireEvent(canvas, 'responderRelease', {});
}

const badge = (id: string, name: string) => ({ id, name, category: 'Leistungsabzeichen', frame: id, icon: 'feather' as const, condition: '', unlocked: true, acquiredAt: null, titles: [], progress: [], required: [] });
const feedback = (...newBadges: ReturnType<typeof badge>[]) => ({
  visitIds: ['visit-1', 'visit-2'], visitCount: 2, beforeCount: 6, afterCount: 8, newPlaces: 2, repeatCount: 0,
  places: [], visitedAt: null, newBadges, nextGoal: null,
});

async function review(booklet?: { ID: string; name: string }) {
  const close = jest.fn();
  await render(<BookletScanner booklet={booklet} onClose={close} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Alle'));
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  return close;
}

beforeEach(() => {
  mockStamps.splice(2);
  jest.mocked(triggerHaptic).mockClear();
  mockRefetch.mockReset().mockResolvedValue({ data: { stamps: mockStamps } });
  mockCreate.mockReset().mockResolvedValue({});
  mockFeedback.mockReset().mockResolvedValue(feedback());
  mockPush.mockReset();
  mockOnboarded = true;
  mockUuid = 0;
  mockTurns = 0;
  mockNumbers = [1];
  mockMarked = [];
  mockNumberGates = [];
  mockUnreadable = [];
  mockPhotoCount = 0;
  mockCropGate = Promise.resolve();
  mockLines = [];
});

test('reads a sideways spread in a portrait photo as two pages', async () => {
  mockTurns = 1;
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  expect(await screen.findByText('Einzelseite')).toBeTruthy();
  await fireEvent.press(screen.getByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 2')).toBeTruthy();
  await fireEvent.press(screen.getByText('Nächste Seite'));
  expect(await screen.findByText('Nr. 13–24')).toBeTruthy();
});

test('keeps a page count chosen by hand for sideways photos', async () => {
  mockTurns = 1;
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('Einzelseite'));
  await fireEvent.press(screen.getByText('Doppelseite'));
  await fireEvent.press(screen.getByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 1')).toBeTruthy();
});

test('asks for the page of an unread photo before the selection can be saved', async () => {
  mockNumbers = [217, null];
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await screen.findByText('1 Foto auswerten');
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('2 Fotos auswerten'));
  expect(await screen.findByText('Nr. 217–222')).toBeTruthy();
  // The button at the top leads to the open page instead of past it.
  await fireEvent.press(screen.getByText('Fertig'));
  expect(screen.getByText('Seite 2 von 2')).toBeTruthy();
  expect(screen.getByText(/keine Stempelnummern gefunden/)).toBeTruthy();
  expect(screen.getByText('Vermutlich Nr. 13–24')).toBeTruthy();
  await fireEvent.press(screen.getByText('Fertig'));
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  expect(screen.getByText('Seite 2 von 2')).toBeTruthy();
  // Confirming the guess is enough.
  await fireEvent.press(screen.getByLabelText('Nr. 13–24'));
  expect(screen.getByText('Nr. 13–24')).toBeTruthy();
  expect(screen.queryByLabelText('Nr. 1–12')).toBeNull();
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  expect(screen.getByText('Auswahl prüfen')).toBeTruthy();
});

test('guesses an unread number from the photo before', async () => {
  mockNumbers = [205, 133, null];
  await addPhotos(3);
  await screen.findByText('Seite 1 von 3');
  await fireEvent.press(screen.getByText('Fertig'));
  expect(screen.getByText('Vermutlich Nr. 145–156')).toBeTruthy();
});

test('reads a photo added after the last page of the booklet', async () => {
  mockNumbers = [217, 25];
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Fotos'));
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('2 Fotos auswerten'));
  await fireEvent.press(await screen.findByText('Nächste Seite'));
  expect(screen.getByText('Nr. 25–36')).toBeTruthy();
});

test('corrects the page during the review and saves its stamps', async () => {
  mockNumbers = [13];
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Alle'));
  expect(screen.getByText('Nr. 13–24')).toBeTruthy();
  expect(screen.queryByText(/keine Stempelnummern gefunden/)).toBeNull();
  expect(screen.getByText('Insgesamt 0 neue Stempel')).toBeTruthy();
  // Only the recognized page shows until the others are asked for.
  expect(screen.queryByLabelText('Nr. 1–12')).toBeNull();
  await fireEvent.press(screen.getByText('Seite ändern'));
  await fireEvent.press(screen.getByLabelText('Nr. 1–12'));
  expect(screen.getByText('Nr. 1–12')).toBeTruthy();
  expect(screen.getByText('Insgesamt 2 neue Stempel')).toBeTruthy();
  await fireEvent.press(screen.getByText('Fertig'));
  expect(await screen.findByText('Auswahl prüfen')).toBeTruthy();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText('2 neue Stempel wurden gespeichert.')).toBeTruthy();
});

test('reads the photo again when the corrected page gives it another side', async () => {
  mockTurns = 1;
  mockNumbers = [217];
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 1')).toBeTruthy();
  await fireEvent.press(screen.getByText('Seite ändern'));
  await fireEvent.press(screen.getByLabelText('Nr. 193–204'));
  expect(await screen.findByText('Seite 1 von 2')).toBeTruthy();
  expect(screen.getByText('Nr. 193–204')).toBeTruthy();
});

test('saves the selection in one batch and keeps it after a failed attempt', async () => {
  mockCreate.mockRejectedValueOnce(new Error());
  const close = await review();
  expect(screen.getByText('Stempel 1')).toBeTruthy();
  expect(screen.getByText('Stempel 2')).toBeTruthy();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText(/Es wurde nichts gespeichert/)).toBeTruthy();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText('2 neue Stempel wurden gespeichert.')).toBeTruthy();
  expect(screen.getByText('2 neue Stempel', { includeHiddenElements: true })).toBeTruthy();
  // The finished scan, the failed attempt and the saved stamps are felt once each.
  expect(jest.mocked(triggerHaptic).mock.calls).toEqual([['success'], ['error'], ['success']]);
  // The retry reuses the visit IDs, so a lost success cannot create duplicates.
  const attempt = [{ id: 'visit-1', stampId: '1' }, { id: 'visit-2', stampId: '2' }];
  expect(mockCreate.mock.calls.map(call => call[1])).toEqual([attempt, attempt]);
  expect(screen.queryByText('Fotos aufnehmen')).toBeNull();
  expect(close).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Zur Stempelliste'));
  expect(close).toHaveBeenCalledTimes(1);
});

test('closing the review exits without saving or reporting success', async () => {
  const close = await review();
  await fireEvent.press(screen.getByText('Schließen'));
  expect(close).toHaveBeenCalledTimes(1);
  expect(mockCreate).not.toHaveBeenCalled();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
});

test('rejects the entire batch if a selected number has a different ID after refetch', async () => {
  mockRefetch.mockResolvedValue({ data: { stamps: [mockStamps[0], { ...mockStamps[1], ID: 'new' }] } });
  await review();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText(/Es wurde nichts gespeichert/)).toBeTruthy();
  expect(mockCreate).not.toHaveBeenCalled();
});

test('reports already collected stamps without claiming new writes', async () => {
  mockRefetch.mockResolvedValue({ data: { stamps: mockStamps.map(s => ({ ...s, hasVisited: true })) } });
  await review();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText('Schon gesammelt')).toBeTruthy();
  expect(mockCreate).not.toHaveBeenCalled();
});

test('waits for confirmation and counts only newly saved stamps', async () => {
  mockRefetch.mockResolvedValue({ data: { stamps: [mockStamps[0], { ...mockStamps[1], hasVisited: true }] } });
  let confirm!: () => void;
  mockCreate.mockReturnValueOnce(new Promise<void>(resolve => { confirm = resolve; }));
  await review();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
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
  await render(<BookletScanner onClose={jest.fn()} onSaved={onSaved} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Alle'));
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText('2 neue Stempel wurden gespeichert.')).toBeTruthy();
  expect(screen.queryByText(/nichts gespeichert/)).toBeNull();
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test('says the result is unknown when the server cannot be checked after a failure', async () => {
  mockCreate.mockRejectedValueOnce(new Error('network'));
  mockRefetch.mockResolvedValueOnce({ data: { stamps: mockStamps } }).mockRejectedValueOnce(new Error('offline'));
  await review();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText(/ist unklar/)).toBeTruthy();
  expect(screen.queryByText('Zur Stempelliste')).toBeNull();
});

test('marks the four pass corners of a photo and reads its fields from them', async () => {
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  expect(await screen.findByText('Ecken automatisch')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Ecken von Foto 1 setzen'));
  const canvas = screen.getByLabelText('Ecke des Passes markieren');
  await fireEvent(canvas, 'layout', { nativeEvent: { layout: { width: 300, height: 400 } } });
  // Counterclockwise corners are rejected but kept for correction.
  for (const [x, y] of [[30, 40], [30, 360], [270, 360], [270, 40]]) await touch(canvas, x, y);
  await fireEvent.press(screen.getByText('Ecken übernehmen'));
  expect(screen.getByText(/nicht im Uhrzeigersinn/)).toBeTruthy();
  // Dragging two corners puts them in clockwise order.
  await touch(canvas, 30, 360, [270, 40]);
  await touch(canvas, 270, 40.5, [30, 360]);
  // A further touch away from the corners adds nothing.
  await touch(canvas, 150, 200);
  await fireEvent.press(screen.getByText('Ecken übernehmen'));
  expect(await screen.findByText('Ecken gesetzt')).toBeTruthy();
  // The list shows the pass cropped upright instead of the whole photo.
  await waitFor(() => expect(screen.getByLabelText('Foto 1 vergrößern').queryAll((node) => node.props.source?.uri === 'crop-of-photo').length).toBeGreaterThan(0));
  await fireEvent.press(screen.getByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 1')).toBeTruthy();
  expect(mockMarked).toEqual([[{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]]);
});

test('turns marked corners with the photo and sets the page count from them', async () => {
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByLabelText('Ecken von Foto 1 setzen'));
  const canvas = screen.getByLabelText('Ecke des Passes markieren');
  await fireEvent(canvas, 'layout', { nativeEvent: { layout: { width: 300, height: 400 } } });
  // A wide spread across the portrait photo.
  for (const [x, y] of [[30, 100], [270, 100], [270, 220], [30, 220]]) await touch(canvas, x, y);
  await fireEvent.press(screen.getByText('Ecken übernehmen'));
  expect(await screen.findByText('Doppelseite')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Foto 1 drehen'));
  await act(async () => {});
  expect(screen.queryByText(/nicht gedreht/)).toBeNull();
  expect(screen.getByText('Ecken gesetzt')).toBeTruthy();
  expect(screen.getByText('Doppelseite')).toBeTruthy();
  await fireEvent.press(screen.getByText('1 Foto auswerten'));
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
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByLabelText('Ecken von Foto 1 setzen'));
  const canvas = screen.getByLabelText('Ecke des Passes markieren');
  await fireEvent(canvas, 'layout', { nativeEvent: { layout: { width: 300, height: 400 } } });
  for (const [x, y] of [[30, 40], [270, 40], [270, 360], [30, 360]]) await touch(canvas, x, y);
  await fireEvent.press(screen.getByText('Ecken übernehmen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Alle'));
  expect(screen.getByText('Insgesamt 2 neue Stempel')).toBeTruthy();
  await act(async () => { finishCrop(); });
  await fireEvent.press(screen.getByText('Fotos'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  expect(await screen.findByText('Insgesamt 2 neue Stempel')).toBeTruthy();
});

test('saves into the opened booklet and skips only stamps already in it', async () => {
  await review({ ID: 'second', name: 'Heft mit Mia' });
  await fireEvent.press(screen.getByText('1 Stempel speichern'));
  expect(await screen.findByText('1 neuer Stempel wurde gespeichert.')).toBeTruthy();
  expect(mockCreate.mock.calls[0][1]).toEqual([{ id: 'visit-1', stampId: '2', bookletId: 'second' }]);
  expect(screen.getByText('Zum Heft')).toBeTruthy();
});

test('leaves special stamps to the user, counts them on their page and saves the chosen ones', async () => {
  mockStamps.push(...mockSpecials, { ID: 'old', number: 'S', name: 'Schon da', hasVisited: true });
  mockNumbers = [null];
  await render(<BookletScanner onClose={jest.fn()} />);
  expect(screen.getByText('Sonderstempel trägst du selbst ein')).toBeTruthy();
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Keine Nummern: Seite mit Sonderstempeln'));
  await fireEvent.press(await screen.findByLabelText('Feld 1 ohne Zuordnung'));
  await fireEvent.press(screen.getByLabelText('Feld 5 ohne Zuordnung'));
  expect(screen.getByText('2 Stempel auf dieser Seite')).toBeTruthy();
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  expect(screen.getByText(/^2 weitere Stempel erkannt, aber nicht zugeordnet/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Sonderstempel auswählen'));
  expect(screen.queryByText('Schon da')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Sonderstempel suchen'), 'jung');
  expect(screen.queryByText('Aholzwarte')).toBeNull();
  await fireEvent.press(screen.getByText('Jungborn'));
  await fireEvent.press(screen.getByText('1 Sonderstempel übernehmen'));
  expect(screen.getByText(/^Noch offen: 1 weiterer Stempel erkannt, aber nicht zugeordnet/)).toBeTruthy();
  await fireEvent.press(screen.getByText('1 Stempel speichern'));
  expect(await screen.findByText('1 neuer Stempel wurde gespeichert.')).toBeTruthy();
  expect(mockCreate.mock.calls[0][1]).toEqual([{ id: 'visit-1', stampId: 'Jungborn' }]);
});

test('keeps changed fields when a special page brings the other side of its photo', async () => {
  mockStamps.push(...mockSpecials);
  mockTurns = 1;
  mockNumbers = [217];
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  expect(await screen.findByText('Seite 1 von 1')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Feld 8 ohne Zuordnung'));
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  expect(screen.getByText('Dazu 1 Stempel ohne Nummer')).toBeTruthy();
  await fireEvent.press(screen.getByText('Zurück'));
  await fireEvent.press(screen.getByLabelText('Andere Seite wählen'));
  await fireEvent.press(screen.getByText('Keine Nummern: Seite mit Sonderstempeln'));
  expect(await screen.findByText('Seite 1 von 2')).toBeTruthy();
  expect(screen.getByLabelText('Feld 8 ohne Zuordnung').props.accessibilityState).toEqual({ checked: true });
  expect(screen.getByText('1 Stempel auf dieser Seite')).toBeTruthy();
});

test('names only stamps really found and forgets chosen ones once all photos are gone', async () => {
  for (let n = 3; n <= 12; n++) mockStamps.push({ ID: String(n), number: String(n), name: `Stempel ${n}` });
  mockStamps.push(...mockSpecials);
  await review();
  await fireEvent.press(screen.getByText('Sonderstempel auswählen'));
  await fireEvent.press(screen.getByText('Jungborn'));
  await fireEvent.press(screen.getByText('1 Sonderstempel übernehmen'));
  await fireEvent.press(screen.getByText('Sonderstempel ändern'));
  expect(screen.queryByText(/Auf deinen Fotos haben wir/)).toBeNull();
  await fireEvent.press(screen.getByText('Abbrechen'));
  await fireEvent.press(screen.getByText('Zurück'));
  await fireEvent.press(screen.getByText('Fotos'));
  await fireEvent.press(screen.getByLabelText('Foto 1 entfernen'));
  mockNumbers = [1];
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Alle'));
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  expect(screen.getByText('12 Stempel speichern')).toBeTruthy();
});

test('does not ask again for a special stamp that a partly failed save has stored', async () => {
  mockStamps.push(...mockSpecials);
  mockNumbers = [null];
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await fireEvent.press(await screen.findByText('1 Foto auswerten'));
  await fireEvent.press(await screen.findByText('Keine Nummern: Seite mit Sonderstempeln'));
  await fireEvent.press(await screen.findByLabelText('Feld 1 ohne Zuordnung'));
  await fireEvent.press(screen.getByLabelText('Feld 5 ohne Zuordnung'));
  await fireEvent.press(screen.getByText('Zur Übersicht'));
  await fireEvent.press(screen.getByText('Sonderstempel auswählen'));
  await fireEvent.press(screen.getByText('Jungborn'));
  await fireEvent.press(screen.getByText('Aholzwarte'));
  await fireEvent.press(screen.getByText('2 Sonderstempel übernehmen'));
  mockCreate.mockRejectedValueOnce(new Error());
  mockRefetch.mockResolvedValueOnce({ data: { stamps: mockStamps } })
    .mockResolvedValueOnce({ data: { stamps: mockStamps.map(stamp => ({ ...stamp, hasVisited: stamp.ID === 'Jungborn' })) } });
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  expect(await screen.findByText(/^1 gespeichert, die übrigen nicht/)).toBeTruthy();
  expect(screen.queryByText(/nicht zugeordnet/)).toBeNull();
  expect(screen.getByText('1 Stempel speichern')).toBeTruthy();
});

test('changes the day of some or all new stamps before saving', async () => {
  await review();
  await fireEvent.press(screen.getByText('Datum für einzelne ändern'));
  await fireEvent.press(screen.getByText('2 · Stempel 2'));
  await fireEvent.press(screen.getByText('Datum für 1 Stempel ändern'));
  await fireEvent.press(screen.getByText('29. März wählen'));
  await fireEvent.press(screen.getByText('Übernehmen'));
  expect(screen.getByLabelText('2 · Stempel 2, 29. März 2026')).toBeTruthy();
  expect(screen.getByLabelText('1 · Stempel 1, Heute')).toBeTruthy();
  await fireEvent.press(screen.getAllByText('Fertig').at(-1)!);
  expect(screen.getByText('1 Stempel mit eigenem Datum, 1 mit dem heutigen.')).toBeTruthy();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  await screen.findByText('2 neue Stempel wurden gespeichert.');
  const noon = new Date(2026, 2, 29, 12).toISOString();
  expect(mockCreate.mock.calls[0][1]).toEqual([{ id: 'visit-1', stampId: '1' }, { id: 'visit-2', stampId: '2', visitedAt: noon }]);
});

test('gives all new stamps the same day, special ones included', async () => {
  mockStamps.push(...mockSpecials);
  await review();
  await fireEvent.press(screen.getByText('Sonderstempel auswählen'));
  await fireEvent.press(screen.getByText('Aholzwarte'));
  await fireEvent.press(screen.getByText('1 Sonderstempel übernehmen'));
  await fireEvent.press(screen.getByText('Datum für alle ändern'));
  await fireEvent.press(screen.getByText('29. März wählen'));
  await fireEvent.press(screen.getByText('Übernehmen'));
  await fireEvent.press(screen.getByText('3 Stempel speichern'));
  await screen.findByText('3 neue Stempel wurden gespeichert.');
  const noon = new Date(2026, 2, 29, 12).toISOString();
  expect(mockCreate.mock.calls[0][1].map((visit: { visitedAt?: string }) => visit.visitedAt)).toEqual([noon, noon, noon]);
});

test('suggests a date written below the stamp, which today or another day replaces', async () => {
  mockLines = [
    { text: '13.6.21', x: 0.05, y: 0.25, width: 0.2, height: 0.03 },
    { text: '9.10.21', x: 0.4, y: 0.25, width: 0.2, height: 0.03 },
  ];
  await review();
  expect(screen.getByText(/Bei 2 Stempeln haben wir ein Datum im Foto gelesen/)).toBeTruthy();
  expect(screen.getByText('13. Juni 2021 · erkannt')).toBeTruthy();
  await fireEvent.press(screen.getByText('Datum für einzelne ändern'));
  expect(screen.getByLabelText('1 · Stempel 1, 13. Juni 2021 · erkannt')).toBeTruthy();
  await fireEvent.press(screen.getByText('1 · Stempel 1'));
  await fireEvent.press(screen.getByText('Datum für 1 Stempel ändern'));
  await fireEvent.press(screen.getByText('Heute wählen'));
  await fireEvent.press(screen.getByText('Übernehmen'));
  await fireEvent.press(screen.getAllByText('Fertig').at(-1)!);
  expect(screen.getByText(/Bei 1 Stempel haben wir ein Datum im Foto gelesen/)).toBeTruthy();
  await fireEvent.press(screen.getByText('2 Stempel speichern'));
  await screen.findByText('2 neue Stempel wurden gespeichert.');
  expect(mockCreate.mock.calls[0][1]).toEqual([{ id: 'visit-1', stampId: '1' },
    { id: 'visit-2', stampId: '2', visitedAt: new Date(2021, 9, 9, 12).toISOString() }]);
});

function gate() {
  let open!: () => void;
  mockNumberGates.push(new Promise(resolve => { open = resolve; }));
  return () => act(async () => { open(); });
}

async function addPhotos(count: number) {
  await render(<BookletScanner onClose={jest.fn()} />);
  for (let i = 1; i <= count; i++) {
    await fireEvent.press(screen.getByText('Fotos auswählen'));
    await screen.findByText(i === 1 ? '1 Foto auswerten' : `${i} Fotos auswerten`);
  }
  await fireEvent.press(screen.getByText(count === 1 ? '1 Foto auswerten' : `${count} Fotos auswerten`));
}

test('shows the steps of a single photo without a photo count', async () => {
  const finish = gate();
  await addPhotos(1);
  expect(await screen.findByText('Nummern werden gelesen …')).toBeTruthy();
  expect(screen.getByText('Foto wird ausgewertet')).toBeTruthy();
  expect(screen.getByText('Foto vorbereitet')).toBeTruthy();
  expect(screen.getByText('0 Stempel erkannt')).toBeTruthy();
  expect(screen.getByText('Feld 1')).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
  await finish();
  expect(await screen.findByText('Seite 1 von 1')).toBeTruthy();
});

test('counts the photos and lists the results of finished ones', async () => {
  mockNumbers = [25, null];
  const finish = [gate(), gate()];
  await addPhotos(2);
  expect(await screen.findByText('Foto 1 von 2')).toBeTruthy();
  expect(screen.getByRole('progressbar').props['aria-valuenow'] ?? screen.getByRole('progressbar').props.accessibilityValue.now).toBe(0);
  await finish[0]();
  expect(await screen.findByText('Foto 2 von 2')).toBeTruthy();
  expect(screen.getByText(/Foto 1 · Nr. 25–36 · 0 Stempel erkannt/)).toBeTruthy();
  await finish[1]();
  expect(await screen.findByText('Seite 1 von 2')).toBeTruthy();
});

test('reads the other photos when one fails and keeps their pages', async () => {
  mockUnreadable = [2];
  mockNumbers = [25, 49];
  await addPhotos(3);
  expect(await screen.findByText('Foto 2 konnte nicht gelesen werden. Entferne es oder nimm es erneut auf.')).toBeTruthy();
  expect(screen.getAllByText('Nicht lesbar')).toHaveLength(1);
  expect(jest.mocked(triggerHaptic).mock.calls).toEqual([['error']]);
  await fireEvent.press(screen.getByLabelText('Foto 2 entfernen'));
  await fireEvent.press(screen.getByText('2 Fotos auswerten'));
  expect(await screen.findByText('Nr. 25–36')).toBeTruthy();
  await fireEvent.press(screen.getByText('Nächste Seite'));
  expect(screen.getByText('Nr. 49–60')).toBeTruthy();
  expect(mockPhotoCount).toBe(3);
});

test('cancels at once, ignores the rest and keeps finished photos', async () => {
  mockNumbers = [25, 49, 73];
  const finish = [gate(), gate()];
  await addPhotos(2);
  await finish[0]();
  await screen.findByText('Foto 2 von 2');
  await fireEvent.press(screen.getByText('Abbrechen'));
  expect(screen.getByText('2 Fotos auswerten')).toBeTruthy();
  await finish[1]();
  expect(screen.getByText('2 Fotos auswerten')).toBeTruthy();
  await fireEvent.press(screen.getByText('2 Fotos auswerten'));
  expect(await screen.findByText('Seite 1 von 2')).toBeTruthy();
  // The first photo was not read again.
  expect(mockPhotoCount).toBe(3);
});

describe('new badges', () => {
  const published = jest.fn();
  let unsubscribe: () => void;
  beforeEach(() => {
    // React Native's StatusBar clears its immediate on unmount, after the real timers are back.
    // Given a fake one, the clearImmediate of Node 22 corrupts its queue and the run never ends.
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
    published.mockReset();
    unsubscribe = subscribeStampingSuccess(published);
  });
  afterEach(() => {
    unsubscribe();
    jest.useRealTimers();
  });

  async function saveStamps() {
    const close = jest.fn();
    const view = await render(<BookletScanner onClose={close} />);
    await fireEvent.press(screen.getByText('Fotos auswählen'));
    await fireEvent.press(await screen.findByText('1 Foto auswerten'));
    await fireEvent.press(await screen.findByText('Alle'));
    await fireEvent.press(screen.getByText('Zur Übersicht'));
    await fireEvent.press(screen.getByText('2 Stempel speichern'));
    await screen.findByText('2 neue Stempel wurden gespeichert.');
    return { close, view };
  }
  const haptics = () => jest.mocked(triggerHaptic).mock.calls.map(([event]) => event);
  const celebrate = () => act(async () => { await jest.advanceTimersByTimeAsync(5000); });

  test('one badge follows the celebration and leads to its page', async () => {
    mockFeedback.mockResolvedValue(feedback(badge('bronze', 'Bronze')));
    const { close, view } = await saveStamps();
    expect(mockFeedback).toHaveBeenCalledWith('test', ['visit-1', 'visit-2']);
    await act(async () => { await jest.advanceTimersByTimeAsync(2000); });
    expect(screen.queryByText('Bronze freigeschaltet!')).toBeNull();
    // The finished scan and the saved stamps; the badge is felt with its card and only once.
    expect(haptics()).toEqual(['success', 'success']);
    await celebrate();
    expect(screen.getByText('Bronze freigeschaltet!')).toBeTruthy();
    expect(haptics()).toEqual(['success', 'success', 'badgeEarned']);
    await fireEvent.press(screen.getByText('Abzeichen ansehen'));
    expect(close).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/profile/badges/bronze');
    await view.unmount();
    expect(published).not.toHaveBeenCalled();
  });

  test('several badges share one message that leads to the album', async () => {
    mockFeedback.mockResolvedValue(feedback(badge('bronze', 'Bronze'), badge('silver', 'Silber'), badge('gold', 'Gold')));
    await saveStamps();
    await celebrate();
    expect(screen.getAllByTestId('stamping-success-card')).toHaveLength(1);
    expect(screen.getByText('3 neue Abzeichen freigeschaltet!')).toBeTruthy();
    expect(screen.getByText('Neu im digitalen Album: Bronze, Silber, Gold.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Abzeichen ansehen'));
    expect(mockPush).toHaveBeenCalledWith('/profile/badges');
  });

  test('nothing is reported when all badges were there before', async () => {
    const { view } = await saveStamps();
    await celebrate();
    expect(screen.queryByTestId('stamping-success-card')).toBeNull();
    await view.unmount();
    expect(published).not.toHaveBeenCalled();
  });

  test('leaving the celebration early hands the badges to the global message', async () => {
    mockFeedback.mockResolvedValue(feedback(badge('bronze', 'Bronze')));
    const { view } = await saveStamps();
    await view.unmount();
    expect(published).toHaveBeenCalledWith({ owner: 'alice', visitIds: ['visit-1', 'visit-2'], badgesOnly: true });
    // The global card brings its own haptic.
    expect(haptics()).toEqual(['success', 'success']);
  });

  test('a failed check leaves the scan successful and is repeated after closing', async () => {
    mockFeedback.mockRejectedValue(new Error('offline'));
    const { view } = await saveStamps();
    await celebrate();
    expect(screen.getByText('Stempel gespeichert')).toBeTruthy();
    expect(screen.queryByTestId('stamping-success-card')).toBeNull();
    await view.unmount();
    expect(published).toHaveBeenCalledTimes(1);
  });

  test('the onboarding reports badges without a way out of it', async () => {
    mockOnboarded = false;
    mockFeedback.mockResolvedValue(feedback(badge('bronze', 'Bronze')));
    await saveStamps();
    await celebrate();
    expect(screen.getByText('Bronze freigeschaltet!')).toBeTruthy();
    expect(screen.queryByText('Abzeichen ansehen')).toBeNull();
  });
});

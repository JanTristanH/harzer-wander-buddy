import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BookletScanner } from '@/components/booklet-scanner';

let mockGranted = true;
let mockCamera: { onCameraReady: () => void; onMountError: () => void };
let mockGallery = 0;
const mockTake = jest.fn();
const mockSystemCamera = jest.fn();
const mockDeleted: string[] = [];

jest.mock('expo-camera', () => {
  const { Component } = jest.requireActual<typeof import('react')>('react');
  return {
    CameraView: class CameraView extends Component<typeof mockCamera> {
      takePictureAsync = () => mockTake();
      render() { mockCamera = this.props; return null; }
    },
  };
});
jest.mock('expo-file-system', () => {
  const uri = (parts: (string | { uri: string })[]) => parts.map(part => typeof part === 'string' ? part : part.uri).join('/');
  class Entry {
    uri: string;
    exists = true;
    constructor(...parts: (string | { uri: string })[]) { this.uri = uri(parts); }
    delete() { mockDeleted.push(this.uri); }
  }
  return { Paths: { cache: 'cache' }, File: Entry, Directory: Entry };
});
jest.mock('@/lib/booklet-photo', () => ({
  loadImagePicker: async () => ({
    CameraType: { back: 'back' },
    requestCameraPermissionsAsync: async () => ({ granted: mockGranted }),
    launchImageLibraryAsync: async () => ({ assets: [{ uri: `gallery-${++mockGallery}`, width: 3, height: 4 }] }),
    launchCameraAsync: () => mockSystemCamera(),
  }),
}));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ canPerformWrites: true }), useIdTokenClaims: () => ({ sub: 'alice' }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/queries', () => ({
  useStampsOverviewQuery: () => ({ data: { stamps: [] } }),
  useBookletVisitsQuery: () => ({}),
  useAuthorizedRequest: () => jest.fn(),
}));
jest.mock('@/lib/api', () => ({}));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
jest.mock('expo-crypto', () => ({}));
jest.mock('@/components/zoomable-photo', () => ({ ZoomablePhoto: () => null }));

const photo = (name: string, width = 3, height = 4) => ({ uri: `cache/Camera/${name}.jpg`, width, height });
const thumbnails = () => screen.getAllByRole('image').map(image => image.props.source.uri);
const shutter = () => screen.getByLabelText('Foto aufnehmen');

let now = 0;
beforeEach(() => {
  mockGranted = true;
  mockGallery = 0;
  mockTake.mockReset();
  mockSystemCamera.mockReset();
  mockDeleted.length = 0;
  // Every look at the clock is a second later, so only the double tap test has quick taps.
  jest.spyOn(performance, 'now').mockImplementation(() => now += 1000);
});
afterEach(() => { jest.restoreAllMocks(); });

async function openCamera() {
  await fireEvent.press(await screen.findByText(/^(F|Weitere F)otos aufnehmen$/));
  await screen.findByText('Fertig');
  // The preview gets its size from the layout.
  await fireEvent(screen.getByTestId('camera-space'), 'layout', { nativeEvent: { layout: { width: 300, height: 500 } } });
  await act(() => mockCamera.onCameraReady());
}

async function shoot(result: ReturnType<typeof photo>) {
  mockTake.mockResolvedValueOnce(result);
  await fireEvent.press(shutter());
  await waitFor(() => expect(thumbnails()).toContain(result.uri));
}

test('takes several photos in a row and keeps those from before in front', async () => {
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await screen.findByText('1 Foto auswerten');
  await openCamera();
  await shoot(photo('a'));
  await shoot(photo('b', 4, 3));
  await shoot(photo('c'));
  expect(thumbnails()).toEqual(['gallery-1', 'cache/Camera/a.jpg', 'cache/Camera/b.jpg', 'cache/Camera/c.jpg']);
  expect(screen.getByText('4 Fotos')).toBeTruthy();
  await fireEvent.press(screen.getByText('Fertig'));
  expect(await screen.findByText('4 Fotos auswerten')).toBeTruthy();
  expect(screen.getAllByText(/^(Einzel|Doppel)seite$/).map(node => node.props.children))
    .toEqual(['Einzelseite', 'Einzelseite', 'Doppelseite', 'Einzelseite']);
});

test('a double tap takes one photo', async () => {
  await render(<BookletScanner onClose={jest.fn()} />);
  await openCamera();
  jest.mocked(performance.now).mockImplementation(() => now);
  now += 1000;
  mockTake.mockResolvedValue(photo('a'));
  await fireEvent.press(shutter());
  await screen.findByText('1 Foto');
  now += 300;
  await fireEvent.press(shutter());
  expect(mockTake).toHaveBeenCalledTimes(1);
  now += 300;
  mockTake.mockResolvedValue(photo('b'));
  await fireEvent.press(shutter());
  expect(await screen.findByText('2 Fotos')).toBeTruthy();
});

test('closing waits for the photo that is still being saved', async () => {
  let finish = (_: ReturnType<typeof photo>) => {};
  mockTake.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await render(<BookletScanner onClose={jest.fn()} />);
  await openCamera();
  await fireEvent.press(shutter());
  await fireEvent.press(screen.getByText('Fertig'));
  expect(shutter()).toBeTruthy();
  await act(async () => finish(photo('a')));
  expect(await screen.findByText('1 Foto auswerten')).toBeTruthy();
  expect(screen.queryByLabelText('Foto aufnehmen')).toBeNull();
});

test('reports a failed photo and takes the next one', async () => {
  await render(<BookletScanner onClose={jest.fn()} />);
  await openCamera();
  mockTake.mockRejectedValueOnce(new Error('Camera is closed'));
  await fireEvent.press(shutter());
  expect(await screen.findByText(/nicht aufgenommen/)).toBeTruthy();
  await shoot(photo('a'));
  expect(screen.queryByText(/nicht aufgenommen/)).toBeNull();
});

test('stays open if the last photo fails while closing', async () => {
  let fail = () => {};
  mockTake.mockReturnValue(new Promise((_, reject) => { fail = () => reject(new Error('Camera is closed')); }));
  await render(<BookletScanner onClose={jest.fn()} />);
  await openCamera();
  await fireEvent.press(shutter());
  await fireEvent.press(screen.getByText('Fertig'));
  await act(async () => fail());
  expect(await screen.findByText(/nicht aufgenommen/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Fertig'));
  await waitFor(() => expect(screen.queryByLabelText('Foto aufnehmen')).toBeNull());
});

test('removes only the last photos taken now, with their files', async () => {
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  await screen.findByText('1 Foto auswerten');
  await openCamera();
  await shoot(photo('a'));
  mockDeleted.length = 0;
  await fireEvent.press(screen.getByLabelText('Letztes Foto löschen'));
  await fireEvent.press(screen.getByLabelText('Letztes Foto löschen'));
  expect(thumbnails()).toEqual(['gallery-1']);
  expect(mockDeleted).toEqual(['cache/Camera/a.jpg']);
});

test('clears photos left behind on start and its own on the way out', async () => {
  const { unmount } = await render(<BookletScanner onClose={jest.fn()} />);
  expect(mockDeleted).toEqual(['cache/Camera']);
  await unmount();
  expect(mockDeleted).toEqual(['cache/Camera', 'cache/Camera']);
});

test('without permission the gallery stays usable', async () => {
  mockGranted = false;
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText('Fotos aufnehmen'));
  expect(await screen.findByText(/Erlaube den Kamerazugriff/)).toBeTruthy();
  expect(screen.queryByLabelText('Foto aufnehmen')).toBeNull();
  await fireEvent.press(screen.getByText('Fotos auswählen'));
  expect(await screen.findByText('1 Foto auswerten')).toBeTruthy();
});

test('a camera that starts late still takes photos', async () => {
  const timers = jest.spyOn(global, 'setTimeout');
  await render(<BookletScanner onClose={jest.fn()} />);
  await fireEvent.press(await screen.findByText('Fotos aufnehmen'));
  await screen.findByText('Fertig');
  await fireEvent(screen.getByTestId('camera-space'), 'layout', { nativeEvent: { layout: { width: 300, height: 500 } } });
  const wait = timers.mock.calls.filter(([, delay]) => delay === 8000).at(-1)!;
  await act(() => { (wait[0] as () => void)(); });
  expect(screen.getByText('Kamera-App öffnen')).toBeTruthy();
  await act(() => mockCamera.onCameraReady());
  expect(screen.queryByText('Kamera-App öffnen')).toBeNull();
  await shoot(photo('late'));
});

test('offers the camera app when the camera does not start', async () => {
  await render(<BookletScanner onClose={jest.fn()} />);
  await openCamera();
  await act(() => mockCamera.onMountError());
  mockSystemCamera.mockResolvedValue({ assets: [photo('system')] });
  await fireEvent.press(screen.getByText('Kamera-App öffnen'));
  expect(await screen.findByText('1 Foto auswerten')).toBeTruthy();
});

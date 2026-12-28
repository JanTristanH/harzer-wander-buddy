import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';
import { OfflineVisitStatus, OfflineVisitStatusContent } from '@/components/offline-visit-status';
import type { OfflineVisit } from '@/lib/offline-visit-queue';
import type { OfflineNote } from '@/lib/offline-note-queue';

let mockOffline = true;
let mockEntries: OfflineVisit[] = [];
jest.mock('@/lib/connectivity', () => ({ useConnectivity: () => ({ isOffline: mockOffline, isReady: true }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
jest.mock('@/lib/offline-visits', () => ({ useOfflineVisits: () => ({ entries: mockEntries, userId: 'alice', syncing: false, storageError: null }) }));
jest.mock('@/lib/offline-notes', () => ({ useOfflineNotes: () => ({ entries: [], syncing: false, storageError: null }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
const entry = { id: 'visit', stamp: { ID: 'stamp', number: '1', name: 'Brocken' }, visitedAt: '2026-10-20T08:00:00Z', status: 'pending' } as OfflineVisit;
const note: OfflineNote = { stampId: 'stamp', revision: 1, note: 'Wunderschöner Ausblick', base: null, status: 'pending' };
const defaults = { entries: [entry], syncing: false, isOffline: true, storageError: null, onRetry: jest.fn(), onDiscard: jest.fn() };
const open = () => fireEvent.press(screen.getByRole('button', { name: /Synchronisierungsstatus anzeigen/ }));

it('shows only a compact combined badge until tapped, while keeping page content', async () => {
  await render(<OfflineVisitStatusContent {...defaults} noteEntries={[note]}><Text>Stempelstellen</Text></OfflineVisitStatusContent>);
  expect(screen.getByText('Stempelstellen')).toBeTruthy();
  expect(screen.getByText('2')).toBeTruthy();
  expect(screen.queryByText('Synchronisierungsstatus')).toBeNull();
  expect(screen.queryByText('1 Besuch auf diesem Gerät')).toBeNull();
  await open();
  expect(screen.getByText('Besuch · 1 · Brocken')).toBeTruthy();
  expect(screen.getByText('Notiz · Brocken')).toBeTruthy();
  expect(screen.getByText('2 Änderungen auf diesem Gerät gespeichert')).toBeTruthy();
  await fireEvent.press(screen.getByText('Schließen'));
  expect(screen.queryByText('Synchronisierungsstatus')).toBeNull();
});

it('explains an offline sync attempt without claiming server success', async () => {
  const retry = jest.fn(async () => {});
  await render(<OfflineVisitStatusContent {...defaults} onRetry={retry} />);
  await open();
  await fireEvent.press(screen.getByText('Jetzt synchronisieren'));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Noch keine Internetverbindung/)).toBeTruthy();
});

it('keeps failures visible with retry and explicit discard', async () => {
  const retry = jest.fn(); const discard = jest.fn();
  await render(<OfflineVisitStatusContent {...defaults} entries={[{ ...entry, status: 'failed' }]} isOffline={false} onRetry={retry} onDiscard={discard} />);
  await open();
  expect(screen.getByText(/vom Server nicht angenommen/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Jetzt synchronisieren'));
  expect(retry).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByText('Lokalen Eintrag verwerfen'));
  expect(discard).toHaveBeenCalledWith('visit');
});

it('does not claim persistence when device storage fails', async () => {
  await render(<OfflineVisitStatusContent {...defaults} entries={[]} storageError="Speicher voll" />);
  await open();
  expect(screen.getByText(/Ein Speichervorgang ist fehlgeschlagen/)).toBeTruthy();
  expect(screen.getByText('Speicher voll')).toBeTruthy();
  expect(screen.queryByText(/Änderung auf diesem Gerät gespeichert/)).toBeNull();
});

it('opens note conflicts without discarding either version', async () => {
  const openNote = jest.fn();
  await render(<OfflineVisitStatusContent {...defaults} noteEntries={[{ ...note, status: 'conflict', remote: null }]} onOpenNote={openNote} />);
  await open();
  await fireEvent.press(screen.getByText('Konflikt öffnen'));
  expect(openNote).toHaveBeenCalledWith('stamp');
  expect(screen.queryByText('Synchronisierungsstatus')).toBeNull();
});

it('shows prolonged online pending work and immediately shows offline work', async () => {
  jest.useFakeTimers();
  mockOffline = false; mockEntries = [entry];
  const view = await render(<OfflineVisitStatus />);
  await act(() => { jest.advanceTimersByTime(2500); });
  expect(screen.getByText('Synchronisierung')).toBeTruthy();
  mockOffline = true; await view.rerender(<OfflineVisitStatus />);
  expect(screen.getByText('Offline')).toBeTruthy();
  await view.unmount(); jest.useRealTimers();
});

it('does not move the number overview for stamps that are sent within seconds', async () => {
  jest.useFakeTimers();
  mockOffline = false;
  mockEntries = [{ ...entry, quick: true }];
  await render(<OfflineVisitStatus><Text>Nummern</Text></OfflineVisitStatus>);
  await act(() => { jest.advanceTimersByTime(9000); });
  expect(screen.queryByRole('button', { name: /Synchronisierungsstatus anzeigen/ })).toBeNull();
  await act(() => { jest.advanceTimersByTime(1500); });
  expect(screen.getByRole('button', { name: /Synchronisierungsstatus anzeigen/ })).toBeTruthy();
  jest.useRealTimers();
});

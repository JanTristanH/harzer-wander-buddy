import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { StampNoteSection } from '@/components/stamp-note-section';

async function setup(overrides: Partial<React.ComponentProps<typeof StampNoteSection>> = {}) {
  const onChangeNote = jest.fn();
  const onSave = jest.fn();
  const props: React.ComponentProps<typeof StampNoteSection> = {
    noteDraft: '',
    noteLength: 0,
    maxLength: 200,
    isSaving: false,
    isDirty: false,
    isTooLong: false,
    onChangeNote,
    onSave,
    ...overrides,
  };
  await render(<StampNoteSection {...props} />);
  return { onChangeNote, onSave, props };
}

it('explains pending sync and offers a retry after an upload error', async () => {
  const onRetry = jest.fn();
  await setup({ syncStatus: 'Auf Gerät gespeichert · Synchronisierung ausstehend', onRetry });
  expect(screen.getByText(/Auf Gerät gespeichert/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Synchronisierung erneut versuchen'));
  expect(onRetry).toHaveBeenCalledTimes(1);
});
it('shows the remote version and explicit conflict choices', async () => {
  const onResolve = jest.fn();
  await setup({ syncStatus: 'Konflikt', remoteNote: 'Zweites Gerät', onResolve });
  expect(screen.getByText('Andere Fassung: Zweites Gerät')).toBeTruthy();
  await fireEvent.press(screen.getByText('Meine gespeicherte Fassung übernehmen'));
  await fireEvent.press(screen.getByText('Andere Fassung übernehmen'));
  expect(onResolve.mock.calls).toEqual([['local'], ['remote']]);
});
it('protects unsaved edits from conflict resolution until saved', async () => {
  const onResolve = jest.fn(); await setup({ remoteNote: '', isDirty: true, onResolve });
  await fireEvent.press(screen.getByText('Andere Fassung übernehmen'));
  expect(onResolve).not.toHaveBeenCalled();
  expect(screen.getByText('Änderungen vor der Auswahl speichern.')).toBeTruthy();
});

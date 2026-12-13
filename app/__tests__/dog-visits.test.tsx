import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import type { Stampbox } from '@/lib/api';
import { DOG_ID, dogPassEntries, earnedDogBadges, useDogProfile, withDogStatus } from '@/lib/dog-profile';
import { DogVisitCard, parseDogDate } from '@/components/dog-visit-card';
import { addDogVisit, editDogVisit, readDogVisits } from '@/lib/dog-visits';

const stamp = () => screen.getByText('Für meinen Hund stempeln');

beforeEach(async () => { await AsyncStorage.clear(); });

it('restores dog visits per account and allows removal', async () => {
  const card = (userId: string) => <DogVisitCard userId={userId} stampId="a" />;
  const view = render(card('one'));
  await screen.findByText('Noch keine Besuche.');
  fireEvent.press(stamp());
  await screen.findByText('1 Besuch auf diesem Gerät');
  view.rerender(card('two'));
  await screen.findByText('Noch keine Besuche.');
  view.unmount();
  render(card('one'));
  await screen.findByText('1 Besuch auf diesem Gerät');
  const [visit] = await readDogVisits('one');
  await act(async () => editDogVisit('one', visit.id, null));
  await screen.findByText('Noch keine Besuche.');
});

it('retains both visits when updates overlap', async () => {
  render(<DogVisitCard userId="one" stampId="a" />);
  await act(async () => {
    await Promise.all([addDogVisit('one', 'a'), addDogVisit('one', 'b')]);
  });
  expect(screen.getByText('1 Besuch auf diesem Gerät')).toBeOnTheScreen();
  expect((await readDogVisits('one')).map(entry => entry.stampId)).toEqual(['a', 'b']);
});

it('keeps the previous state when saving fails', async () => {
  render(<DogVisitCard userId="one" stampId="a" />);
  await screen.findByText('Noch keine Besuche.');
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
  fireEvent.press(stamp());
  await waitFor(() => expect(screen.getByText(/Speichern fehlgeschlagen/)).toBeOnTheScreen());
  expect(screen.getByText('Noch keine Besuche.')).toBeOnTheScreen();
});

it('counts regular stamp numbers once and excludes special stamps', () => {
  const stamps = [
    { ID: 'a', number: '1' }, { ID: 'b', number: '001' },
    { ID: 'c', number: '2', stampType: 'special' }, { ID: 'd', number: '223' },
  ] as Stampbox[];
  expect(dogPassEntries(stamps, new Set(['b', 'c', 'd']))).toEqual([stamps[1]]);
});

it('keeps the original human status intact when adding the dog to the display', () => {
  const stamp = { ID: 'a', stampedUserIds: '["friend"]', totalGroupStampings: 1 } as Stampbox;
  const dog = { selected: true, visits: new Set(['a']) };
  expect(withDogStatus(stamp, dog, 2)).toMatchObject({
    stampedUserIds: ['friend', DOG_ID], totalGroupStampings: 2, groupSize: 3,
  });
  expect(stamp.stampedUserIds).toBe('["friend"]');
  expect(withDogStatus(stamp, undefined, 2)).toBe(stamp);
});

it('keeps undated legacy stamps and edits repeated visits independently', async () => {
  await AsyncStorage.setItem('@hwb:dog-visits:one', '["a"]');
  await addDogVisit('one', 'a');
  const [old, recent] = await readDogVisits('one');
  expect(old.visitedAt).toBeUndefined();
  expect(recent.visitedAt).toBeDefined();
  const date = parseDogDate('29.02.2024 12:15')!;
  expect(new Date(date).getHours()).toBe(12);
  await editDogVisit('one', old.id, date);
  await editDogVisit('one', recent.id, null);
  expect(await readDogVisits('one')).toEqual([{ ...old, visitedAt: date }]);
  expect(parseDogDate('29.02.2023 12:15')).toBeUndefined();
  expect(parseDogDate('01.01.2999 12:15')).toBeUndefined();
});

it('restores a photo and selected frame only for the owning profile', async () => {
  const avatar = 'data:image/jpeg;base64,abc';
  await AsyncStorage.setItem('@hwb:dog-name:owner', 'Lotte');
  const view = renderHook((id: string) => useDogProfile(id), { initialProps: 'owner' });
  await waitFor(() => expect(view.result.current?.name).toBe('Lotte'));
  await act(async () => { await view.result.current!.save('Lotte', avatar, 'bronze'); });
  view.rerender('other');
  await waitFor(() => expect(view.result.current?.name).toBe(''));
  expect(view.result.current?.picture).toBeUndefined();
  view.rerender('owner');
  await waitFor(() => expect(view.result.current?.picture).toBe(avatar));
  expect(view.result.current?.frame).toBe('bronze');
  await act(async () => { await view.result.current!.save('Lotte'); });
  expect(view.result.current?.picture).toBeUndefined();
});

it('unlocks only the earned Vier-Pfoten badges', () => {
  for (const [index, threshold] of [15, 50, 100, 150, 222].entries()) {
    expect(earnedDogBadges(threshold - 1)).toHaveLength(index);
    expect(earnedDogBadges(threshold)).toHaveLength(index + 1);
  }
});

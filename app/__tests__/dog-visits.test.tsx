import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import type { Stampbox } from '@/lib/api';
import { DOG_ID, dogPassEntries, withDogStatus } from '@/lib/dog-profile';
import { DogVisitCard } from '@/components/dog-visit-card';
import { setDogVisit } from '@/lib/dog-visits';

const toggle = () => screen.getByLabelText('Mein Hund war hier');

beforeEach(async () => { await AsyncStorage.clear(); });

it('restores dog visits per account and allows removal', async () => {
  const card = (userId: string) => <DogVisitCard userId={userId} stampId="a" />;
  const view = render(card('one'));
  await screen.findByText('War dein Hund hier?');
  fireEvent(toggle(), 'valueChange', true);
  await screen.findByText('Dein Hund war hier.');
  view.rerender(card('two'));
  await screen.findByText('War dein Hund hier?');
  view.unmount();
  render(card('one'));
  await screen.findByText('Dein Hund war hier.');
  fireEvent(toggle(), 'valueChange', false);
  await screen.findByText('War dein Hund hier?');
});

it('retains both visits when updates overlap', async () => {
  render(<DogVisitCard userId="one" stampId="a" />);
  await act(async () => {
    await Promise.all([setDogVisit('one', 'a', true), setDogVisit('one', 'b', true)]);
  });
  expect(screen.getByText('Dein Hund war hier.')).toBeOnTheScreen();
  expect(JSON.parse((await AsyncStorage.getItem('@hwb:dog-visits:one'))!)).toEqual(['a', 'b']);
});

it('keeps the previous state when saving fails', async () => {
  render(<DogVisitCard userId="one" stampId="a" />);
  await screen.findByText('War dein Hund hier?');
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
  fireEvent(toggle(), 'valueChange', true);
  await waitFor(() => expect(screen.getByText(/Speichern fehlgeschlagen/)).toBeOnTheScreen());
  expect(toggle().props.value).toBe(false);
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

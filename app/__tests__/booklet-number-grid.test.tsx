import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { BookletNumberGrid, columnCount, numberFields } from '@/components/booklet-number-grid';
import type { Stampbox } from '@/lib/api';

jest.mock('@/components/visit-day-field', () => ({ VisitDayField: () => null }));

const stamp = (ID: string, number: string, name: string, stampType = 'regular') => ({ ID, number, name, stampType }) as Stampbox;
const stamps = [stamp('b', '2', 'Rangerstation'), stamp('a', '1', 'Staumauer'), stamp('a2', '1', 'Staumauer neu'), stamp('s', '9900', 'Grenzturm', 'special')];
const visits = [{ ID: 'v1', stamp_ID: 'a2' }, { ID: 'v2', stamp_ID: 'b' }, { ID: 'v3', stamp_ID: 'b' }];

test('one field per number, also when a place moved, and special stamps apart', () => {
  const { regular, special } = numberFields(stamps, visits);
  expect(regular.map(({ label, places, visitCount }) => [label, places.map((place) => place.ID), visitCount])).toEqual([['1', ['a', 'a2'], 1], ['2', ['b'], 2]]);
  expect(special.map((field) => field.label)).toEqual(['Grenzturm']);
});

test('shows five columns on phones, ten on tablets and fewer with large type', () => {
  expect(columnCount(320 - 56, 1)).toBe(4);
  expect(columnCount(360 - 56, 1)).toBe(5);
  expect(columnCount(640 - 56, 1)).toBe(10);
  expect(columnCount(390 - 56, 2)).toBe(3);
});

test('tells state, name and repeated visits without color and reports the tapped field', async () => {
  const onToggle = jest.fn();
  await render(<BookletNumberGrid day={null} disabled={false} header={<Text>Kopf</Text>} onDayChange={jest.fn()} onToggle={onToggle} stamps={stamps} visits={visits} />);
  expect(screen.getByRole('checkbox', { name: 'Nummer 1, Staumauer', checked: true })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Nummer 2, Rangerstation, 2 Besuche', checked: true })).toBeTruthy();
  expect(screen.queryByRole('checkbox', { name: 'Sonderstempel Grenzturm' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Sonderstempel, 0 von 1 gestempelt' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Sonderstempel Grenzturm', checked: false }));
  expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ places: [stamps[3]], visitCount: 0 }));
});

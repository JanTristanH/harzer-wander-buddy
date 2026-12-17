import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { ScrollView, Text, View } from 'react-native';

import { StampFilterScroll } from '@/components/stamp-catalog-filters';

const leftLabel = 'Filter nach links scrollen';
const rightLabel = 'Filter nach rechts scrollen';

function renderFilters() {
  render(<StampFilterScroll><Text>Alle</Text><Text>Regulär</Text></StampFilterScroll>);
  const row = screen.UNSAFE_getAllByType(View)[0];
  const viewport = screen.UNSAFE_getByType(ScrollView);
  return {
    layout: (available: number, visible = available) => {
      fireEvent(row, 'layout', { nativeEvent: { layout: { width: available } } });
      fireEvent(viewport, 'layout', { nativeEvent: { layout: { width: visible } } });
    },
    content: (width: number) => fireEvent(viewport, 'contentSizeChange', width, 56),
    scroll: (x: number) => fireEvent.scroll(viewport, { nativeEvent: { contentOffset: { x } } }),
  };
}

it('offers only the available directions as the filter row scrolls', () => {
  const filters = renderFilters();
  filters.layout(320, 232);
  filters.content(510);

  expect(screen.getByRole('button', { name: leftLabel })).toBeDisabled();
  expect(screen.getByRole('button', { name: rightLabel })).toBeEnabled();

  filters.scroll(120);
  expect(screen.getByRole('button', { name: leftLabel })).toBeEnabled();
  expect(screen.getByRole('button', { name: rightLabel })).toBeEnabled();

  filters.scroll(277.5);
  expect(screen.getByRole('button', { name: leftLabel })).toBeEnabled();
  expect(screen.getByRole('button', { name: rightLabel })).toBeDisabled();

  filters.scroll(-6);
  expect(screen.getByRole('button', { name: leftLabel })).toBeDisabled();
  expect(screen.getByRole('button', { name: rightLabel })).toBeEnabled();
});

it('hides the controls as soon as the content fits the full row', () => {
  const filters = renderFilters();
  filters.layout(320);
  filters.content(320.5);

  expect(screen.queryAllByRole('button')).toHaveLength(0);

  filters.content(420);
  expect(screen.getByRole('button', { name: rightLabel })).toBeEnabled();

  filters.scroll(100);
  filters.layout(420);
  expect(screen.queryAllByRole('button')).toHaveLength(0);

  filters.layout(320, 232);
  expect(screen.getByRole('button', { name: leftLabel })).toBeDisabled();
  expect(screen.getByRole('button', { name: rightLabel })).toBeEnabled();

  filters.content(310);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});

it('scrolls by part of the viewport and takes the last step all the way to the edge', () => {
  const filters = renderFilters();
  filters.layout(320, 232);
  filters.content(600);
  const scrollTo = jest.mocked(ScrollView.prototype.scrollTo);
  scrollTo.mockClear();

  fireEvent.press(screen.getByRole('button', { name: rightLabel }));
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 174, animated: false });
  expect(screen.getByRole('button', { name: leftLabel })).toBeEnabled();
  expect(screen.getByRole('button', { name: rightLabel })).toBeEnabled();

  fireEvent.press(screen.getByRole('button', { name: rightLabel }));
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 368, animated: false });
  expect(screen.getByRole('button', { name: rightLabel })).toBeDisabled();

  filters.scroll(174);
  fireEvent.press(screen.getByRole('button', { name: leftLabel }));
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 0, animated: false });
  expect(screen.getByRole('button', { name: leftLabel })).toBeDisabled();
});

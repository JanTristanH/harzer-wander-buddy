import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { FILTER_EDGE_FADE, filterEdgeStrength, StampFilterScroll } from '@/components/stamp-catalog-filters';

function renderRow(props: { bleed?: number; surface?: string } = {}) {
  render(<StampFilterScroll {...props}><Text>Alle</Text><Text>Unbesucht</Text><Text>Sonderstempel</Text></StampFilterScroll>);
  const row = screen.UNSAFE_getByType(ScrollView);
  return {
    row,
    size: (viewport: number, content: number) => {
      fireEvent(row, 'layout', { nativeEvent: { layout: { width: viewport } } });
      fireEvent(row, 'contentSizeChange', content, 56);
    },
    scroll: (x: number) => fireEvent.scroll(row, { nativeEvent: { contentOffset: { x } } }),
  };
}

const edge = (side: 'left' | 'right') => screen.queryByTestId(`filter-edge-${side}`);
const opacity = (side: 'left' | 'right') => StyleSheet.flatten(edge(side)?.props.style).opacity;

it('shows no hint while every filter fits', () => {
  const filters = renderRow();
  filters.size(360, 360.5);
  expect(edge('left')).toBeNull();
  expect(edge('right')).toBeNull();
});

it('fades only the side that can still scroll and drops the hint at each end', () => {
  const filters = renderRow();
  filters.size(360, 600);
  expect(edge('left')).toBeNull();
  expect(opacity('right')).toBe(1);

  filters.scroll(120);
  expect(opacity('left')).toBe(1);
  expect(opacity('right')).toBe(1);

  filters.scroll(240);
  expect(opacity('left')).toBe(1);
  expect(edge('right')).toBeNull();

  // iOS rubber-banding reports offsets beyond either end.
  filters.scroll(-8);
  expect(edge('left')).toBeNull();
  expect(opacity('right')).toBe(1);
});

it('lets the fade grow and shrink with the distance to the end instead of popping', () => {
  expect(filterEdgeStrength({ offset: FILTER_EDGE_FADE / 2, viewport: 360, content: 600 }).left).toBe(0.5);
  expect(filterEdgeStrength({ offset: 240 - FILTER_EDGE_FADE / 4, viewport: 360, content: 600 }).right).toBe(0.3);
  expect(filterEdgeStrength({ offset: 0, viewport: 0, content: 600 })).toEqual({ left: 0, right: 0 });
});

it('bleeds into the surrounding padding so chips are clipped at the outer edge, keeping the first chip aligned', () => {
  const filters = renderRow({ bleed: 20 });
  expect(StyleSheet.flatten(filters.row.parent?.props.style)).toEqual({ marginHorizontal: -20 });
  expect(StyleSheet.flatten(filters.row.props.contentContainerStyle).paddingHorizontal).toBe(20);
});

it('fades into the surrounding surface colour without passing through grey', () => {
  const filters = renderRow({ surface: '#ffffff' });
  filters.size(300, 500);
  expect(edge('right')?.props.colors).toEqual(['rgba(255,255,255,0)', 'rgba(255,255,255,0.7)', '#ffffff']);
  expect(edge('right')?.props.pointerEvents).toBe('none');
});

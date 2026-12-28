import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

import { FILTER_EDGE_FADE, filterEdgeStrength, StampFilterScroll } from '@/components/stamp-catalog-filters';

async function renderRow(props: { bleed?: number; surface?: string } = {}) {
  await render(<StampFilterScroll {...props}><Text>Alle</Text><Text>Unbesucht</Text><Text>Sonderstempel</Text></StampFilterScroll>);
  const row = screen.container.queryAll((node) => node.props.horizontal === true)[0];
  return {
    row,
    size: async (viewport: number, content: number) => {
      await fireEvent(row, 'layout', { nativeEvent: { layout: { width: viewport } } });
      await fireEvent(row, 'contentSizeChange', content, 56);
    },
    scroll: (x: number) => fireEvent.scroll(row, { nativeEvent: { contentOffset: { x } } }),
  };
}

const edge = (side: 'left' | 'right') => screen.queryByTestId(`filter-edge-${side}`);
const opacity = (side: 'left' | 'right') => StyleSheet.flatten(edge(side)?.props.style).opacity;

it('shows no hint while every filter fits', async () => {
  const filters = await renderRow();
  await filters.size(360, 360.5);
  expect(edge('left')).toBeNull();
  expect(edge('right')).toBeNull();
});

it('fades only the side that can still scroll and drops the hint at each end', async () => {
  const filters = await renderRow();
  await filters.size(360, 600);
  expect(edge('left')).toBeNull();
  expect(opacity('right')).toBe(1);

  await filters.scroll(120);
  expect(opacity('left')).toBe(1);
  expect(opacity('right')).toBe(1);

  await filters.scroll(240);
  expect(opacity('left')).toBe(1);
  expect(edge('right')).toBeNull();

  // iOS rubber-banding reports offsets beyond either end.
  await filters.scroll(-8);
  expect(edge('left')).toBeNull();
  expect(opacity('right')).toBe(1);
});

it('lets the fade grow and shrink with the distance to the end instead of popping', () => {
  expect(filterEdgeStrength({ offset: FILTER_EDGE_FADE / 2, viewport: 360, content: 600 }).left).toBe(0.5);
  expect(filterEdgeStrength({ offset: 240 - FILTER_EDGE_FADE / 4, viewport: 360, content: 600 }).right).toBe(0.3);
  expect(filterEdgeStrength({ offset: 0, viewport: 0, content: 600 })).toEqual({ left: 0, right: 0 });
});

it('bleeds into the surrounding padding so chips are clipped at the outer edge, keeping the first chip aligned', async () => {
  const filters = await renderRow({ bleed: 20 });
  expect(StyleSheet.flatten(filters.row.parent?.props.style)).toEqual({ marginHorizontal: -20 });
  expect(StyleSheet.flatten(filters.row.props.contentContainerStyle).paddingHorizontal).toBe(20);
});

it('fades into the surrounding surface colour without passing through grey', async () => {
  const filters = await renderRow({ surface: '#ffffff' });
  await filters.size(300, 500);
  expect(edge('right')?.props.colors).toEqual(['rgba(255,255,255,0)', 'rgba(255,255,255,0.55)', '#ffffff']);
  expect(edge('right')?.props.pointerEvents).toBe('none');
});

it('ignores the empty bleed padding: no hint when every chip fits between the paddings', async () => {
  // 360 px viewport, 20 px bleed per side, chips 330 px wide: content 370 px, but the last chip ends at 350 px.
  const filters = await renderRow({ bleed: 20 });
  await filters.size(360, 370);
  expect(edge('left')).toBeNull();
  expect(edge('right')).toBeNull();
});

it('keeps the fade mostly inside the bleed so visible labels stay readable', async () => {
  const filters = await renderRow({ bleed: 16 });
  await filters.size(300, 600);
  expect(StyleSheet.flatten(edge('right')?.props.style).width).toBe(28);
});

it('updates the hint when the row is resized or loses chips after scrolling', async () => {
  const filters = await renderRow({ bleed: 20 });
  await filters.size(360, 700);
  await filters.scroll(320);
  expect(opacity('left')).toBe(1);
  expect(edge('right')).toBeNull();
  // Fewer chips: everything fits now, the stale offset must not keep a hint.
  await fireEvent(filters.row, 'contentSizeChange', 380, 56);
  expect(edge('left')).toBeNull();
  expect(edge('right')).toBeNull();
  // Wider again: the right hint returns.
  await fireEvent(filters.row, 'contentSizeChange', 700, 56);
  await filters.scroll(0);
  expect(edge('left')).toBeNull();
  expect(opacity('right')).toBe(1);
});

it('hints at a last chip that is cut off by only a few pixels', async () => {
  // Chips end at x = 370 in a 360 px viewport: 10 px of the last chip are hidden.
  const filters = await renderRow({ bleed: 20 });
  await filters.size(360, 390);
  expect(edge('left')).toBeNull();
  expect(opacity('right')).toBeGreaterThan(0);
  await filters.scroll(30);
  expect(edge('right')).toBeNull();
});

it('reacts to a wider viewport after scrolling', async () => {
  const filters = await renderRow({ bleed: 20 });
  await filters.size(360, 600);
  await filters.scroll(100);
  expect(opacity('left')).toBe(1);
  expect(opacity('right')).toBe(1);
  // Rotation: the row now fits completely.
  await fireEvent(filters.row, 'layout', { nativeEvent: { layout: { width: 700 } } });
  await filters.scroll(0);
  expect(edge('left')).toBeNull();
  expect(edge('right')).toBeNull();
});

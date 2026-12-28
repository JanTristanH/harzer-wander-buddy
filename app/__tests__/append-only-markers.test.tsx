import { render, renderHook } from '@testing-library/react-native';
import React from 'react';
import { Platform, Text } from 'react-native';

import { AppendOnlyMapChildren, useAppendOnlyMarkers } from '@/lib/append-only-markers';

const Pin = (_props: { selected?: boolean }) => null;
const pins = (ids: string, selected?: string) =>
  [...ids].map((id) => <Pin key={id} selected={id === selected} />);

afterEach(() => jest.restoreAllMocks());

// iOS crashes when a marker mounted before others is removed again.
it('adds new and reselected markers behind the mounted ones', async () => {
  const { result, rerender } = await renderHook(
    ({ markers }: { markers: ReturnType<typeof pins> }) => useAppendOnlyMarkers(markers).map(({ key }) => key).join(''),
    { initialProps: { markers: pins('abc') } }
  );
  expect(result.current).toBe('abc');

  await rerender({ markers: pins('abc', 'a') });
  expect(result.current).toBe('bca');

  // The map window adds x and drops b while a stays selected.
  await rerender({ markers: pins('axc', 'a') });
  expect(result.current).toBe('cax');

  await rerender({ markers: pins('axc') });
  expect(result.current).toBe('cxa');
});

it('keeps the given order on Android', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const { result, rerender } = await renderHook(
    ({ markers }: { markers: ReturnType<typeof pins> }) => useAppendOnlyMarkers(markers).map(({ key }) => key).join(''),
    { initialProps: { markers: pins('abc') } }
  );
  await rerender({ markers: pins('xabc', 'a') });
  expect(result.current).toBe('xabc');
});

it('keeps one order across routes, arrows and markers of a tour map', async () => {
  const Item = ({ name }: { name: string; accessibilityState?: { selected: boolean } }) => <Text>{name}</Text>;
  const map = (arrows: string[], selected?: string) => (
    <AppendOnlyMapChildren>
      <Item name="route" />
      {arrows.map((name) => <Item key={name} name={name} />)}
      {['stop1', 'stop2'].map((name) => <Item key={name} name={name} accessibilityState={{ selected: name === selected }} />)}
      {selected ? <Item name="place" /> : null}
    </AppendOnlyMapChildren>
  );
  const view = await render(map(['arrow1']));
  const names = () => view.getAllByText(/./).map(({ props }) => props.children).join(' ');
  expect(names()).toBe('route arrow1 stop1 stop2');

  // Zooming in adds arrows, selecting recreates the stop.
  await view.rerender(map(['arrow1', 'arrow2']));
  expect(names()).toBe('route arrow1 stop1 stop2 arrow2');
  await view.rerender(map(['arrow1', 'arrow2'], 'stop1'));
  expect(names()).toBe('route arrow1 stop2 arrow2 stop1 place');
  await view.rerender(map(['arrow1']));
  expect(names()).toBe('route arrow1 stop2 stop1');
});

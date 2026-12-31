import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Linking } from 'react-native';

import { RouteSourceNote } from '@/components/route-source-note';

test('names and links OpenStreetMap as soon as one route comes from it', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const { rerender } = await render(<RouteSourceNote sources={[undefined]} />);
  expect(screen.queryByRole('link')).toBeNull();

  await rerender(<RouteSourceNote sources={[undefined, 'osm']} />);
  await fireEvent.press(screen.getByRole('link', { name: 'Wege: © OpenStreetMap-Mitwirkende' }));
  expect(open).toHaveBeenCalledWith('https://www.openstreetmap.org/copyright');
});

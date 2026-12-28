import { render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { BadgeProfilePreview } from '@/components/badge-profile-preview';
import type { BadgeAlbum } from '@/lib/badge-types';

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ accessToken: null }) }));

const album = {
  entries: [{ id: 'bronze', name: 'Bronze', frame: 'bronze', icon: 'tree', unlocked: true, titles: [] }],
  selection: { featured: ['bronze'], title: 'wanderer', frame: '' },
  selectionChanged: false,
} as unknown as BadgeAlbum;

it('places empty badge slots on the same height as filled ones', async () => {
  await render(<BadgeProfilePreview album={album} name="Alex" count={8} editable onSlot={jest.fn()} />);
  const styles = (label: string) => screen.getByLabelText(label)
    .queryAll((node) => Boolean(node.props.style))
    .map((node) => StyleSheet.flatten(node.props.style));
  const filled = styles('Bronze bearbeiten').find((style) => Number(style.paddingTop) > 0);
  const empty = styles('Profilabzeichen 2 hinzufügen').find((style) => style.borderStyle === 'dashed');
  // The medal is as high as it is wide and starts below the space reserved for a crown.
  expect(filled?.width).toBeGreaterThan(0);
  expect(empty).toMatchObject({ marginTop: filled?.paddingTop, width: filled?.width, height: filled?.width });
});

import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { StampDownload } from '@/components/offline-stamp-card';

jest.mock('@/lib/auth', () => ({}));
jest.mock('@/lib/queries', () => ({}));
jest.mock('@/lib/stamp-image-storage', () => ({ readFiles: () => new Map() }));

test('offers images only after success, remembers dismissal and leaves manual download available', async () => {
  const props = { offline: false, urls: ['a', 'b'], fetching: false, retry: jest.fn() };
  const view = await render(<StampDownload {...props} completed={false} />);
  expect(view.queryByText('Nein, danke')).toBeNull();
  await view.rerender(<StampDownload {...props} completed />);
  expect(await view.findByText('Auch Stempelbilder mitnehmen?')).toBeTruthy();
  expect(view.getByText(/0,02 MB Download/)).toBeTruthy();
  await view.rerender(<StampDownload {...props} urls={['a', 'b', 'c']} completed />);
  expect(view.getByText('Auch Stempelbilder mitnehmen?')).toBeTruthy();
  await fireEvent.press(view.getByText('Nein, danke'));
  await view.unmount();
  const next = await render(<StampDownload {...props} completed />);
  expect(next.queryByText('Nein, danke')).toBeNull();
  expect(next.getByText('Bilder herunterladen')).toBeTruthy();
});

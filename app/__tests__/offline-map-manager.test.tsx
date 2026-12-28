import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { OfflineMapManager } from '@/components/offline-map-manager';
import { HARZ_TARGET, type OfflineMapPack } from '@/lib/offline-maps';
const pack: OfflineMapPack = { id: 'map-test', name: 'Brocken', bounds: [10, 51, 11, 52], bytes: 12_500_000, tileCount: 100, createdAt: '2026-10-20T00:00:00Z' };
const props = { packs: [pack], download: null, loading: false, offline: false, error: null,
  onDownload: jest.fn(), onDelete: jest.fn(), onCancel: jest.fn() };
beforeEach(() => jest.clearAllMocks());
test('updates and removes a saved map and downloads the Harz or a single area', async () => {
  const view = await render(<OfflineMapManager {...props} />);
  expect(view.getByText(/12,5 MB/)).toBeTruthy();
  await fireEvent.press(view.getByLabelText('Brocken aktualisieren'));
  expect(props.onDownload).toHaveBeenLastCalledWith(expect.objectContaining({ bounds: pack.bounds }));
  await fireEvent.press(view.getByLabelText('Brocken löschen'));
  expect(props.onDelete).toHaveBeenCalledWith(pack);
  await fireEvent.press(view.getByText('Harz herunterladen'));
  expect(props.onDownload).toHaveBeenLastCalledWith(HARZ_TARGET);
  await fireEvent.press(view.getByText('Thale & Bodetal herunterladen'));
  expect(props.onDownload).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Thale & Bodetal' }));
});
test('shows progress and cancellation while preventing another download', async () => {
  const view = await render(<OfflineMapManager {...props} download={{ name: 'Wernigerode', progress: { completed: 50, total: 100, bytes: 8_000_000 } }} />);
  expect(view.getByText('50 % · 8,0 MB')).toBeTruthy();
  await fireEvent.press(view.getByText('Abbrechen'));
  expect(props.onCancel).toHaveBeenCalledTimes(1);
  await fireEvent.press(view.getByText('Harz herunterladen'));
  expect(props.onDownload).not.toHaveBeenCalled();
});
test('offers no further downloads once the whole Harz is saved, and explains reduced detail', async () => {
  const view = await render(<OfflineMapManager {...props} packs={[{ ...pack, ...HARZ_TARGET, maxZoom: 13 }]} />);
  expect(view.queryByText('Harz herunterladen')).toBeNull();
  expect(view.queryByText('Thale & Bodetal herunterladen')).toBeNull();
  expect(view.getByText(/weniger Details/)).toBeTruthy();
});

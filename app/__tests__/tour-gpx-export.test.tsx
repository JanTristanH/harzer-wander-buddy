import React from 'react';
import { Alert, Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { TourGpxExport } from '@/components/tour-gpx-export';
import { shareGpx } from '@/lib/share-gpx';
jest.mock('@/lib/share-gpx', () => ({ shareGpx: jest.fn().mockResolvedValue(undefined) }));
beforeEach(() => jest.clearAllMocks());
test('reports missing geometry and never shares a misleading file', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const view = await render(<TourGpxExport name="Harz" path={[]} />);
  await fireEvent.press(view.getByLabelText('Tour als GPX exportieren'));
  await fireEvent.press(view.getByLabelText('Verbundene Route'));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('GPX-Export nicht möglich', expect.any(String)));
  expect(shareGpx).not.toHaveBeenCalled();
  alert.mockRestore();
});
test.each([['Verbundene Route', 1], ['Einzelne Etappen', 2]])('exports the chosen format: %s', async (label, tracks) => {
  const path = [1, 2].map(rank => ({ rank, tour_ID: 'tour', travelTime_ID: String(rank), travelTime: {
    ID: String(rank), positionString: '10;51;0;11;52;0', durationSeconds: null,
    distanceMeters: null, elevationGain: null, elevationLoss: null,
  } }));
  const onExported = jest.fn();
  const view = await render(<TourGpxExport name="Harz" path={path} onExported={onExported} />);
  await fireEvent.press(view.getByLabelText('Tour als GPX exportieren'));
  await fireEvent.press(view.getByLabelText(String(label)));
  await waitFor(() => expect(onExported).toHaveBeenCalledTimes(1));
  expect((shareGpx as jest.Mock).mock.calls[0][1].match(/<trk>/g)).toHaveLength(Number(tracks));
});

test('web reports a failed GPX export in the browser', async () => {
  const view = await render(<TourGpxExport name="Harz" path={[]} />);
  await fireEvent.press(view.getByLabelText('Tour als GPX exportieren'));
  const platform = Platform.OS;
  const previous = window.alert;
  try {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    window.alert = jest.fn();
    await fireEvent.press(view.getByLabelText('Verbundene Route'));
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('GPX-Export nicht möglich'));
    expect(shareGpx).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    window.alert = previous;
  }
});

test('is not offered for a single stop, which has no walk to export', async () => {
  const path = [{ rank: 0, tour_ID: 'tour', travelTime_ID: 'stop:tour', travelTime: {
    ID: 'stop:tour', toPoi: 'stamp', durationSeconds: null, distanceMeters: null, elevationGain: null, elevationLoss: null,
  } }];
  const view = await render(<TourGpxExport name="Harz" path={path} />);
  expect(view.queryByLabelText('Tour als GPX exportieren')).toBeNull();
});

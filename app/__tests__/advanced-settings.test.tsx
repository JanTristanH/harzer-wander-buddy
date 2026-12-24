import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { AdvancedSettings } from '@/components/profile/advanced-settings';
import { setMapStylePreference, useMapStylePreference } from '@/lib/map-style-preferences';

function MapConsumer() {
  return <Text testID="map-style">{useMapStylePreference()}</Text>;
}

describe('advanced profile settings', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await setMapStylePreference('standard');
  });

  it('starts collapsed and preserves the selected style across closing and reopening', async () => {
    const view = await render(<AdvancedSettings />);
    const heading = view.getByRole('button', { name: 'Erweiterte Einstellungen' });
    expect(heading.props.accessibilityState.expanded).toBe(false);
    expect(view.queryByText('Kartenstil')).toBeNull();

    await fireEvent.press(heading);
    await fireEvent.press(view.getByRole('radio', { name: 'Schnell (Raster)' }));
    await waitFor(() => expect(view.getByRole('radio', { name: 'Schnell (Raster)' }).props.accessibilityState.checked).toBe(true));
    expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@hwb:map-style', 'raster');

    await fireEvent.press(heading);
    expect(view.queryByText('Kartenstil')).toBeNull();
    await fireEvent.press(heading);
    expect(view.getByRole('radio', { name: 'Schnell (Raster)' }).props.accessibilityState.checked).toBe(true);
  });

  it('updates mounted map consumers and retains the selection when the settings remount', async () => {
    const view = await render(<><AdvancedSettings /><MapConsumer /></>);
    await fireEvent.press(view.getByText('Erweiterte Einstellungen'));
    await fireEvent.press(view.getByText('Schnell (Raster)'));
    await waitFor(() => expect(view.getByTestId('map-style').props.children).toBe('raster'));
    await view.unmount();

    const remounted = await render(<AdvancedSettings />);
    await fireEvent.press(remounted.getByText('Erweiterte Einstellungen'));
    expect(remounted.getByRole('radio', { name: 'Schnell (Raster)' }).props.accessibilityState.checked).toBe(true);
  });

  it('keeps the current map style on a failed save and allows retrying', async () => {
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('Storage full'));
    const view = await render(<><AdvancedSettings /><MapConsumer /></>);
    await fireEvent.press(view.getByText('Erweiterte Einstellungen'));
    await fireEvent.press(view.getByText('Schnell (Raster)'));
    await waitFor(() => expect(view.getByRole('alert')).toBeTruthy());
    expect(view.getByTestId('map-style').props.children).toBe('standard');
    await fireEvent.press(view.getByText('Schnell (Raster)'));
    await waitFor(() => expect(view.getByTestId('map-style').props.children).toBe('raster'));
    expect(view.queryByRole('alert')).toBeNull();
    await act(async () => { await setMapStylePreference('standard'); });
  });
});

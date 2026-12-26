import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Appearance } from 'react-native';

import { AppearanceSettings } from '@/components/profile/appearance-settings';
import { ThemeContext, useChosenTheme } from '@/hooks/use-theme';

function Settings() {
  return <ThemeContext.Provider value={useChosenTheme()}><AppearanceSettings /></ThemeContext.Provider>;
}
const checked = (name: string) => screen.getByRole('radio', { name }).props.accessibilityState.checked;

test('offers light by default, applies a choice to native parts and keeps it', async () => {
  const setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
  const view = await render(<Settings />);
  expect(checked('Hell')).toBe(true);
  expect(setColorScheme).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('radio', { name: 'Dunkel' }));
  await waitFor(() => expect(checked('Dunkel')).toBe(true));
  expect(setColorScheme).toHaveBeenLastCalledWith('dark');
  expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@hwb:appearance', 'dark');

  await fireEvent.press(screen.getByRole('radio', { name: 'System' }));
  await waitFor(() => expect(setColorScheme).toHaveBeenLastCalledWith('auto'));
  await view.unmount();
  await render(<Settings />);
  expect(checked('System')).toBe(true);
});

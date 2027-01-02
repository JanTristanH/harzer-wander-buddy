import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Appearance } from 'react-native';

import { AppearanceSettings, AppearanceTiles } from '@/components/profile/appearance-settings';
import { ThemeContext, useChosenTheme } from '@/hooks/use-theme';
import { setAppearancePreference } from '@/lib/appearance-preference';

function Settings() {
  return <ThemeContext.Provider value={useChosenTheme()}><AppearanceSettings /></ThemeContext.Provider>;
}
function Tiles() {
  return <ThemeContext.Provider value={useChosenTheme()}><AppearanceTiles /></ThemeContext.Provider>;
}
const checked = (name: string) => screen.getByRole('radio', { name }).props.accessibilityState.checked;

test('follows the system by default, applies a choice to native parts and keeps it', async () => {
  const setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
  const view = await render(<Settings />);
  expect(checked('System')).toBe(true);
  expect(setColorScheme).toHaveBeenLastCalledWith('auto');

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

test('the onboarding tiles show an earlier choice, store only a tap and report a failed one', async () => {
  await setAppearancePreference('dark');
  jest.mocked(AsyncStorage.setItem).mockClear();
  await render(<Tiles />);
  expect(screen.getByLabelText('Wie soll die App aussehen?')).toBeTruthy();
  expect(checked('Dunkel')).toBe(true);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('radio', { name: 'Hell' }));
  await waitFor(() => expect(checked('Hell')).toBe(true));
  expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@hwb:appearance', 'light');

  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
  await fireEvent.press(screen.getByRole('radio', { name: 'Dunkel' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(checked('Hell')).toBe(true);
});

test('keeps the choice to skip the launch animation on this device', async () => {
  await render(<Settings />);
  const launchSwitch = () => screen.getByRole('switch', { name: 'Startanimation überspringen' });
  expect(launchSwitch().props.value).toBe(false);

  await fireEvent(launchSwitch(), 'valueChange', true);
  await waitFor(() => expect(launchSwitch().props.value).toBe(true));
  expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@hwb:launch-animation', 'skip');

  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
  await fireEvent(launchSwitch(), 'valueChange', false);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(launchSwitch().props.value).toBe(true);
});

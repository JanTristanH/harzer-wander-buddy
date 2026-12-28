import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { MapViewPicker } from '@/components/maps/map-view-picker';
import { Themes } from '@/constants/theme';
import { ThemeContext } from '@/hooks/use-theme';
import { setMapViewPreference } from '@/lib/map-view-preference';
import { createStoredChoice } from '@/lib/stored-choice';

let mockNoNetwork = false;
let mockPacks: object[] = [];
jest.mock('@/lib/connectivity', () => ({ useSteadyConnectivity: () => ({ offline: mockNoNetwork, confirmedOffline: mockNoNetwork }) }));
jest.mock('@/lib/offline-map-store', () => ({ useOfflineMaps: () => ({ packs: mockPacks, loaded: true, download: null }) }));

const onClose = jest.fn();
const onOpenOfflineMaps = jest.fn();
const open = () => render(<MapViewPicker areaStyle={null} onClose={onClose} onOpenOfflineMaps={onOpenOfflineMaps} visible />);
const stored = () => AsyncStorage.getItem('@hwb:map-view');

beforeEach(async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockNoNetwork = false;
  mockPacks = [{ id: 'map-1' }];
  await setMapViewPreference('standard');
  jest.clearAllMocks();
});
afterEach(() => jest.restoreAllMocks());

it('stores the chosen map and marks it when opened again', async () => {
  const view = await open();
  expect(view.getByRole('radio', { name: /^Standard/ }).props.accessibilityState.checked).toBe(true);
  await fireEvent.press(view.getByRole('radio', { name: /^Satellit/ }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(await stored()).toBe('satellite');
  expect(view.getByRole('radio', { name: /^Satellit/ }).props.accessibilityState.checked).toBe(true);
});

it('restores a stored choice and ignores unknown values', async () => {
  await AsyncStorage.multiSet([['known', 'terrain'], ['unknown', 'moon']]);
  const isValid = (value: string): value is string => value === 'terrain';
  const [known, unknown] = ['known', 'unknown'].map(key => createStoredChoice(key, isValid, () => 'standard', 'standard'));
  const view = await renderHook(() => [known.useChoice(), unknown.useChoice()]);
  await waitFor(() => expect(view.result.current).toEqual(['terrain', 'standard']));
});

it('offers no terrain on iOS, where Apple Maps has none', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const view = await open();
  expect(view.queryByTestId('map-view-terrain')).toBeNull();
  expect(view.getAllByRole('radio')).toHaveLength(3);
});

it('leads to the download instead of an empty offline map', async () => {
  mockPacks = [];
  const view = await open();
  await fireEvent.press(view.getByRole('button', { name: /^Offline-Karte\. Noch keine Karte gespeichert/ }));
  expect(onOpenOfflineMaps).toHaveBeenCalled();
  expect(await stored()).toBe('standard');
});

it('explains the automatic offline map and keeps the choice behind it', async () => {
  await setMapViewPreference('satellite');
  mockNoNetwork = true;
  const view = await open();
  const satellite = view.getByRole('radio', { name: /^Satellit\. Braucht Internet/ });
  expect(satellite.props.accessibilityState).toEqual({ checked: false, disabled: true });
  await fireEvent.press(satellite);
  const offline = view.getByRole('radio', { name: /^Offline-Karte.*wieder „Satellit“/ });
  expect(offline.props.accessibilityState.checked).toBe(true);
  expect(await stored()).toBe('satellite');
  await fireEvent.press(offline);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(await stored()).toBe('offline');
});

it('stays open with a message when saving fails', async () => {
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('Storage full'));
  const view = await open();
  await fireEvent.press(view.getByRole('radio', { name: /^Satellit/ }));
  await waitFor(() => expect(view.getByRole('alert')).toBeTruthy());
  expect(onClose).not.toHaveBeenCalled();
});

it('lists the web map styles on the web', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const view = await open();
  expect(view.queryByRole('radio', { name: /^Satellit/ })).toBeNull();
  await fireEvent.press(view.getByRole('radio', { name: /^Hell/ }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(await AsyncStorage.getItem('@hwb:map-style')).toBe('light');
});

it('keeps the map light in the dark design on request, where a dark map exists', async () => {
  const picker = (theme: typeof Themes.light) => (
    <ThemeContext.Provider value={theme}><MapViewPicker areaStyle={null} onClose={onClose} onOpenOfflineMaps={onOpenOfflineMaps} visible /></ThemeContext.Provider>
  );
  const view = await render(picker(Themes.light));
  expect(view.queryByRole('switch')).toBeNull();
  await view.rerender(picker(Themes.dark));
  expect(view.getByRole('switch').props.accessibilityState.checked).toBe(true);
  await fireEvent.press(view.getByRole('switch'));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(await AsyncStorage.getItem('@hwb:map-scheme')).toBe('light');
  expect(view.getByRole('switch').props.accessibilityState.checked).toBe(false);
  await act(async () => { await setMapViewPreference('satellite'); });
  expect(view.queryByRole('switch')).toBeNull();
});

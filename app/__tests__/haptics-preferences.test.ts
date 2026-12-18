const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockImpact = jest.fn();
const mockNotification = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: mockGetItem,
  setItem: mockSetItem,
}));
jest.mock('expo-haptics', () => ({
  impactAsync: mockImpact,
  notificationAsync: mockNotification,
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success' },
}));

function loadPreferences() {
  return jest.requireActual<typeof import('@/lib/haptics-preferences')>('@/lib/haptics-preferences');
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
});

test.each(['light', 'medium', 'strong', null])('loads %s as the former strong feedback', async (stored) => {
  mockGetItem.mockResolvedValue(stored);
  const { loadHapticStrengthPreference, triggerHaptic } = loadPreferences();

  expect(await loadHapticStrengthPreference()).toBe('strong');
  await triggerHaptic('poiAdded');
  await triggerHaptic('tabChange');
  expect(mockNotification).toHaveBeenCalledWith('success');
  expect(mockImpact).toHaveBeenCalledWith('medium');
});

test('keeps vibration off until explicitly enabled and persists both choices', async () => {
  mockGetItem.mockResolvedValue('off');
  const { setHapticStrengthPreference, triggerHaptic } = loadPreferences();

  await triggerHaptic('poiAdded');
  await triggerHaptic('selectionChange');
  expect(mockNotification).not.toHaveBeenCalled();
  expect(mockImpact).not.toHaveBeenCalled();

  await setHapticStrengthPreference('strong');
  expect(mockSetItem).toHaveBeenCalledWith('@hwb:haptic-strength', 'strong');
  await triggerHaptic('selectionChange');
  expect(mockImpact).toHaveBeenCalledTimes(1);

  await setHapticStrengthPreference('off');
  expect(mockSetItem).toHaveBeenLastCalledWith('@hwb:haptic-strength', 'off');
  await triggerHaptic('selectionChange');
  expect(mockImpact).toHaveBeenCalledTimes(1);
});

test('uses a light dial impact only while vibration is enabled', async () => {
  mockGetItem.mockResolvedValue('off');
  const { triggerHaptic, setHapticStrengthPreference } = loadPreferences();
  await triggerHaptic('dialChange');
  expect(mockImpact).not.toHaveBeenCalled();
  await setHapticStrengthPreference('strong');
  await triggerHaptic('dialChange');
  expect(mockImpact).toHaveBeenCalledWith('light');
  await setHapticStrengthPreference('off');
  await triggerHaptic('dialChange');
  expect(mockImpact).toHaveBeenCalledTimes(1);
});

const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockImpact = jest.fn();
const mockNotification = jest.fn();
const mockSelection = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: mockGetItem,
  setItem: mockSetItem,
}));
jest.mock('expo-haptics', () => ({
  impactAsync: mockImpact,
  notificationAsync: mockNotification,
  selectionAsync: mockSelection,
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

function loadPreferences() {
  return jest.requireActual<typeof import('@/lib/haptics-preferences')>('@/lib/haptics-preferences');
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetModules();
  jest.clearAllMocks();
  mockGetItem.mockResolvedValue('strong');
});
afterEach(() => jest.useRealTimers());

test.each(['light', 'medium', 'strong', null])('loads %s as the former strong feedback', async (stored) => {
  mockGetItem.mockResolvedValue(stored);
  const { loadHapticStrengthPreference, triggerHaptic } = loadPreferences();

  expect(await loadHapticStrengthPreference()).toBe('strong');
  await triggerHaptic('poiAdded');
  await triggerHaptic('tabChange');
  expect(mockNotification).toHaveBeenCalledWith('success');
  expect(mockImpact).toHaveBeenCalledWith('medium');
});

test('answers the zoom and locate buttons of a map lightly', async () => {
  const { triggerHaptic } = loadPreferences();

  await triggerHaptic('mapControl');
  expect(mockImpact.mock.calls).toEqual([['light']]);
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

test('ticks the dial like a picker and marks five minutes, only while vibration is enabled', async () => {
  mockGetItem.mockResolvedValue('off');
  const { triggerHaptic, setHapticStrengthPreference } = loadPreferences();
  await triggerHaptic('dialChange');
  await triggerHaptic('dialMark');
  expect(mockSelection).not.toHaveBeenCalled();
  expect(mockImpact).not.toHaveBeenCalled();
  await setHapticStrengthPreference('strong');
  await triggerHaptic('dialChange');
  await triggerHaptic('dialMark');
  expect(mockSelection).toHaveBeenCalledTimes(1);
  expect(mockImpact).toHaveBeenCalledWith('light');
  await setHapticStrengthPreference('off');
  await triggerHaptic('dialChange');
  expect(mockSelection).toHaveBeenCalledTimes(1);
});

test('falls back to a light impact when the selection tick is unavailable', async () => {
  mockGetItem.mockResolvedValue('strong');
  mockSelection.mockRejectedValueOnce(new Error('UnavailabilityError'));
  const { triggerHaptic } = loadPreferences();
  await triggerHaptic('dialChange');
  expect(mockImpact).toHaveBeenCalledWith('light');
});

test('success, error, badge and deletion feel different', async () => {
  const { triggerHaptic } = loadPreferences();
  for (const event of ['success', 'error', 'badgeEarned', 'deleteConfirmed'] as const) {
    await triggerHaptic(event);
    jest.advanceTimersByTime(1000);
  }
  expect(mockNotification.mock.calls).toEqual([['success'], ['error'], ['warning']]);
  expect(mockImpact.mock.calls).toEqual([['heavy']]);
});

test('results reported together are felt once, but a failure right after a success still is', async () => {
  const { triggerHaptic } = loadPreferences();
  await triggerHaptic('success');
  await triggerHaptic('success');
  await triggerHaptic('badgeEarned');
  expect(mockNotification.mock.calls).toEqual([['success']]);
  await triggerHaptic('error');
  await triggerHaptic('error');
  await triggerHaptic('success');
  expect(mockNotification.mock.calls).toEqual([['success'], ['error']]);
  expect(mockImpact).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1000);
  await triggerHaptic('badgeEarned');
  expect(mockImpact).toHaveBeenCalledTimes(1);
});

test('a success waits for the stamp to land, and an earlier failure replaces it', async () => {
  const { triggerHaptic } = loadPreferences();
  const landed = triggerHaptic('success', 300);
  await jest.advanceTimersByTimeAsync(299);
  expect(mockNotification).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  await landed;
  expect(mockNotification.mock.calls).toEqual([['success']]);

  await jest.advanceTimersByTimeAsync(1000);
  void triggerHaptic('success', 300);
  await triggerHaptic('error');
  await jest.advanceTimersByTimeAsync(300);
  expect(mockNotification.mock.calls).toEqual([['success'], ['error']]);
});

test('results stay silent while vibration is off, in the background and on the web', async () => {
  mockGetItem.mockResolvedValue('off');
  const { setHapticStrengthPreference, triggerHaptic } = loadPreferences();
  const { AppState, Platform } = jest.requireActual<typeof import('react-native')>('react-native');
  const events = ['success', 'error', 'badgeEarned', 'deleteConfirmed'] as const;
  const triggerAll = async () => {
    for (const event of events) {
      await triggerHaptic(event);
      jest.advanceTimersByTime(1000);
    }
  };
  await triggerAll();

  await setHapticStrengthPreference('strong');
  const currentState = AppState.currentState;
  AppState.currentState = 'background';
  await triggerAll();
  AppState.currentState = currentState;

  const os = jest.replaceProperty(Platform, 'OS', 'web' as typeof Platform.OS);
  await triggerAll();
  os.restore();
  expect(mockNotification).not.toHaveBeenCalled();
  expect(mockImpact).not.toHaveBeenCalled();
});

test('a device that cannot vibrate does not fail the action', async () => {
  mockNotification.mockRejectedValueOnce(new Error('UnavailabilityError'));
  const { triggerHaptic } = loadPreferences();
  await expect(triggerHaptic('success')).resolves.toBeUndefined();
});

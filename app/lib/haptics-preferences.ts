import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { AppState, Platform } from 'react-native';

export type HapticStrength = 'off' | 'strong';
/** The result of an action. Of several results reported together, only one is felt. */
type HapticOutcome = 'success' | 'error' | 'badgeEarned' | 'deleteConfirmed';
export type HapticEvent = 'poiAdded' | 'tabChange' | 'selectionChange' | 'dialChange' | 'dialMark' | 'mapControl' | HapticOutcome;

const HAPTIC_STRENGTH_STORAGE_KEY = '@hwb:haptic-strength';
export const DEFAULT_HAPTIC_STRENGTH: HapticStrength = 'strong';

let cachedStrength: HapticStrength = DEFAULT_HAPTIC_STRENGTH;
let hasLoadedStrength = false;
let loadStrengthPromise: Promise<HapticStrength> | null = null;

export function getCachedHapticStrength() {
  return cachedStrength;
}

export async function loadHapticStrengthPreference() {
  if (hasLoadedStrength) {
    return cachedStrength;
  }

  if (loadStrengthPromise) {
    return loadStrengthPromise;
  }

  loadStrengthPromise = (async () => {
    try {
      const rawValue = await AsyncStorage.getItem(HAPTIC_STRENGTH_STORAGE_KEY);
      // Legacy light and medium preferences also mean vibration is enabled.
      cachedStrength = rawValue === 'off' ? 'off' : DEFAULT_HAPTIC_STRENGTH;
    } catch {
      cachedStrength = DEFAULT_HAPTIC_STRENGTH;
    } finally {
      hasLoadedStrength = true;
      loadStrengthPromise = null;
    }

    return cachedStrength;
  })();

  return loadStrengthPromise;
}

export async function setHapticStrengthPreference(strength: HapticStrength) {
  cachedStrength = strength;
  hasLoadedStrength = true;

  try {
    await AsyncStorage.setItem(HAPTIC_STRENGTH_STORAGE_KEY, strength);
  } catch {
    // Preference is still cached in memory for this session.
  }
}

async function safeImpactAsync(style: Haptics.ImpactFeedbackStyle) {
  if (typeof Haptics.impactAsync !== 'function') {
    return;
  }

  await Haptics.impactAsync(style);
}

async function safeNotificationAsync(type: Haptics.NotificationFeedbackType) {
  if (typeof Haptics.notificationAsync !== 'function') {
    return;
  }

  await Haptics.notificationAsync(type);
}

async function safeSelectionAsync() {
  if (typeof Haptics.selectionAsync !== 'function') {
    return safeImpactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  try {
    await Haptics.selectionAsync();
  } catch {
    // Expo exports selectionAsync even where the device cannot run it.
    await safeImpactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

const OUTCOME_WINDOW_MS = 1000;
const outcomes: readonly HapticEvent[] = ['success', 'error', 'badgeEarned', 'deleteConfirmed'];
let lastOutcome: { event: HapticEvent; at: number } | null = null;

/** Only an error may follow another outcome at once, and it replaces one that is still waiting. */
function claimOutcome(event: HapticEvent, delayMs: number) {
  const now = performance.now();
  if (lastOutcome && now - lastOutcome.at < OUTCOME_WINDOW_MS && (event !== 'error' || lastOutcome.event === 'error')) {
    return null;
  }
  lastOutcome = { event, at: now + delayMs };
  return lastOutcome;
}

/** Never rejects: an action must not fail because the device cannot vibrate. */
export async function triggerHaptic(event: HapticEvent, delayMs = 0) {
  if (Platform.OS === 'web') {
    return;
  }

  try {
    const isOutcome = outcomes.includes(event);
    const outcome = isOutcome ? claimOutcome(event, delayMs) : null;
    if (isOutcome && !outcome) return;
    if (delayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    const strength = await loadHapticStrengthPreference();
    if (strength === 'off') return;
    if (isOutcome && (lastOutcome !== outcome || AppState.currentState === 'background')) return;
    await play(event);
  } catch {
    // The device cannot vibrate.
  }
}

async function play(event: HapticEvent) {
  if (event === 'error') {
    await safeNotificationAsync(Haptics.NotificationFeedbackType.Error);
    return;
  }

  if (event === 'deleteConfirmed') {
    await safeNotificationAsync(Haptics.NotificationFeedbackType.Warning);
    return;
  }

  if (event === 'badgeEarned') {
    await safeImpactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    return;
  }

  if (event === 'poiAdded' || event === 'success') {
    await safeNotificationAsync(Haptics.NotificationFeedbackType.Success);
    return;
  }

  if (event === 'dialChange') {
    // Picker-style tick for single minutes.
    await safeSelectionAsync();
    return;
  }

  await safeImpactAsync(
    event === 'dialMark' || event === 'mapControl' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium,
  );
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export type HapticStrength = 'off' | 'strong';
export type HapticEvent = 'poiAdded' | 'tabChange' | 'selectionChange' | 'dialChange' | 'dialMark';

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

export async function triggerHaptic(event: HapticEvent) {
  if (Platform.OS === 'web') {
    return;
  }

  const strength = await loadHapticStrengthPreference();

  if (strength === 'off') {
    return;
  }

  if (event === 'poiAdded') {
    await safeNotificationAsync(Haptics.NotificationFeedbackType.Success);
    return;
  }

  if (event === 'dialChange') {
    // Picker-style tick for single minutes.
    await safeSelectionAsync();
    return;
  }

  await safeImpactAsync(
    event === 'dialMark' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium,
  );
}

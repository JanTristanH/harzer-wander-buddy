import type { ColorScheme } from '@/constants/theme';
import { createStoredChoice } from '@/lib/stored-choice';

export type AppearanceChoice = 'system' | ColorScheme;

// Light by default, so the app looks the same until someone chooses otherwise.
const preference = createStoredChoice<AppearanceChoice>('@hwb:appearance',
  (value): value is AppearanceChoice => value === 'system' || value === 'light' || value === 'dark',
  () => 'light', 'light');

export const setAppearancePreference = preference.set;
export const useAppearancePreference = preference.useChoice;

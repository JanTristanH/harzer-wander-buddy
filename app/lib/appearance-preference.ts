import type { ColorScheme } from '@/constants/theme';
import { createStoredChoice } from '@/lib/stored-choice';

export type AppearanceChoice = 'system' | ColorScheme;

export const APPEARANCE_KEY = '@hwb:appearance';
const isChoice = (value: string): value is AppearanceChoice => value === 'system' || value === 'light' || value === 'dark';

// Without a choice the app follows the system design.
const preference = createStoredChoice<AppearanceChoice>(APPEARANCE_KEY, isChoice, () => 'system', 'system');

export const setAppearancePreference = (choice: AppearanceChoice) => preference.set(choice);
export const useAppearancePreference = preference.useChoice;

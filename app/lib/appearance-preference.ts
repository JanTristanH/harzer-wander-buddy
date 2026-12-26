import type { ColorScheme } from '@/constants/theme';
import { createStoredChoice } from '@/lib/stored-choice';

export type AppearanceChoice = 'system' | ColorScheme;

const isChoice = (value: string): value is AppearanceChoice => value === 'system' || value === 'light' || value === 'dark';

// Without a choice the app is light, and keyboards, system dialogs and maps stay as the system shows them.
const preference = createStoredChoice<AppearanceChoice | 'unset'>('@hwb:appearance', isChoice, () => 'unset', 'unset');

export const setAppearancePreference = (choice: AppearanceChoice) => preference.set(choice);
export const useAppearancePreference = preference.useChoice;

import { createStoredChoice } from '@/lib/stored-choice';

/** `auto` follows the design of the app. A light map is easier to read in the sun. */
export type MapSchemeChoice = 'auto' | 'light';

const preference = createStoredChoice<MapSchemeChoice>('@hwb:map-scheme',
  (value): value is MapSchemeChoice => value === 'auto' || value === 'light', () => 'auto', 'auto');

export const setMapSchemePreference = preference.set;
export const useMapSchemePreference = preference.useChoice;

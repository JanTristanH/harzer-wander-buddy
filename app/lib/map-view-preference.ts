import { Platform } from 'react-native';

import { createStoredChoice } from '@/lib/stored-choice';

/** Maps of the native apps. The web map has its own styles, see `map-style-preferences.ts`. */
export type MapViewChoice = 'standard' | 'satellite' | 'terrain' | 'offline';

/** Apple Maps has no terrain type; react-native-maps would silently show the standard map. */
export const nativeMapViews = (): MapViewChoice[] => Platform.OS === 'ios'
  ? ['standard', 'satellite', 'offline'] : ['standard', 'satellite', 'terrain', 'offline'];

/**
 * The map that is actually drawn. The stored choice never changes here: without network a saved
 * map steps in, and the choice returns together with the network.
 */
export function shownMapView(choice: MapViewChoice, { noNetwork, hasPacks }: { noNetwork: boolean; hasPacks: boolean }): MapViewChoice {
  if (hasPacks && (noNetwork || choice === 'offline')) return 'offline';
  return choice === 'offline' ? 'standard' : choice;
}

const preference = createStoredChoice<MapViewChoice>('@hwb:map-view',
  (value): value is MapViewChoice => (nativeMapViews() as string[]).includes(value), () => 'standard', 'standard');

export const setMapViewPreference = preference.set;
export const useMapViewPreference = preference.useChoice;

import { createStoredChoice } from '@/lib/stored-choice';
import { defaultWebMapStyle, WEB_MAP_STYLES, type WebMapStyleId } from '@/lib/web-map-style';

export type MapStyle = WebMapStyleId;

export const MAP_STYLE_OPTIONS = Object.entries(WEB_MAP_STYLES).map(([key, style]) => ({
  key: key as MapStyle, label: style.label, description: style.description,
}));

const preference = createStoredChoice<MapStyle>('@hwb:map-style',
  (value): value is MapStyle => Object.prototype.hasOwnProperty.call(WEB_MAP_STYLES, value),
  defaultWebMapStyle, 'standard');

export const loadMapStylePreference = preference.load;
export const setMapStylePreference = preference.set;
export const useMapStylePreference = preference.useChoice;

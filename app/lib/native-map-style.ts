import { Platform } from 'react-native';

import type { ColorScheme } from '@/constants/theme';
import { GOOGLE_DEFAULT_MAP_STYLE, GOOGLE_NIGHT_MAP_STYLE } from '@/lib/google-night-map-style';

/** Apple Maps has its own dark map. The legacy Google renderer has none and gets Google's night style instead. */
export function nativeMapStyleProps(scheme: ColorScheme) {
  return Platform.OS === 'android'
    ? { userInterfaceStyle: 'light', customMapStyle: scheme === 'dark' ? GOOGLE_NIGHT_MAP_STYLE : GOOGLE_DEFAULT_MAP_STYLE } as const
    : { userInterfaceStyle: scheme } as const;
}

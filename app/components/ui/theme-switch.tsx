import { Platform, Switch, type SwitchProps } from 'react-native';

import { OnImage } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Switch for both designs. In the dark design the track keeps 3:1 to the light thumb and to the card,
 * on and off; the light design keeps the colors a screen passes in.
 */
export function ThemeSwitch(props: SwitchProps) {
  const { buddy, scheme } = useTheme();
  if (scheme === 'light') return <Switch {...props} />;
  return (
    <Switch
      {...props}
      ios_backgroundColor={buddy.inputBorderStrong}
      thumbColor={OnImage}
      trackColor={{ false: buddy.inputBorderStrong, true: buddy.switchOn }}
      // react-native-web has its own thumb color while on.
      {...(Platform.OS === 'web' ? { activeThumbColor: OnImage } : null)}
    />
  );
}

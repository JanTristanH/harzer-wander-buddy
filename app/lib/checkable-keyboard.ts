import { Platform } from 'react-native';

import { webKeyDown } from '@/lib/web-key-down';

/** RN Web handles Enter, but only button roles get its Space activation. */
export function checkableKeyboardProps(toggle: () => void) {
  return Platform.OS === 'web' ? {
    onKeyDown: webKeyDown((event) => {
      if ((event.key === ' ' || event.key === 'Spacebar') && (event.currentTarget as HTMLElement).tagName !== 'BUTTON') {
        event.preventDefault();
        if (!event.repeat) toggle();
      }
    }),
  } : {};
}

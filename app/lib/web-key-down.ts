import type { PressableProps } from 'react-native';

/** react-native-web passes the DOM event, while React Native types describe its own key event. */
export function webKeyDown(handler: (event: KeyboardEvent) => void) {
  return handler as unknown as NonNullable<PressableProps['onKeyDown']>;
}

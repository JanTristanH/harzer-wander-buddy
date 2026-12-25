import { usePreventRemove } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * Lets the Android back button and the iOS swipe go one step back inside a flow instead of
 * leaving its screen. Call the returned function before leaving the screen on purpose.
 */
export function useStepBack(active: boolean, onBack: () => void) {
  const focused = useIsFocused();
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    // The first screen of the app has nothing to remove, so Android needs its own listener.
    if (Platform.OS !== 'android' || !active || !focused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current();
      return true;
    });
    return () => subscription.remove();
  }, [active, focused]);
  // Only the visible screen: one underneath must not hold back the screens above it.
  return usePreventRemove(Platform.OS === 'ios' && active && focused, ({ data, repeat }) => {
    // Only going back is a step back; redirects such as the account takeover pass.
    if (data.action.type === 'GO_BACK' || data.action.type === 'POP') latest.current();
    else repeat();
  });
}

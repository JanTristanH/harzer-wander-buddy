import { NavigationContext } from 'expo-router/react-navigation';
import { useContext, useEffect, useState } from 'react';

/**
 * Counts how often the surrounding screen regained focus after a blur, e.g.
 * Freunde → Touren → Freunde. Tabs stay mounted, so a key derived from this
 * count restarts one-shot animations whenever the screen is shown again.
 * Outside a navigator the count stays 0.
 */
export function useRefocusCount() {
  const navigation = useContext(NavigationContext);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!navigation) return;
    let blurred = !navigation.isFocused();
    const unsubscribeBlur = navigation.addListener('blur', () => {
      blurred = true;
    });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      if (!blurred) return;
      blurred = false;
      setCount((value) => value + 1);
    });
    return () => {
      unsubscribeBlur();
      unsubscribeFocus();
    };
  }, [navigation]);

  return count;
}

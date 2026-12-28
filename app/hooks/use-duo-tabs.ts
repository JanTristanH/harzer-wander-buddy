import { addHingeListener, getHinge, isAvailable } from 'expo-hinge';
import { createContext, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';

/** True inside the tab bar of iOS, which the safe area already includes: on the iPhone Duo and with Liquid Glass. */
export const DuoTabsContext = createContext(false);
export const useDuoTabs = () => useContext(DuoTabsContext);
/** Leaves out the bottom edge, so lists scroll on behind the glass of the bar. */
export const ABOVE_NATIVE_TABS = ['top', 'left', 'right'] as const;

// Select the navigator once. UIKit handles changes in pose, including when a
// window temporarily stops receiving hinge updates during a display change.
export function useHasIosHinge() {
  const [detected, setDetected] = useState(() => Platform.OS === 'ios' && getHinge() !== null);
  useEffect(() => {
    if (detected || Platform.OS !== 'ios' || !isAvailable()) return;
    const subscription = addHingeListener(({ hinge }) => {
      if (hinge) setDetected(true);
    });
    if (getHinge()) setDetected(true);
    return () => subscription.remove();
  }, [detected]);
  return detected;
}

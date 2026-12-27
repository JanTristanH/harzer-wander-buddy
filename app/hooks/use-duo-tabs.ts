import { addHingeListener, getHinge, isAvailable } from 'expo-hinge';
import { createContext, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';

export const DuoTabsContext = createContext(false);
export const useDuoTabs = () => useContext(DuoTabsContext);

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

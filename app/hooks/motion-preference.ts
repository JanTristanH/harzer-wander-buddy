import { createContext, useContext } from 'react';

// The app root subscribes once, even when a screen has many press targets.
export const MotionPreference = createContext(true);
export function useMotionPreference() {
  return useContext(MotionPreference);
}

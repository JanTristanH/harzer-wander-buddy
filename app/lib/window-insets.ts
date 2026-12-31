import { createContext, useContext } from 'react';
import { useSafeAreaInsets } from '@/components/safe-area';
import { type EdgeInsets } from 'react-native-safe-area-context';

/** Insets of the whole window, from above the offline banner. */
export const WindowInsetsContext = createContext<EdgeInsets | null>(null);

/** For fullscreen modals: they cover the offline banner, below which `useSafeAreaInsets` reports no top inset. */
export function useWindowInsets() {
  const insets = useSafeAreaInsets();
  return useContext(WindowInsetsContext) ?? insets;
}

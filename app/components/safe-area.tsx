import type { ComponentProps } from 'react';
// eslint-disable-next-line no-restricted-imports -- the only place that may use the library directly
import { SafeAreaView as LibrarySafeAreaView, useSafeAreaInsets as useLibraryInsets } from 'react-native-safe-area-context';

// On an iPad the app runs in a window whose controls lie on top of its upper left corner and take the
// touches there. Only the corner-adapted safe area includes them; everywhere else both are the same.
const cornerAdaptation = 'vertical';

export function SafeAreaView(props: ComponentProps<typeof LibrarySafeAreaView>) {
  return <LibrarySafeAreaView cornerAdaptation={cornerAdaptation} {...props} />;
}

export function useSafeAreaInsets() {
  return useLibraryInsets({ cornerAdaptation });
}

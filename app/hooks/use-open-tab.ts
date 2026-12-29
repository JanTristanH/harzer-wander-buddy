import { useNavigation, useRouter, type Href } from 'expo-router';
import { useCallback } from 'react';
import { Platform } from 'react-native';

import { resetTo } from '@/lib/reset-navigation';

/**
 * Opens a tab from a page above the tabs. The tabs are the bottom of the stack: the app returns to them and
 * closes the pages above, because `push` and `replace` would add a second set of tabs that swipes back to a page.
 * In the browser the page stays in the history; with `replace` the tab takes its place there.
 */
export function useOpenTab() {
  const router = useRouter();
  const navigation = useNavigation();
  return useCallback((href: Href, { replace = false }: { replace?: boolean } = {}) => {
    if (Platform.OS === 'web') {
      if (replace) router.replace(href);
      else router.push(href);
    } else if (navigation.getState()?.routes.some((route) => route.name === '(tabs)')) {
      // One step, so a page with unsaved changes can hold all of it back.
      router.dismissTo(href);
    } else {
      // Opened by a link, without tabs underneath.
      resetTo(router, href);
    }
  }, [navigation, router]);
}

import { useNavigation, useRouter, type Href } from 'expo-router';
import { CommonActions } from 'expo-router/react-navigation';
import { useCallback } from 'react';
import { Platform } from 'react-native';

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
      return;
    }
    const state = navigation.getState();
    // The only page, such as the start of the app: the tabs take its place without an animation.
    if (replace && state?.routes.length === 1) {
      router.replace(href);
      return;
    }
    if (state && !state.routes.some((route) => route.name === '(tabs)')) {
      // A link opened the page without tabs. Adding them underneath removes nothing, so no page objects.
      navigation.dispatch(CommonActions.reset({
        ...state, index: state.index + 1, routes: [{ name: '(tabs)' }, ...state.routes],
      } as typeof state));
    }
    // One step, so a page with unsaved changes can hold all of it back.
    router.dismissTo(href);
  }, [navigation, router]);
}

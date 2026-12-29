import { useFocusEffect, type Href } from 'expo-router';
import { useCallback } from 'react';

import { useOpenTab } from '@/hooks/use-open-tab';

/** Like `<Redirect>`, for a tab: it never puts a second set of tabs on top of open pages. */
export function TabRedirect({ href }: { href: Href }) {
  const openTab = useOpenTab();
  useFocusEffect(useCallback(() => openTab(href, { replace: true }), [href, openTab]));
  return null;
}

import type { Href, useRouter } from 'expo-router';

/** Opens a screen without leaving the finished flow (onboarding, sign-in) underneath it. */
export function resetTo(router: Pick<ReturnType<typeof useRouter>, 'canDismiss' | 'dismissAll' | 'replace'>, href: Href) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(href);
}

import type { Tour } from './api';

export function normalizeUserId(value?: string | null) {
  return value?.trim().toLowerCase() || null;
}

export function getTourCreator(tour: Tour, normalizedCurrentUserId: string | null) {
  const userId = tour.createdBy?.trim();
  const own = Boolean(normalizedCurrentUserId && normalizeUserId(userId) === normalizedCurrentUserId);
  const name = tour.createdByName?.trim();
  // Cached tours can contain an old profile name or a login identifier.
  if (
    !name ||
    name.includes('@') ||
    name.toLowerCase() === normalizeUserId(userId) ||
    /^(?:\d+|[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(name)
  ) {
    return own
      ? { label: 'Du', name: 'Du', href: '/own-profile' }
      : { label: 'Unbekannt', name: 'Unbekannt' };
  }
  return {
    label: own ? `${name} (Du)` : name,
    name,
    href: own ? '/own-profile' : userId ? `/profile/${encodeURIComponent(userId)}` : undefined,
  };
}

export type TourCreator = ReturnType<typeof getTourCreator>;

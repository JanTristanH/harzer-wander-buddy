import type { Tour } from './api';

export function normalizeUserId(value?: string | null) {
  return value?.trim().toLowerCase() || null;
}

type OwnProfile = { name?: string; picture?: string } | null;

// Tours keep the name and picture from when they were loaded, and the server only adds approved
// pictures to them. Own tours therefore show the current profile.
export function getTourCreator(tour: Tour, normalizedCurrentUserId: string | null, ownProfile?: OwnProfile) {
  const userId = tour.createdBy?.trim();
  const own = Boolean(normalizedCurrentUserId && normalizeUserId(userId) === normalizedCurrentUserId);
  const profile = own ? ownProfile : null;
  const name = (profile?.name ?? tour.createdByName)?.trim();
  const picture = profile ? profile.picture || undefined : tour.createdByPicture;
  // Cached tours can contain an old profile name or a login identifier.
  if (
    !name ||
    name.includes('@') ||
    name.toLowerCase() === normalizeUserId(userId) ||
    /^(?:\d+|[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(name)
  ) {
    return own
      ? { label: 'Du', name: 'Du', picture, href: '/own-profile' }
      : { label: 'Unbekannt', name: 'Unbekannt', picture };
  }
  return {
    label: own ? `${name} (Du)` : name,
    name,
    picture,
    href: own ? '/own-profile' : userId ? `/profile/${encodeURIComponent(userId)}` : undefined,
  };
}

export type TourCreator = ReturnType<typeof getTourCreator>;

import type { Tour } from './api';

export function tourCreatorLabel(tour: Tour, isOwnTour: boolean) {
  const name = tour.createdByName?.trim();
  // Cached tours can contain an old profile name or a login identifier.
  if (
    !name ||
    name.includes('@') ||
    name.toLowerCase() === tour.createdBy?.trim().toLowerCase() ||
    /^(?:\d+|[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(name)
  ) {
    return isOwnTour ? 'Du' : 'Unbekannt';
  }
  return name;
}

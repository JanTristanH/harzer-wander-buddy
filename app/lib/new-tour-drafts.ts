// Tours created in this app session that the user has not finished yet.
// Kept in memory only, so a link or reload can never mark an existing tour for deletion.
const newTourDraftIds = new Set<string>();

export function markNewTourDraft(tourId: string) {
  newTourDraftIds.add(tourId);
}

export function isNewTourDraft(tourId: string | undefined) {
  return Boolean(tourId && newTourDraftIds.has(tourId));
}

export function clearNewTourDraft(tourId: string | undefined) {
  if (tourId) {
    newTourDraftIds.delete(tourId);
  }
}

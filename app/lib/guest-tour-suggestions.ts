import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QueryClient } from '@tanstack/react-query';

import type { TourSuggestions } from '@/lib/tour-suggestions';

// Signing in clears the query cache, so a guest's planned round is kept here
// until the new account adopts it. Like the onboarding draft it has no owner.
const storageKey = 'hwb-guest-tour-suggestions';
const lifetime = 24 * 60 * 60 * 1000;

export const tourSuggestionsKey = (userId?: string | null) =>
  ['tour-suggestions', userId ?? 'anonymous'] as const;

export async function saveGuestTourSuggestions(data: TourSuggestions) {
  await AsyncStorage.setItem(storageKey, JSON.stringify({ data, expiresAt: Date.now() + lifetime }));
}

export async function clearGuestTourSuggestions() {
  await AsyncStorage.removeItem(storageKey);
}

export async function readGuestTourSuggestions(): Promise<TourSuggestions | null> {
  const raw = await AsyncStorage.getItem(storageKey);
  if (!raw) return null;
  try {
    const { data, expiresAt } = JSON.parse(raw);
    if (typeof expiresAt !== 'number' || expiresAt <= Date.now()) return null;
    if (!data || typeof data.sessionId !== 'string' || !Array.isArray(data.results) || !data.results.length) return null;
    const resumeIndex = Number.isInteger(data.resumeIndex) && data.resumeIndex >= 0 && data.resumeIndex < data.results.length
      ? data.resumeIndex : 0;
    return { ...data, savedTourIds: {}, resumeIndex };
  } catch {
    return null;
  }
}

/** Remembers which proposal the guest wants to save after signing in. */
export async function rememberGuestTourSelection(index: number, suggestedName: string) {
  const data = await readGuestTourSuggestions();
  if (!data?.results[index]) return;
  data.results[index].suggestedName = suggestedName;
  await saveGuestTourSuggestions({ ...data, resumeIndex: index });
}

/** Moves a guest's planned round to the signed-in account so it can be saved there. */
export async function adoptGuestTourSuggestions(client: QueryClient, userId: string) {
  const data = await readGuestTourSuggestions();
  await clearGuestTourSuggestions();
  if (!data) return false;
  client.setQueryData(tourSuggestionsKey(userId), data);
  return true;
}

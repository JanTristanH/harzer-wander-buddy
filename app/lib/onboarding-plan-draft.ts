import AsyncStorage from '@react-native-async-storage/async-storage';

import { parseHikingStyle, type HikingStyle } from '@/lib/onboarding-plan';

type OnboardingDraft = { variant: 'a' | 'b'; style: HikingStyle | null };
const draftKey = 'hwb-onboarding-plan-draft';
const draftLifetime = 24 * 60 * 60 * 1000;

// Guest drafts have no owner so they survive the sign-in handoff. Drafts saved
// while signed in belong to that account and are never resumed by another one.
export async function saveOnboardingPlanDraft(draft: OnboardingDraft, ownerId?: string | null) {
  await AsyncStorage.setItem(draftKey, JSON.stringify({
    ...draft, ...(ownerId ? { ownerId } : {}), expiresAt: Date.now() + draftLifetime,
  }));
}

export async function clearOnboardingPlanDraft() {
  await AsyncStorage.removeItem(draftKey);
}

export async function readOnboardingPlanDraft(ownerId?: string | null): Promise<OnboardingDraft | null> {
  const raw = await AsyncStorage.getItem(draftKey);
  if (!raw) return null;
  let draft;
  try {
    draft = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    !draft ||
    (draft.variant !== 'a' && draft.variant !== 'b') ||
    typeof draft.expiresAt !== 'number' ||
    draft.expiresAt <= Date.now() ||
    (draft.style !== null && !parseHikingStyle(draft.style)) ||
    (typeof draft.ownerId === 'string' && draft.ownerId !== ownerId)
  ) return null;
  return { variant: draft.variant, style: draft.style };
}

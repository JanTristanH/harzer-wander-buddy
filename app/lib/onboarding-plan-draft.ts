import AsyncStorage from '@react-native-async-storage/async-storage';

import { parseHikingStyle, type HikingStyle } from '@/lib/onboarding-plan';

type OnboardingDraft = { variant: 'a' | 'b'; style: HikingStyle | null };
const draftKey = 'hwb-onboarding-plan-draft';
const draftLifetime = 24 * 60 * 60 * 1000;

export async function saveOnboardingPlanDraft(draft: OnboardingDraft) {
  await AsyncStorage.setItem(draftKey, JSON.stringify({ ...draft, expiresAt: Date.now() + draftLifetime }));
}

export async function clearOnboardingPlanDraft() {
  await AsyncStorage.removeItem(draftKey);
}

export async function readOnboardingPlanDraft(): Promise<OnboardingDraft | null> {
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
    (draft.style !== null && !parseHikingStyle(draft.style))
  ) return null;
  return { variant: draft.variant, style: draft.style };
}

import { readOnboardingPlanDraft, saveOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';

test('guest drafts can be resumed by whoever signs in next', async () => {
  await saveOnboardingPlanDraft({ variant: 'b', style: 'break' });
  expect(await readOnboardingPlanDraft('account-a')).toEqual({ variant: 'b', style: 'break' });
});

test('a signed-in draft is only resumed by its own account', async () => {
  await saveOnboardingPlanDraft({ variant: 'a', style: 'collect' }, 'account-a');
  expect(await readOnboardingPlanDraft('account-a')).toEqual({ variant: 'a', style: 'collect' });
  expect(await readOnboardingPlanDraft('account-b')).toBeNull();
  expect(await readOnboardingPlanDraft()).toBeNull();
});

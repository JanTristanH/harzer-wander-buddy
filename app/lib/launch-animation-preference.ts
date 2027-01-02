import { createStoredChoice } from '@/lib/stored-choice';

type LaunchAnimationChoice = 'play' | 'skip';

const isChoice = (value: string): value is LaunchAnimationChoice => value === 'play' || value === 'skip';

/** Kept on this device only, like the design. */
const preference = createStoredChoice<LaunchAnimationChoice>('@hwb:launch-animation', isChoice, () => 'play', 'play');

/** Resolves once the stored choice is known; never rejects. */
export const loadLaunchAnimationPreference = preference.load;
export const setSkipsLaunchAnimation = (skips: boolean) => preference.set(skips ? 'skip' : 'play');
export const useSkipsLaunchAnimation = () => preference.useChoice() === 'skip';

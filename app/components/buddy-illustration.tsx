import { Image, type ImageProps } from 'expo-image';

import { useReduceMotion } from '@/hooks/use-reduce-motion';
import { useRefocusCount } from '@/hooks/use-refocus-count';

/** Every animation starts and ends on its poster. */
export const buddyIllustrations = {
  telescope: {
    poster: require('@/assets/images/buddy/telescope.png'),
    animation: require('@/assets/images/buddy/telescope-animation.webp'),
  },
  waitingOnBench: {
    poster: require('@/assets/images/buddy/waitingOnBench.png'),
    animation: require('@/assets/images/buddy/waitingOnBench-animation.webp'),
  },
  emptyNotebook: {
    poster: require('@/assets/images/buddy/emptyNotebook.png'),
    animation: require('@/assets/images/buddy/emptyNotebook-animation.webp'),
  },
  checkingEmptyMail: {
    poster: require('@/assets/images/buddy/checkingEmptyMail.png'),
    animation: require('@/assets/images/buddy/checkingEmptyMail-animation.webp'),
  },
  onBenchWithLetter: {
    poster: require('@/assets/images/buddy/onBenchWithLetter.png'),
    animation: require('@/assets/images/buddy/onBenchWithLetter-animation.webp'),
  },
};

export type BuddyPose = keyof typeof buddyIllustrations;

export function BuddyIllustration({ pose, style }: { pose: BuddyPose; style: ImageProps['style'] }) {
  const reduced = useReduceMotion();
  // Remount on every return to the screen so the one-shot animation plays again.
  const refocusCount = useRefocusCount();
  const { poster, animation } = buddyIllustrations[pose];
  return (
    <Image
      key={reduced ? pose : `${pose}-${refocusCount}`}
      accessible={false}
      contentFit="contain"
      source={reduced ? poster : animation}
      style={style}
    />
  );
}

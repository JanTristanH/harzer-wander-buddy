import { Image, type ImageProps } from 'expo-image';

import { useReduceMotion } from '@/hooks/use-reduce-motion';

const illustrations = {
  telescope: {
    poster: require('@/assets/images/buddy/telescope.png'),
    animation: require('@/assets/images/buddy/telescope.webp'),
  },
  waitingOnBench: {
    poster: require('@/assets/images/buddy/waitingOnBench.png'),
    animation: require('@/assets/images/buddy/waitingOnBench.webp'),
  },
  emptyNotebook: {
    poster: require('@/assets/images/buddy/emptyNotebook.png'),
    animation: require('@/assets/images/buddy/emptyNotebook.webp'),
  },
  checkingEmptyMail: {
    poster: require('@/assets/images/buddy/checkingEmptyMail.png'),
    animation: require('@/assets/images/buddy/checkingEmptyMail.webp'),
  },
  onBenchWithLetter: {
    poster: require('@/assets/images/buddy/onBenchWithLetter.png'),
    animation: require('@/assets/images/buddy/onBenchWithLetter.webp'),
  },
};

export type BuddyPose = keyof typeof illustrations;

export function BuddyIllustration({ pose, style }: { pose: BuddyPose; style: ImageProps['style'] }) {
  const reduced = useReduceMotion();
  const { poster, animation } = illustrations[pose];
  return (
    <Image
      key={pose}
      accessible={false}
      contentFit="contain"
      source={reduced ? poster : animation}
      style={style}
    />
  );
}

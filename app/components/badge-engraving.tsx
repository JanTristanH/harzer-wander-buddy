import Feather from '@expo/vector-icons/Feather';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { BadgeEntry } from '@/lib/badge-types';

const motifs: Record<string, string> = {
  bronze: 'M16 3 8 14h4L5 24h9v5h4v-5h9l-7-10h4Z',
  silver: 'M1 26 12 7l5 9 5-7 9 17ZM8 18l4-3 4 3-4-7Z',
  gold: 'M1 26 10 12l3 5 6-13 12 22ZM14 19l5-4 5 4-5-10ZM4 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  king: 'M2 8l8 7 6-11 6 11 8-7-4 14H6ZM6 24h20v3H6ZM16 14l-2 3 2 3 2-3Z',
  emperor: 'M15 1h2v3h3v2h-3v3c13-6 16 6 9 13H6C-1 15 2 3 15 9V6h-3V4h3ZM14 12C3 6 4 17 10 19h4ZM18 12v7h4c6-2 7-13-4-7ZM6 24h20v4H6Z',
  prince: 'M16 2l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z',
  backpack: 'M11 7a5 5 0 0 1 10 0q6 1 6 9v12H5V16q0-8 6-9ZM14 7h4a2 2 0 0 0-4 0ZM9 17v8h14v-8ZM11 19h10v4H11Z',
  steiger: 'M3 9Q13 1 25 7l4 6-8-2L10 29l-4-3 11-16Z',
  shoe: 'M4 5h11l1 9 6 4q8 0 8 6H3ZM3 26h27v3H3ZM10 10v2h5v-2ZM11 14v2h5v-2Z',
  goethe: 'M2 6q7-2 13 2v19q-6-4-13-2ZM30 6q-7-2-13 2v19q6-4 13-2Z',
  witch: 'M7 21l8-16 10-2-6 5 6 13ZM2 23q14-3 28 0v3q-14 3-28 0Z',
  border: 'M14 2h4v3h-4ZM3 6h24l4 4-4 4H3ZM29 16H5l-4 4 4 4h24ZM14 25h4v5h-4Z',
};

export function BadgeEngraving({ frame, icon, size, ink, fill }: {
  frame: string;
  icon?: BadgeEntry['icon'];
  size: number;
  ink: string;
  fill: string;
}) {
  const motif = motifs[frame];
  return (
    <LinearGradient
      colors={[ink, fill, '#fffdf3', fill, ink]}
      locations={[0, 0.22, 0.42, 0.68, 1]}
      start={{ x: 0.15, y: 0 }}
      end={{ x: 0.85, y: 1 }}
      style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
    >
      {motif ? (
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <Path d={motif} fill="#fffdf3" fillRule="evenodd" translateY={1} />
          <Path d={motif} fill={ink} fillRule="evenodd" />
        </Svg>
      ) : <Feather name={icon || 'feather'} size={size} color={ink} />}
    </LinearGradient>
  );
}

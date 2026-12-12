export const hikingStyles = {
  break: {
    title: 'Kurze Auszeit',
    description: 'Eine kleine Runde für zwischendurch',
    icon: 'coffee',
    minutes: 60,
    minStamps: 1,
  },
  collect: {
    title: 'Stempeljagd',
    description: 'Mehrere Stempel auf einer Runde',
    icon: 'award',
    minutes: 120,
    minStamps: 2,
  },
  explore: {
    title: 'Lange Runde',
    description: 'Mehr Zeit für den Weg und neue Ecken',
    icon: 'compass',
    minutes: 180,
    minStamps: 1,
  },
} as const;

export type HikingStyle = keyof typeof hikingStyles;
export type HikingStyleSelection = HikingStyle | 'none';
export const hikingStyleIds: readonly HikingStyle[] = ['break', 'collect', 'explore'];

export function parseHikingStyle(value: unknown): HikingStyle | null {
  return hikingStyleIds.find((id) => id === value) ?? null;
}

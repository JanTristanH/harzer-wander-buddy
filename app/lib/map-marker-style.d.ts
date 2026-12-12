export const geometry: {
  width: number;
  height: number;
  outputWidth: number;
  outputHeight: number;
  pinPath: string;
  badgeY: number;
  labelY: number;
  starPath: string;
  badgeWidth: number;
  badgeHeight: number;
  fontSize: number;
  textColor: string;
  colors: Record<'open-stamp' | 'visited-stamp' | 'group-open-stamp' | 'group-partial-stamp' | 'parking', string>;
};
export function resolveMapMarkerLabelStyle(label: string): { fontSize: number };

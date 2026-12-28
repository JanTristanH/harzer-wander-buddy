export type PinType = 'regular' | 'special' | 'parking';

export const geometry: {
  width: number;
  height: number;
  selectedWidth: number;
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
  /** Edge around the selected pin on a light or dark map. */
  outlineColors: Record<'light' | 'dark', string>;
  colors: Record<'open-stamp' | 'visited-stamp' | 'group-open-stamp' | 'group-partial-stamp' | 'parking', string>;
};
export function resolveMapMarkerLabelStyle(label: string): { fontSize: number; badgeWidth: number };
export function markerHeight(width: number): number;

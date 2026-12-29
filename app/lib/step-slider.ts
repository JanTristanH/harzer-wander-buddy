function range(from: number, to: number, step: number) {
  return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, index) => from + index * step);
}

/** Fine steps where rounds usually end, coarse ones up to the limit of 200 km. */
export const DISTANCE_STEPS_KM: readonly number[] = [
  ...range(0.5, 5, 0.5), ...range(6, 30, 1), ...range(35, 60, 5), ...range(70, 200, 10),
];
export const STAMP_STEPS: readonly number[] = range(1, 20, 1);

export const formatDistanceStep = (km: number) => `${String(km).replace('.', ',')} km`;
export const formatStampStep = (count: number) => `mindestens ${count}`;

export type StepSliderProps = {
  label: string;
  value: number;
  /** Ascending; the thumb rests on these values only. */
  values: readonly number[];
  format: (value: number) => string;
  onChange: (value: number) => void;
  testID?: string;
};

export const SLIDER_THUMB = 28;
export const SLIDER_HEIGHT = 48;

export function nearestStepIndex(values: readonly number[], value: number) {
  return values.reduce((best, step, index) =>
    Math.abs(step - value) < Math.abs(values[best] - value) ? index : best, 0);
}

/** Position of the thumb from 0 to 1, with its centre under the finger. */
export function sliderPosition(x: number, width: number) {
  'worklet';
  const travel = width - SLIDER_THUMB;
  return travel > 0 ? Math.max(0, Math.min(1, (x - SLIDER_THUMB / 2) / travel)) : 0;
}

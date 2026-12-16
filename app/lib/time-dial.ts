export const TIME_DIAL_MIN = 15;
export const TIME_DIAL_MAX = 720;
// A short highlight follows the leading edge, even after the first full turn.
export const dialTrail = Array.from({ length: 31 }, (_, i) => {
  const angle = ((i - 30) * Math.PI) / 180;
  return {
    x: 107 + 97 * Math.sin(angle),
    y: 107 - 97 * Math.cos(angle),
    color: `rgb(${30 + i * 2}, ${86 + i * 3}, ${61 + i * 2})`,
  };
});
export function clampDialMinutes(minutes: number) {
  "worklet";
  return Math.max(TIME_DIAL_MIN, Math.min(TIME_DIAL_MAX, minutes));
}
export function snapDialMinutes(minutes: number) {
  "worklet";
  return clampDialMinutes(Math.round(minutes));
}
/** Small signed delta across twelve o'clock, supporting repeated rotations. */
export function dialAngleDelta(previous: number, next: number) {
  "worklet";
  return ((next - previous + 540) % 360) - 180;
}
export function dialMinutesLabel(minutes: number) {
  const hours = Math.floor(minutes / 60),
    rest = minutes % 60;
  return `${hours ? `${hours} Std.` : ""}${hours && rest ? " " : ""}${rest ? `${rest} Min.` : ""}`;
}

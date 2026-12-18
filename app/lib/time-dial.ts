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
/** Pick the closest valid turn at the touched angle, keeping fractional minutes. */
export function dialStartMinutes(current: number, angle: number) {
  "worklet";
  const offset = angle / 6;
  const turn = Math.round((current - offset) / 60);
  const first = Math.ceil((TIME_DIAL_MIN - offset) / 60);
  const last = Math.floor((TIME_DIAL_MAX - offset) / 60);
  return offset + 60 * Math.min(last, Math.max(first, turn));
}
// Crossing the label interrupts rotation. Re-anchor on the next ring sample.
export function dialAngle(x: number, y: number) {
  "worklet";
  return Math.hypot(x, y) < 65 ? null : (Math.atan2(x, -y) * 180) / Math.PI;
}

/** Small signed delta across twelve o'clock, supporting repeated rotations. */
export function dialAngleDelta(previous: number | null, next: number | null) {
  "worklet";
  if (previous === null || next === null) return 0;
  const delta = ((next - previous + 540) % 360) - 180;
  // Sparse events can skip the centre entirely on a straight swipe.
  return Math.abs(delta) > 120 ? 0 : delta;
}
export function dialMinutesLabel(minutes: number) {
  const hours = Math.floor(minutes / 60),
    rest = minutes % 60;
  return `${hours ? `${hours} Std.` : ""}${hours && rest ? " " : ""}${rest ? `${rest} Min.` : ""}`;
}

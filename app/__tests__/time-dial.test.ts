import {
  dialAngle,
  dialStartMinutes,
  dialAngleDelta,
  dialFollowMinutes,
  dialHapticDue,
  snapDialMinutes,
  dialMinutesLabel,
} from "@/lib/time-dial";
test("unwraps the noon seam in either direction for repeated turns", () => {
  expect(dialAngleDelta(355, 5)).toBe(10);
  expect(dialAngleDelta(5, 355)).toBe(-10);
  expect(
    [0, 90, 180, 270, 0]
      .slice(1)
      .reduce(
        (minutes, angle, index) =>
          minutes + dialAngleDelta([0, 90, 180, 270][index], angle) / 6,
        120,
      ),
  ).toBe(180);
});
test("rounds to the nearest minute, enforces planner bounds and labels mixed durations", () => {
  expect(snapDialMinutes(1)).toBe(15);
  expect(snapDialMinutes(999)).toBe(720);
  expect(snapDialMinutes(92.4)).toBe(92);
  expect(snapDialMinutes(92.5)).toBe(93);
  expect(dialMinutesLabel(90)).toBe("1 Std. 30 Min.");
});

test("crossing the centre preserves time and rotation resumes at the new edge", () => {
  const top = dialAngle(0, -97);
  const centre = dialAngle(2, 1);
  const bottom = dialAngle(0, 97);
  expect(dialAngleDelta(top, centre)).toBe(0);
  expect(dialAngleDelta(centre, bottom)).toBe(0);
  expect(dialAngleDelta(top, bottom)).toBe(0);
  expect(dialAngleDelta(bottom, dialAngle(-97, 0))).toBe(90);
});

test.each([
  [120, 90, 135],
  [120, -90, 105],
  [120, 180, 150],
  [120, -180, 150],
  [59, 0, 60],
  [15, -6, 15],
  [15, 60, 15],
  [30, 30, 15],
  [720, 6, 720],
  [710, 60, 720],
  [720, -6, 719],
  [120, 3, 120.5],
])("clamps after choosing the nearest turn from %i at %i degrees", (current, angle, expected) => {
  expect(dialStartMinutes(current, angle)).toBe(expected);
});

test("after crossing the centre the dial follows the finger instead of a stale offset", () => {
  const top = dialAngle(0, -97);
  const bottom = dialAngle(0, 97);
  const left = dialAngle(-97, 0);
  // 2 h at 12 o'clock: the finger leaves through the label to 9 o'clock.
  expect(dialFollowMinutes(120, top, null)).toBe(120);
  expect(dialFollowMinutes(120, null, left)).toBe(105);
  // A sparse straight swipe still lands on the finger, on the nearest turn.
  expect(dialFollowMinutes(120, top, bottom)).toBe(150);
  // Regular movement stays relative and keeps the planner limits.
  expect(dialFollowMinutes(120, 0, 30)).toBe(125);
  expect(dialFollowMinutes(720, 0, 30)).toBe(720);
  expect(dialFollowMinutes(15, null, dialAngle(97, 0))).toBe(15);
});

test("haptics tick every minute when slow and keep five-minute marks when fast", () => {
  expect(dialHapticDue(61, 120)).toBe(true);
  expect(dialHapticDue(61, 20)).toBe(false);
  expect(dialHapticDue(65, 40)).toBe(true);
  expect(dialHapticDue(65, 10)).toBe(false);
});

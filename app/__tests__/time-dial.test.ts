import {
  dialAngle,
  dialAngleDelta,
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

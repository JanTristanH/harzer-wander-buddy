import { stepLabelsFit } from "@/lib/planner-stepper";
import {
  DISTANCE_STEPS_KM,
  formatDistanceStep,
  nearestStepIndex,
  sliderPosition,
  STAMP_STEPS,
} from "@/lib/step-slider";

test("covers the allowed ranges and the defaults", () => {
  expect(DISTANCE_STEPS_KM[0]).toBeGreaterThan(0);
  expect(DISTANCE_STEPS_KM.at(-1)).toBe(200);
  expect(DISTANCE_STEPS_KM).toContain(20);
  expect([...DISTANCE_STEPS_KM].sort((a, b) => a - b)).toEqual(DISTANCE_STEPS_KM);
  expect(new Set(DISTANCE_STEPS_KM).size).toBe(DISTANCE_STEPS_KM.length);
  expect([STAMP_STEPS[0], STAMP_STEPS.at(-1)]).toEqual([1, 20]);
  expect(formatDistanceStep(2.5)).toBe("2,5 km");
});

test("rests on the nearest step", () => {
  expect(DISTANCE_STEPS_KM[nearestStepIndex(DISTANCE_STEPS_KM, 12.4)]).toBe(12);
  expect(DISTANCE_STEPS_KM[nearestStepIndex(DISTANCE_STEPS_KM, 500)]).toBe(200);
});

test("keeps the thumb inside the track", () => {
  expect(sliderPosition(-20, 300)).toBe(0);
  expect(sliderPosition(150, 300)).toBe(0.5);
  expect(sliderPosition(400, 300)).toBe(1);
  // Not measured yet.
  expect(sliderPosition(50, 0)).toBe(0);
});

test("five step labels need a regular phone at normal font size", () => {
  const labels = ["Start", "Zeit", "Optionen", "Für wen", "Vorschläge"];
  expect(stepLabelsFit(labels, 375, 1)).toBe(true);
  expect(stepLabelsFit(labels, 320, 1)).toBe(false);
  expect(stepLabelsFit(labels, 402, 1.5)).toBe(false);
});

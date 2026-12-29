const STEPPER_MAX_WIDTH = 720;
export const STEPPER_PADDING = 20;
export const CONNECTOR_FLEX = 0.35;
export const CONNECTOR_OVERLAP = 12;
export const STEP_LABEL_SIZE = 12;
// Average width of a bold letter relative to the font size, rounded up.
const LETTER_WIDTH = 0.53;

/** Whether every step label fits below its dot without breaking inside a word. */
export function stepLabelsFit(labels: readonly string[], width: number, fontScale: number) {
  const connectors = labels.length - 1;
  const available = Math.min(width, STEPPER_MAX_WIDTH) - 2 * STEPPER_PADDING + connectors * 2 * CONNECTOR_OVERLAP;
  const stepWidth = available / (labels.length + connectors * CONNECTOR_FLEX);
  const longestWord = Math.max(...labels.flatMap((label) => label.split(' ')).map((word) => word.length));
  return longestWord * STEP_LABEL_SIZE * LETTER_WIDTH * fontScale <= stepWidth;
}

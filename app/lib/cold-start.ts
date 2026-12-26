let coldStart = true;

/** True until the launch picture has made way for the first screen, once per process. */
export const isColdStart = () => coldStart;
export function endColdStart() {
  coldStart = false;
}

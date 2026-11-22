/**
 * How the eagle carries itself on the ground. Angles are degrees of body tilt above the horizontal:
 * 0 is a body held level, 90 an upright column. A perched bird stands steep; a bird that walks or runs is much flatter.
 */
export interface EaglePosture {
  /** Body tilt while standing still. */
  readonly standPitchDeg: number;
  /** Body tilt while walking. */
  readonly walkPitchDeg: number;
  /** Body tilt while running (the wings are open then). */
  readonly runPitchDeg: number;
  /** How far each leg is spread out to the side, so the stance is not a single line. */
  readonly stanceSplayDeg: number;
}

export const DEFAULT_EAGLE_POSTURE: EaglePosture = Object.freeze({
  standPitchDeg: 30,
  walkPitchDeg: 28,
  runPitchDeg: 16,
  stanceSplayDeg: 6,
});

/** Fills the numbers that are missing with the defaults. */
export function resolveEaglePosture(partial: Partial<EaglePosture> | undefined): EaglePosture {
  return { ...DEFAULT_EAGLE_POSTURE, ...(partial ?? {}) };
}

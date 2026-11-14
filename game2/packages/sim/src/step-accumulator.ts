export interface StepPlan {
  /** Whole fixed steps to run for this frame. */
  readonly steps: number;
  /** Fraction of a step left over, in [0, 1). Used to interpolate the drawn position. */
  readonly alpha: number;
}

export interface StepAccumulator {
  advance(frameSeconds: number): StepPlan;
}

/** Tolerance that absorbs floating point error when a frame time is an exact multiple of the step. */
const EPSILON_SECONDS = 1e-9;

/** Turns variable frame times into whole fixed steps. Excess beyond `maxStepsPerFrame` is discarded. */
export function createStepAccumulator(stepSeconds: number, maxStepsPerFrame: number): StepAccumulator {
  if (!Number.isFinite(stepSeconds) || stepSeconds <= 0) throw new RangeError('stepSeconds must be a positive number');
  if (!Number.isInteger(maxStepsPerFrame) || maxStepsPerFrame < 1) {
    throw new RangeError('maxStepsPerFrame must be an integer of at least 1');
  }
  let carried = 0;
  return {
    advance(frameSeconds: number): StepPlan {
      if (!Number.isFinite(frameSeconds) || frameSeconds < 0) {
        throw new RangeError('frameSeconds must be a finite number of at least 0');
      }
      carried += frameSeconds;
      let steps = Math.floor((carried + EPSILON_SECONDS) / stepSeconds);
      if (steps > maxStepsPerFrame) {
        steps = maxStepsPerFrame;
        carried = 0;
      } else {
        carried = Math.max(0, carried - steps * stepSeconds);
      }
      return { steps, alpha: Math.min(carried / stepSeconds, 1 - Number.EPSILON) };
    },
  };
}

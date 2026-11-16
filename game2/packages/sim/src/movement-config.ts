import { err, ok } from '@game2/contracts';
import type { MovementConfig, Result } from '@game2/contracts';
import { z } from 'zod';

/** The only home of the movement defaults. Task 2 (spike) tunes slope, step and snap values on the real terrain. */
export const DEFAULT_MOVEMENT_CONFIG: MovementConfig = Object.freeze({
  fixedStepHz: 60,
  moveSpeed: 5,
  sprintSpeed: 8.5,
  aimSpeed: 2.75,
  groundAcceleration: 50,
  airAcceleration: 15,
  gravity: 22,
  jumpHeight: 1.25,
  terminalFallSpeed: 50,
  capsuleRadius: 0.35,
  capsuleHeight: 1.76,
  maxSlopeClimbAngleDeg: 50,
  minSlopeSlideAngleDeg: 55,
  maxStepHeight: 0.35,
  minStepWidth: 0.2,
  snapToGroundDistance: 0.3,
  killMargin: 10,
  maxStepsPerFrame: 5,
});

export interface ConfigError {
  readonly key: string;
  readonly message: string;
}

const positive = (max: number) => z.number().positive().max(max);
const nonNegative = (max: number) => z.number().min(0).max(max);
const angle = z.number().min(0).max(89);

const schema = z
  .strictObject({
    fixedStepHz: z.number().int().min(10).max(240),
    moveSpeed: positive(50),
    sprintSpeed: positive(80),
    aimSpeed: positive(50),
    groundAcceleration: positive(1000),
    airAcceleration: nonNegative(1000),
    gravity: positive(200),
    jumpHeight: positive(20),
    terminalFallSpeed: positive(500),
    capsuleRadius: positive(2),
    capsuleHeight: positive(5),
    maxSlopeClimbAngleDeg: angle,
    minSlopeSlideAngleDeg: angle,
    maxStepHeight: nonNegative(2),
    minStepWidth: nonNegative(2),
    snapToGroundDistance: nonNegative(2),
    killMargin: positive(1000),
    maxStepsPerFrame: z.number().int().min(1).max(30),
  })
  .refine((c) => c.capsuleHeight > 2 * c.capsuleRadius, {
    path: ['capsuleHeight'],
    message: 'capsuleHeight must be greater than twice capsuleRadius',
  })
  .refine((c) => c.sprintSpeed >= c.moveSpeed, {
    path: ['sprintSpeed'],
    message: 'sprintSpeed must be at least moveSpeed',
  })
  .refine((c) => c.aimSpeed <= c.moveSpeed, {
    path: ['aimSpeed'],
    message: 'aimSpeed must be at most moveSpeed',
  });

/** Validates a complete config. Errors name the offending key. */
export function validateMovementConfig(raw: unknown): Result<MovementConfig, readonly ConfigError[]> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return ok(Object.freeze({ ...parsed.data }));
  return err(
    parsed.error.issues.map((issue) => ({
      key: issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)',
      message: issue.message,
    })),
  );
}

/** Merges optional overrides over the defaults and validates the result. */
export function resolveMovementConfig(overrides: unknown): Result<MovementConfig, readonly ConfigError[]> {
  if (overrides === undefined || overrides === null) return validateMovementConfig({ ...DEFAULT_MOVEMENT_CONFIG });
  if (typeof overrides !== 'object' || Array.isArray(overrides)) {
    return err([{ key: '(root)', message: 'overrides must be an object' }]);
  }
  return validateMovementConfig({ ...DEFAULT_MOVEMENT_CONFIG, ...(overrides as Record<string, unknown>) });
}

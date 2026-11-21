import type { PhysicsWorld, RayHit, Vec3 } from '@game2/contracts';
import type { FormSpec } from './form-spec.js';

export interface JumpLaunch {
  /** Speed along the heading at take-off (m/s). */
  readonly forwardSpeed: number;
  /** Upward speed at take-off (m/s). */
  readonly upSpeed: number;
}

/**
 * The take-off of a jump charged to `charge` (0 a tap, 1 full). Distance grows faster than height: the forward speed and
 * the height both move from the plain jump to the form's maximum, and the time in the air grows with the square root of the height.
 */
export function chargedLaunch(spec: FormSpec, charge: number): JumpLaunch {
  const ground = spec.ground;
  const plainForward = spec.jumpForwardSpeed ?? 0;
  const c = spec.jumpCharge;
  const t = c === undefined ? 0 : Math.max(0, Math.min(1, charge));
  const height = ground.jumpHeight + ((c?.maxJumpHeight ?? ground.jumpHeight) - ground.jumpHeight) * t;
  return {
    forwardSpeed: plainForward + ((c?.maxForwardSpeed ?? plainForward) - plainForward) * t,
    upSpeed: Math.sqrt(2 * ground.gravity * height),
  };
}

/**
 * How far a jump charged to `charge` carries on flat ground with no key held: up and down at `gravity` while the air
 * control slows it at `airAcceleration`. The aim uses it to move the landing at a steady speed.
 */
export function flatJumpDistance(spec: FormSpec, charge: number): number {
  const { forwardSpeed, upSpeed } = chargedLaunch(spec, charge);
  const slow = spec.ground.airAcceleration;
  const seconds = Math.min((2 * upSpeed) / spec.ground.gravity, slow > 0 ? forwardSpeed / slow : Infinity);
  return forwardSpeed * seconds - 0.5 * slow * seconds * seconds;
}

/** Where a predicted arc meets the world, and how many seconds from now. */
export interface PredictedLanding extends RayHit {
  readonly seconds: number;
}

/** Steps of the predicted arc, per second. */
const PREDICT_HZ = 30;
const PREDICT_MAX_SECONDS = 6;

/**
 * Where a body leaving `feet` at `velocity` under `gravity` first meets the world, following its arc in short straight
 * pieces. With no key held the air control slows the body at `airAcceleration`, as the player simulation does.
 * Null when it meets nothing within six seconds (off the map).
 * shortcut: assumes no movement key in the air and ignores the capsule's width, so steering moves the real landing; the view recomputes it every frame.
 */
export function predictLanding(world: Pick<PhysicsWorld, 'raycast'>, feet: Vec3, velocity: Vec3, gravity: number, airAcceleration = 0): PredictedLanding | null {
  const dt = 1 / PREDICT_HZ;
  // Just above the feet, so the ground under them does not count as the landing.
  let x = feet.x;
  let y = feet.y + 0.05;
  let z = feet.z;
  let vx = velocity.x;
  let vy = velocity.y;
  let vz = velocity.z;
  for (let i = 0; i < PREDICT_HZ * PREDICT_MAX_SECONDS; i += 1) {
    const speed = Math.hypot(vx, vz);
    const slowed = speed > 0 ? Math.max(0, speed - airAcceleration * dt) / speed : 0;
    vx *= slowed;
    vz *= slowed;
    const dx = vx * dt;
    const dy = vy * dt - 0.5 * gravity * dt * dt;
    const dz = vz * dt;
    vy -= gravity * dt;
    const length = Math.hypot(dx, dy, dz);
    if (length > 0) {
      const hit = world.raycast({ x, y, z }, { x: dx / length, y: dy / length, z: dz / length }, length);
      if (hit !== null) return { ...hit, seconds: (i + hit.distance / length) * dt };
    }
    x += dx;
    y += dy;
    z += dz;
  }
  return null;
}

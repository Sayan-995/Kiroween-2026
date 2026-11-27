import type { PhysicsWorld, RayHit, Vec3 } from '@game2/contracts';
import type { FormSpec } from './form-spec.js';

export interface JumpLaunch {
  /** Speed along the heading at take-off (m/s). */
  readonly forwardSpeed: number;
  /** Upward speed at take-off (m/s). */
  readonly upSpeed: number;
}

/**
 * The take-off of a leap charged to `charge` (0 the nearest, 1 the farthest). Distance grows faster than height: the
 * forward speed and the height both move from the leap's minimum to its maximum, and the time in the air grows with the
 * square root of the height. A form without a charged jump gets its plain jump.
 */
export function chargedLaunch(spec: FormSpec, charge: number): JumpLaunch {
  const ground = spec.ground;
  const c = spec.jumpCharge;
  if (c === undefined) return { forwardSpeed: spec.jumpForwardSpeed ?? 0, upSpeed: Math.sqrt(2 * ground.gravity * ground.jumpHeight) };
  const t = Math.max(0, Math.min(1, charge));
  const height = c.minJumpHeight + (c.maxJumpHeight - c.minJumpHeight) * t;
  return {
    forwardSpeed: c.minForwardSpeed + (c.maxForwardSpeed - c.minForwardSpeed) * t,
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

/** The charge whose jump carries `metres` on flat ground, between the plain jump (0) and the farthest (1). */
export function chargeForDistance(spec: FormSpec, metres: number): number {
  // The distance grows with the charge, so halving the range finds it; 20 halvings are finer than a millimetre.
  let low = 0;
  let high = 1;
  for (let i = 0; i < 20; i += 1) {
    const middle = (low + high) / 2;
    if (flatJumpDistance(spec, middle) < metres) low = middle;
    else high = middle;
  }
  return metres <= flatJumpDistance(spec, 0) ? 0 : metres >= flatJumpDistance(spec, 1) ? 1 : (low + high) / 2;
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

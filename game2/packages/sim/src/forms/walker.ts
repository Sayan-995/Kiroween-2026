import type { InputFrame, PlayerState, Vec3 } from '@game2/contracts';
import { createPlayerSim } from '../player-sim.js';
import type { Locomotion, LocomotionDeps } from './locomotion.js';
import { directionOf } from './vec.js';

/** How fast an animal turns to face where it walks, in degrees per second, unless its form sets `turnRateDegPerSec`. */
const WALK_TURN_RATE_DEG = 540;
/** Horizontal speed above which the body counts as walking. */
const WALK_SPEED = 0.15;
/** Above this share of the walking speed the body counts as running (it is sprinting). */
const RUN_SHARE = 1.2;

function angleTo(current: number, target: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function turnToward(current: number, target: number, maxStep: number): number {
  return current + Math.max(-maxStep, Math.min(maxStep, angleTo(current, target)));
}

/** Heading the movement keys ask for, as `player-sim.ts` reads them; undefined when no key is held. */
function wishYaw(input: InputFrame): number | undefined {
  if (input.moveX === 0 && input.moveZ === 0) return undefined;
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  return Math.atan2(-(cos * input.moveX - sin * input.moveZ), -(-sin * input.moveX - cos * input.moveZ));
}

/**
 * Ground movement with the standard player simulation and the capsule of the form.
 * The soldier faces where it aims. An animal (`turnsToMove`) faces where it walks and keeps its heading when it stands.
 * With `turnInPlaceAboveDeg` a standing animal turns on the spot before it walks off in a new direction, and with
 * `jumpForwardSpeed` its jump carries it forward. With `jumpWindupSeconds` it crouches before
 * a jump, and with `jumpLandSeconds` it stays put after landing from one.
 */
export function createWalker(deps: LocomotionDeps): Locomotion {
  const { spec } = deps;
  const sim = createPlayerSim({ world: deps.world, config: spec.ground, spawn: deps.spawn, bounds: deps.bounds });
  const maxTurn = (((spec.turnRateDegPerSec ?? WALK_TURN_RATE_DEG) * Math.PI) / 180) / spec.ground.fixedStepHz;
  const turnFirst = spec.turnInPlaceAboveDeg === undefined ? undefined : (spec.turnInPlaceAboveDeg * Math.PI) / 180;
  const jumpForward = spec.jumpForwardSpeed ?? 0;
  const landTicks = Math.round((spec.jumpLandSeconds ?? 0) * spec.ground.fixedStepHz);
  /** True from a jump until the body is back on the ground. */
  let jumping = false;
  /** Steps left of the landing, in which the keys are ignored. */
  let landLeft = 0;
  const windupTicks = Math.round((spec.jumpWindupSeconds ?? 0) * spec.ground.fixedStepHz);
  /** Steps left of the crouch before a jump, in which the keys are ignored. */
  let windupLeft = 0;
  let yaw = 0;
  let pitch = 0;
  /** +1 while turning on the spot to the left (yaw grows), -1 to the right, 0 otherwise. */
  let turning = 0;
  let walking = false;
  let running = false;

  return {
    get state(): PlayerState {
      return sim.state;
    },
    get motion(): string {
      if (!spec.turnsToMove) return '';
      if (windupLeft > 0) return 'windup';
      if (landLeft > 0) return 'land';
      if (turning !== 0) return turning > 0 ? 'turnLeft' : 'turnRight';
      return running ? 'run' : walking ? 'walk' : 'stand';
    },
    get facing() {
      return { yaw, pitch };
    },
    diveActive: false,
    diveDirection: undefined,
    step(input: InputFrame): PlayerState {
      const before = sim.state;
      let frame = input;
      if (windupLeft === 0 && windupTicks > 0 && input.jump && before.grounded && landLeft === 0) windupLeft = windupTicks + 1;
      if (windupLeft > 0) {
        // Crouching: stand still, and jump on the last step of the crouch.
        windupLeft -= 1;
        frame = { ...input, moveX: 0, moveZ: 0, jump: windupLeft === 0 };
      } else if (landLeft > 0) {
        landLeft -= 1;
        frame = { ...input, moveX: 0, moveZ: 0, jump: false };
      } else if (spec.turnsToMove && turnFirst !== undefined) {
        const wish = wishYaw(input);
        const standing = before.grounded && Math.hypot(before.velocity.x, before.velocity.z) < WALK_SPEED;
        const delta = wish === undefined ? 0 : angleTo(yaw, wish);
        if (wish !== undefined && standing && (turning !== 0 || Math.abs(delta) > turnFirst) && Math.abs(delta) > maxTurn) {
          // Turn on the spot first: the keys do not move the body until it faces about the right way.
          turning = Math.sign(delta);
          yaw = turnToward(yaw, wish, maxTurn);
          frame = { ...input, moveX: 0, moveZ: 0 };
        } else {
          turning = 0;
        }
      }
      let state = sim.step(frame);
      if (frame.jump && before.grounded && state.velocity.y > 0) jumping = true;
      else if (jumping && state.grounded) {
        jumping = false;
        landLeft = landTicks;
      }
      if (jumpForward > 0 && frame.jump && before.grounded && state.velocity.y > 0) {
        // The jump carries the body forward, where it faces, at least at `jumpForwardSpeed`.
        const forward = directionOf(yaw, 0);
        const speed = Math.max(jumpForward, forward.x * state.velocity.x + forward.z * state.velocity.z);
        state = sim.placeAt(state.position, { x: forward.x * speed, y: state.velocity.y, z: forward.z * speed });
      }
      if (spec.turnsToMove) {
        const speed = Math.hypot(state.velocity.x, state.velocity.z);
        walking = speed > WALK_SPEED;
        running = speed > spec.ground.moveSpeed * RUN_SHARE;
        if (walking && turning === 0) yaw = turnToward(yaw, Math.atan2(-state.velocity.x, -state.velocity.z), maxTurn);
        pitch = 0;
      } else {
        yaw = input.yaw;
        pitch = input.pitch;
      }
      return state;
    },
    enter(feet: Vec3, heading: number): PlayerState {
      yaw = heading;
      pitch = 0;
      turning = 0;
      jumping = false;
      landLeft = 0;
      windupLeft = 0;
      walking = false;
      running = false;
      return sim.placeAt(feet);
    },
    endDive(): void {},
    respawn(): PlayerState {
      turning = 0;
      jumping = false;
      landLeft = 0;
      windupLeft = 0;
      walking = false;
      running = false;
      return sim.respawn();
    },
    respawnAt(feet: Vec3): PlayerState {
      turning = 0;
      jumping = false;
      landLeft = 0;
      windupLeft = 0;
      walking = false;
      running = false;
      return sim.respawnAt(feet);
    },
  };
}

import type { InputFrame, PlayerState, Vec3 } from '@game2/contracts';
import { createPlayerSim } from '../player-sim.js';
import type { Locomotion, LocomotionDeps } from './locomotion.js';

/** How fast an animal turns to face where it walks, in degrees per second, unless its form sets `turnRateDegPerSec`. */
const WALK_TURN_RATE_DEG = 540;
/** Horizontal speed above which the body counts as walking. */
const WALK_SPEED = 0.15;
/** Above this share of the walking speed the body counts as running (it is sprinting). */
const RUN_SHARE = 1.2;

function turnToward(current: number, target: number, maxStep: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return current + Math.max(-maxStep, Math.min(maxStep, delta));
}

/**
 * Ground movement with the standard player simulation and the capsule of the form.
 * The soldier faces where it aims. An animal (`turnsToMove`) faces where it walks and keeps its heading when it stands.
 */
export function createWalker(deps: LocomotionDeps): Locomotion {
  const { spec } = deps;
  const sim = createPlayerSim({ world: deps.world, config: spec.ground, spawn: deps.spawn, bounds: deps.bounds });
  const maxTurn = (((spec.turnRateDegPerSec ?? WALK_TURN_RATE_DEG) * Math.PI) / 180) / spec.ground.fixedStepHz;
  let yaw = 0;
  let pitch = 0;
  let walking = false;
  let running = false;

  return {
    get state(): PlayerState {
      return sim.state;
    },
    get motion(): string {
      return spec.turnsToMove ? (running ? 'run' : walking ? 'walk' : 'stand') : '';
    },
    get facing() {
      return { yaw, pitch };
    },
    diveActive: false,
    diveDirection: undefined,
    step(input: InputFrame): PlayerState {
      const state = sim.step(input);
      if (spec.turnsToMove) {
        const speed = Math.hypot(state.velocity.x, state.velocity.z);
        walking = speed > WALK_SPEED;
        running = speed > spec.ground.moveSpeed * RUN_SHARE;
        if (walking) yaw = turnToward(yaw, Math.atan2(-state.velocity.x, -state.velocity.z), maxTurn);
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
      walking = false;
      running = false;
      return sim.placeAt(feet);
    },
    endDive(): void {},
    respawn(): PlayerState {
      walking = false;
      running = false;
      return sim.respawn();
    },
    respawnAt(feet: Vec3): PlayerState {
      walking = false;
      running = false;
      return sim.respawnAt(feet);
    },
  };
}

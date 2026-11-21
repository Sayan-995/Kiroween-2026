import type { InputFrame, PlayerState, Vec3 } from '@game2/contracts';
import { createPlayerSim } from '../player-sim.js';
import type { Locomotion, LocomotionDeps } from './locomotion.js';

/** How fast an animal turns to face where it walks, in radians per second. */
const WALK_TURN_RATE = (540 * Math.PI) / 180;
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
 * A form with a bite uses Space for it: the body turns to where the player looks and lunges that way at its sprint
 * speed, whatever keys are held, while the bite tests for a target in front of the head (see `biteDirection`).
 */
export function createWalker(deps: LocomotionDeps): Locomotion {
  const { spec } = deps;
  const sim = createPlayerSim({ world: deps.world, config: spec.ground, spawn: deps.spawn, bounds: deps.bounds, ...(deps.owner === undefined ? {} : { owner: deps.owner }) });
  const maxTurn = WALK_TURN_RATE / spec.ground.fixedStepHz;
  const bite = spec.bite;
  const lungeTicks = bite === undefined ? 0 : Math.max(1, Math.round(bite.lungeSeconds * spec.ground.fixedStepHz));
  let yaw = 0;
  let pitch = 0;
  let walking = false;
  let running = false;
  /** Fixed steps left of the lunge; 0 when no bite runs. */
  let lungeLeft = 0;
  let lungeYaw = 0;
  /** False once the running bite has reached a target. */
  let biteLive = false;

  const stopBite = (): void => {
    lungeLeft = 0;
    biteLive = false;
  };

  return {
    get state(): PlayerState {
      return sim.state;
    },
    get motion(): string {
      if (lungeLeft > 0) return 'bite';
      return spec.turnsToMove ? (running ? 'run' : walking ? 'walk' : 'stand') : '';
    },
    get facing() {
      return { yaw, pitch };
    },
    diveActive: false,
    diveDirection: undefined,
    get biteActive(): boolean {
      return lungeLeft > 0;
    },
    get biteDirection(): Vec3 | undefined {
      return lungeLeft > 0 && biteLive ? { x: -Math.sin(lungeYaw), y: 0, z: -Math.cos(lungeYaw) } : undefined;
    },
    endBite(): void {
      biteLive = false;
    },
    step(input: InputFrame): PlayerState {
      let frame = input;
      if (bite !== undefined) {
        // Space is the bite here, never a jump.
        const ready = deps.biteCooldown === undefined || deps.biteCooldown.ticksLeft === 0;
        if (input.jump && lungeLeft === 0 && ready && sim.state.grounded) {
          lungeLeft = lungeTicks;
          lungeYaw = input.yaw;
          biteLive = true;
          deps.biteCooldown?.start();
        }
        frame = lungeLeft > 0 ? { ...input, moveX: 0, moveZ: 1, yaw: lungeYaw, sprint: true, aim: false, jump: false } : { ...input, jump: false };
      }
      const state = sim.step(frame);
      if (lungeLeft > 0) {
        yaw = lungeYaw;
        pitch = 0;
        lungeLeft -= 1;
        if (lungeLeft === 0) biteLive = false;
      } else if (spec.turnsToMove) {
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
      stopBite();
      return sim.placeAt(feet);
    },
    endDive(): void {},
    respawn(): PlayerState {
      walking = false;
      running = false;
      stopBite();
      return sim.respawn();
    },
    respawnAt(feet: Vec3): PlayerState {
      walking = false;
      running = false;
      stopBite();
      return sim.respawnAt(feet);
    },
  };
}

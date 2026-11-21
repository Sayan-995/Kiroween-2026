import type { Bounds3, InputFrame, MovementConfig, PhysicsWorld, PlayerState, Vec3 } from '@game2/contracts';
import { isSprinting } from './input-rules.js';

export interface PlayerSim {
  readonly state: PlayerState;
  /** Advances one fixed step and returns the new state. */
  step(input: InputFrame): PlayerState;
  /** Puts the character back at the spawn position and returns the new state. */
  respawn(): PlayerState;
  /** Puts the character at the given feet position, makes that the spawn position from now on, and returns the new state. */
  respawnAt(feet: Vec3): PlayerState;
  /** Moves the character to eet without counting a respawn. Used when another simulation hands the character over. */
  placeAt(feet: Vec3, velocity?: Vec3): PlayerState;
}

export interface PlayerSimDeps {
  readonly world: PhysicsWorld;
  readonly config: MovementConfig;
  /** Feet position where the character starts and respawns. */
  readonly spawn: Vec3;
  /** Bounds of the collision geometry, used for the kill height and the horizontal limits. */
  readonly bounds: Bounds3;
  /** Whose body this is (an actor id), so that the character is not blocked by its own obstacle. See `PhysicsWorld.setObstacles`. */
  readonly owner?: string;
}

const ZERO: Vec3 = Object.freeze({ x: 0, y: 0, z: 0 });
/** Vertical movement smaller than this counts as "not blocked" when checking for a head bump. */
const HEAD_BUMP_TOLERANCE = 1e-4;

function freezeVec(x: number, y: number, z: number): Vec3 {
  return Object.freeze({ x, y, z });
}

export function createPlayerSim(deps: PlayerSimDeps): PlayerSim {
  const { world, config, bounds } = deps;
  /** Where the character starts and respawns. Replaced by respawnAt. */
  let spawn: Vec3 = deps.spawn;
  const dt = 1 / config.fixedStepHz;
  const jumpSpeed = Math.sqrt(2 * config.gravity * config.jumpHeight);
  const killY = bounds.min.y - config.killMargin;
  const minX = bounds.min.x - config.killMargin;
  const maxX = bounds.max.x + config.killMargin;
  const minZ = bounds.min.z - config.killMargin;
  const maxZ = bounds.max.z + config.killMargin;

  const body = world.createCharacter(config, deps.owner);
  body.teleport(spawn);

  let state: PlayerState = Object.freeze({
    tick: 0,
    position: freezeVec(spawn.x, spawn.y, spawn.z),
    velocity: ZERO,
    grounded: false,
    respawns: 0,
  });

  function respawnState(tick: number, respawns: number): PlayerState {
    body.teleport(spawn);
    return Object.freeze({
      tick,
      position: freezeVec(spawn.x, spawn.y, spawn.z),
      velocity: ZERO,
      grounded: false,
      respawns,
    });
  }

  function step(input: InputFrame): PlayerState {
    const prev = state;

    // Wish direction relative to the heading. Forward is (-sin, 0, -cos), right is (cos, 0, -sin).
    const sin = Math.sin(input.yaw);
    const cos = Math.cos(input.yaw);
    let wishX = cos * input.moveX - sin * input.moveZ;
    let wishZ = -sin * input.moveX - cos * input.moveZ;
    const wishLength = Math.hypot(wishX, wishZ);
    if (wishLength > 1) {
      wishX /= wishLength;
      wishZ /= wishLength;
    }

    // Horizontal velocity moves toward the target by at most accel * dt.
    const accel = prev.grounded ? config.groundAcceleration : config.airAcceleration;
    const topSpeed = input.aim ? config.aimSpeed : isSprinting(input) ? config.sprintSpeed : config.moveSpeed;
    const deltaX = wishX * topSpeed - prev.velocity.x;
    const deltaZ = wishZ * topSpeed - prev.velocity.z;
    const deltaLength = Math.hypot(deltaX, deltaZ);
    const maxDelta = accel * dt;
    let vx = prev.velocity.x;
    let vz = prev.velocity.z;
    if (deltaLength <= maxDelta) {
      vx += deltaX;
      vz += deltaZ;
    } else {
      const scale = maxDelta / deltaLength;
      vx += deltaX * scale;
      vz += deltaZ * scale;
    }

    // Vertical velocity: jump only from the ground, then gravity with a terminal speed.
    let vy0 = prev.velocity.y;
    if (prev.grounded && vy0 < 0) vy0 = 0;
    if (input.jump && prev.grounded) vy0 = jumpSpeed;
    const vy = Math.max(vy0 - config.gravity * dt, -config.terminalFallSpeed);

    // The step moves by the average of the start and end velocity, which is exact for constant gravity.
    const desired = freezeVec(vx * dt, ((vy0 + vy) / 2) * dt, vz * dt);
    const result = body.move(desired, { snapToGround: vy <= 0 });

    // The physics decides what actually happened. Velocity follows the accepted translation.
    const t = result.translation;
    const grounded = result.grounded && vy <= 0;
    let nextVy = vy;
    if (grounded) nextVy = 0;
    else if (vy > 0 && t.y < desired.y - HEAD_BUMP_TOLERANCE) nextVy = 0;
    const feet = body.feet;

    if (feet.y < killY || feet.x < minX || feet.x > maxX || feet.z < minZ || feet.z > maxZ) {
      state = respawnState(prev.tick + 1, prev.respawns + 1);
      return state;
    }

    state = Object.freeze({
      tick: prev.tick + 1,
      position: freezeVec(feet.x, feet.y, feet.z),
      velocity: freezeVec(t.x / dt, nextVy, t.z / dt),
      grounded,
      respawns: prev.respawns,
    });
    return state;
  }

  return {
    get state() {
      return state;
    },
    step,
    respawn() {
      state = respawnState(state.tick, state.respawns + 1);
      return state;
    },
    respawnAt(feet) {
      spawn = freezeVec(feet.x, feet.y, feet.z);
      state = respawnState(state.tick, state.respawns + 1);
      return state;
    },
    placeAt(feet, velocity) {
      body.teleport(feet);
      state = Object.freeze({
        tick: state.tick,
        position: freezeVec(feet.x, feet.y, feet.z),
        velocity: velocity === undefined ? ZERO : freezeVec(velocity.x, velocity.y, velocity.z),
        grounded: false,
        respawns: state.respawns,
      });
      return state;
    },
  };
}
